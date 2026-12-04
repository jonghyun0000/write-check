// Server-only inference. Model inputs and outputs never leave this process.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-node';

const directory = path.join(process.cwd(), '.ai-model');
const MAX_TOKENS = 256;
const BATCH_SIZE = 4;
// Selected using the calibration partition only. See docs/ai-model/README.ko.md.
const AI_THRESHOLD = 0.9998626574100348;

async function loadModel() {
  const [definition, configuration, session] = await Promise.all([
    readFile(path.join(directory, 'tokenizer.json'), 'utf8'),
    readFile(path.join(directory, 'tokenizer_config.json'), 'utf8'),
    ort.InferenceSession.create(path.join(directory, 'model-int8.onnx'), {
      executionProviders: ['cpu'],
      executionMode: 'sequential',
      graphOptimizationLevel: 'all',
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      logSeverityLevel: 3,
    }),
  ]);
  const tokenizer = new Tokenizer(
    JSON.parse(definition),
    JSON.parse(configuration),
  );
  return { session, tokenizer };
}

let model: ReturnType<typeof loadModel> | undefined;
function getModel() {
  if (!model) {
    model = loadModel().catch((error: unknown) => {
      model = undefined;
      console.error('WRITE CHECK classifier initialization failed.');
      throw error;
    });
  }
  return model;
}

export async function classifySegments(
  segments: string[],
): Promise<(boolean | null)[]> {
  if (!segments.length) return [];
  const { session, tokenizer } = await getModel();
  const result = Array<boolean | null>(segments.length).fill(null);
  const encoded = segments
    .map((text, index) => ({ index, ids: tokenizer.encode(text).ids }))
    .filter(({ ids }) => {
      // The Korean tokenizer uses [CLS]=1, [SEP]=2 and [UNK]=3.
      // A run of more than 100 letters may become just one [UNK].
      const words = ids.slice(1, -1);
      return (
        ids.length <= MAX_TOKENS &&
        words.length >= 5 &&
        words.filter((id) => id === 3).length <= words.length * 0.2
      );
    })
    .sort((left, right) => left.ids.length - right.ids.length);
  for (let start = 0; start < encoded.length; start += BATCH_SIZE) {
    const batch = encoded.slice(start, start + BATCH_SIZE);
    const length = batch[batch.length - 1].ids.length;
    const ids = new BigInt64Array(batch.length * length);
    const attention = new BigInt64Array(ids.length);
    batch.forEach((entry, row) => {
      entry.ids.forEach((id, col) => {
        ids[row * length + col] = BigInt(id);
        attention[row * length + col] = 1n;
      });
    });
    const dims = [batch.length, length];
    const inputIds = new ort.Tensor('int64', ids, dims);
    const mask = new ort.Tensor('int64', attention, dims);
    try {
      const outputs = await session.run({
        input_ids: inputIds,
        attention_mask: mask,
      });
      try {
        const logits = outputs.logits;
        if (
          !logits ||
          logits.type !== 'float32' ||
          logits.dims[0] !== batch.length ||
          logits.dims[1] !== 2 ||
          logits.data.length !== batch.length * 2
        )
          throw Error('Invalid classifier output');
        for (const [row, entry] of batch.entries()) {
          const human = logits.data[2 * row],
            generated = logits.data[2 * row + 1];
          if (
            typeof human !== 'number' ||
            typeof generated !== 'number' ||
            !Number.isFinite(human) ||
            !Number.isFinite(generated)
          )
            throw Error('Invalid classifier logits');
          const modelScore = 1 / (1 + Math.exp(human - generated));
          result[entry.index] = modelScore > AI_THRESHOLD;
        }
      } finally {
        Object.values(outputs).forEach((tensor) => tensor.dispose());
      }
    } finally {
      inputIds.dispose();
      mask.dispose();
    }
  }
  return result;
}
