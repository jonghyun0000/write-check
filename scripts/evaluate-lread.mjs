// Evaluate the public LREAD school essays locally. Only aggregate results are printed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { SaxesParser } from 'saxes';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { estimateAi } from '../src/server/ai-estimate.ts';

const revision = 'd89eb48189a5a67f923006c0dc98369fdf94b21b';
const checkout = process.argv[2];
assert.ok(
  checkout,
  'Usage: node scripts/evaluate-lread.mjs /path/to/lread-checkout',
);
const git = (...args) =>
  execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' });
const paths = git('ls-tree', '-r', '--name-only', revision).trim().split('\n');
const read = (file) => git('show', revision + ':' + file);
const labels = new Map();
for (const path of paths.filter((file) => file.endsWith('/Ground_Truth.txt'))) {
  for (const row of read(path)
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())) {
    const match =
      /^\s*([\dA-Z]+)\s*-\s*(Human|GPT-4o|Solar|Qwen2|Llama3\.1)\s*$/.exec(row);
    assert.ok(match, 'Unexpected LREAD ground-truth record in ' + path);
    const file = posix.join(posix.dirname(path), match[1] + '.html');
    assert.ok(!labels.has(file), 'Duplicate ground-truth record in ' + path);
    labels.set(file, match[2]);
  }
}
assert.deepEqual(
  [...labels.keys()].sort(),
  paths.filter((file) => file.endsWith('.html')).sort(),
);
assert.equal(labels.size, 70);

function articleText(html) {
  // At this revision every essay has one article whose paragraphs contain
  // XML-safe character data. Reject structural changes rather than adding prompts.
  const article = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/giu);
  assert.equal(article?.length, 1, 'One article per essay is required');
  const parser = new SaxesParser();
  const paragraphs = [];
  let tag;
  let paragraph;
  parser.on('opentag', ({ name }) => {
    if (name === 'article') assert.equal(tag, undefined);
    else {
      assert.equal(name, 'p');
      assert.equal(tag, 'article');
      paragraph = '';
    }
    tag = name;
  });
  parser.on('text', (chunk) => {
    if (tag === 'p') paragraph += chunk;
    else assert.equal(chunk.trim(), '');
  });
  parser.on('closetag', ({ name }) => {
    if (name === 'p') {
      if (paragraph.trim()) paragraphs.push(paragraph.trim());
      tag = 'article';
    } else tag = undefined;
  });
  parser.write(article[0]).close();
  assert.ok(paragraphs.length > 0);
  return paragraphs.join('\n\n');
}

const seen = new Map();
const byAuthor = {};
for (const [file, label] of labels) {
  const text = articleText(read(file));
  const normalized = text.normalize('NFC').replace(/\s+/gu, '');
  if (seen.has(normalized)) {
    assert.equal(
      seen.get(normalized),
      label,
      'Identical text has conflicting labels',
    );
    continue;
  }
  seen.set(normalized, label);
  const result = await estimateAi(analyze(text, defaultOptions()));
  assert.notEqual(result.status, 'unavailable', 'Local model is unavailable');
  const row = (byAuthor[label] ??= {
    belowHalf: 0,
    atLeastHalf: 0,
    insufficient: 0,
    analyzedChars: 0,
    eligibleChars: 0,
  });
  row.eligibleChars += result.eligibleChars;
  if (result.status === 'insufficient') row.insufficient++;
  else {
    row.analyzedChars += result.analyzedChars;
    if (result.aiChars * 2 >= result.analyzedChars) row.atLeastHalf++;
    else row.belowHalf++;
  }
}

const human = byAuthor.Human;
const generated = Object.entries(byAuthor).filter(([name]) => name !== 'Human');
const sum = (key) => generated.reduce((n, [, row]) => n + row[key], 0);
const tp = sum('atLeastHalf'),
  fn = sum('belowHalf'),
  fp = human.atLeastHalf,
  tn = human.belowHalf;
const tpr = tp / (tp + fn),
  fpr = fp / (fp + tn);
console.log(
  JSON.stringify(
    {
      datasetRevision: revision,
      labeled: labels.size,
      duplicates: labels.size - seen.size,
      unique: seen.size,
      measuredCoverage: {
        human: (tn + fp) / (tn + fp + human.insufficient),
        generated: (tp + fn) / (tp + fn + sum('insufficient')),
      },
      confusionAmongMeasured: { tp, fn, fp, tn },
      fpr,
      tpr,
      balancedAccuracy: (1 - fpr + tpr) / 2,
      byAuthor,
    },
    null,
    2,
  ),
);
