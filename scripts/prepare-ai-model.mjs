// Download immutable release assets at build time. No model downloads occur during a student request.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';

const folder = '.ai-model';
const url =
  'https://github.com/jonghyun0000/write-check/releases/download/ko-deberta-v1/write-check-int8.tar.gz';
const archiveHash =
  '92bff86d9bd04a062dbd6f38ac57552a3f84387ffdcbd8f0c25e6752654da3f5';
const files = new Map([
  [
    'model-int8.onnx',
    '116a0d7e2770fcb690c33cc7f8c70506a19ab00bc8c7aad8327a6b291e0d0694',
  ],
  [
    'tokenizer.json',
    '5e613772642db719be791293ec10dc21ab7879b8973bf8fcc29dffdd9efdc6d2',
  ],
  [
    'tokenizer_config.json',
    '40ef5b0bae0c874cf98a6cd777b586c82a8562406eab638bdf3cfb5686e76004',
  ],
]);
async function hash(path) {
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest('hex');
}
async function valid(directory) {
  try {
    for (const [file, expected] of files)
      if ((await hash(join(directory, file))) !== expected) return false;
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
async function prepare() {
  await mkdir(folder, { recursive: true });
  if (await valid(folder)) return;
  const temp = await mkdtemp(join(folder, 'fetch-'));
  try {
    const archive = join(temp, 'model.tar.gz');
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(120_000),
        });
        if (!response.ok || !response.body)
          throw Error('Model asset HTTP ' + response.status);
        await pipeline(
          Readable.fromWeb(response.body),
          createWriteStream(archive),
        );
        if ((await hash(archive)) !== archiveHash)
          throw Error('Model archive checksum mismatch');
        break;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
    execFileSync('tar', [
      '-xzf',
      archive,
      '-C',
      temp,
      ...[...files.keys()].map((name) => './' + name),
    ]);
    if (!(await valid(temp))) throw Error('Extracted model checksum mismatch');
    for (const name of files.keys())
      await rename(join(temp, name), join(folder, name));
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}
await prepare();
