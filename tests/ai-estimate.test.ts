import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { AI_ESTIMATE_VERSION } from '../src/lib/types.ts';
import { readEstimateRanges } from '../src/lib/estimate-evidence.ts';
import { estimateAi } from '../src/server/ai-estimate.ts';

const count = (text: string) => Array.from(text.replace(/\s/gu, '')).length;
const localReport = (text: string) => analyze(text, defaultOptions());
const prose = '도서관 앞에서 시간을 재 보았다. 예상과 다르게 학생회관으로 가는 샛길에 사람이 더 몰렸다. 다음 주에는 비가 오는 날에도 같은 구간을 걸어 볼 계획이다.';

test('uses a whole original paragraph, with code-point weights and a size-weighted percentage', async () => {
  const first = prose.replace('앞에서', '앞에서  😀');
  const second = '해'.repeat(125) + '.';
  const report = localReport(first + '\r\n' + second + '\n짧은 표제');
  const result = await estimateAi(report, async parts => {
    assert.deepEqual(parts, [first, second]);
    return [false, true];
  });
  const analyzed = count(first + second);
  assert.deepEqual(result, {
    status:'ready', version:AI_ESTIMATE_VERSION, aiChars:count(second), analyzedChars:analyzed,
    eligibleChars:analyzed + count('짧은 표제'), units:2, aiUnits:1, percent:Math.round(100*count(second)/analyzed),
    ranges: [
      { start: 0, end: first.length, chars: count(first), ai: false },
      { start: first.length + 2, end: first.length + 2 + second.length, chars: count(second), ai: true },
    ],
    coverage: {shortOrNonKoreanChars: count('짧은 표제'), unsampledChars: 0, abstainedChars: 0},
  });
});

test('prevents complete and partial quote or reference leakage and preserves manual inclusion', async () => {
  const left = '가'.repeat(55), right = '나'.repeat(60) + '.';
  const quote = '“' + '비공개'.repeat(25) + '”';
  const text = left + ' ' + quote + ' ' + right + '\n> 제외 인용문\n참고문헌\n' + '제외된자료'.repeat(15);
  const report = localReport(text);
  const scoped = await estimateAi(report, async parts => {
    assert.deepEqual(parts,[left,right]);
    return parts.map(()=>false);
  });
  assert.equal(scoped.eligibleChars,count(left+right));
  assert.ok(scoped.status==='ready' && scoped.percent===0);
  assert.deepEqual(scoped.ranges?.map(({start,end}) => text.slice(start,end)), [left, right]);
  const options = defaultOptions();
  options.includeParagraphs = [0];
  await estimateAi(analyze(text, options), async parts => {
    assert.equal(parts.length,1);
    assert.equal(parts[0],left+' '+quote+' '+right);
    assert.doesNotMatch(parts[0],/제외된자료/);
    return [true];
  });
});

test('keeps sentence and word boundaries, balances long paragraphs, and loses no whole-word tail', async () => {
  const sentence = '가'.repeat(99) + '.';
  const atSentences = [sentence, sentence.replaceAll('가','나'), sentence.replaceAll('가','다')];
  const words = ['라'.repeat(100),'마'.repeat(100),'바'.repeat(100)];
  const longWord = '하'.repeat(231);
  const text = atSentences.join(' ') + '\n' + words.join(' ') + '\n' + longWord;
  const res = await estimateAi(localReport(text), async parts => {
    assert.equal(parts.length,6);
    assert.ok(parts.slice(0,2).every(p=>p.endsWith('.')));
    assert.ok(parts.slice(2,4).every(p=>p.split(' ').every(w=>w.length===100)));
    assert.ok(parts.every(p=>count(p)>=45 && count(p)<=230));
    assert.equal(parts.join('').replace(/\s/gu,''),text.replace(/\s/gu,''));
    return parts.map(()=>true);
  });
  assert.ok(res.status==='ready' && res.percent===100 && res.aiChars===count(text));
});

test('short or non-Korean text is counted in coverage but never classified, including excluded-only input', async () => {
  const text = ['가'.repeat(44),'가'.repeat(24)+'e'.repeat(21),'한'.repeat(25)+'@'.repeat(38),'영어','abc '.repeat(70)].join('\n');
  let called = false;
  const noCall=async () => { called=true; return []; };
  const insufficient=await estimateAi(localReport(text),noCall);
  assert.deepEqual(insufficient,{status:'insufficient',version:AI_ESTIMATE_VERSION,eligibleChars:count(text)});
  assert.equal((await estimateAi(localReport('참고문헌\n가나다라(2022).'),noCall)).eligibleChars,0);
  assert.equal(called,false);
  const threshold = '한'.repeat(25)+'x'.repeat(20);
  const decomposed = '한'.normalize('NFD').repeat(46);
  const result = await estimateAi(localReport(threshold+'\n'+decomposed),async parts=>{
    assert.deepEqual(parts,[threshold,decomposed]);
    return [false,false];
  });
  assert.ok(result.status==='ready' && result.analyzedChars===count(threshold+decomposed));
});

test('samples at most 16 ordered, distinct units across the beginning, middle, and end of a long report',async () => {
  const lines = Array.from({length:90},(_,i)=>String(i).padStart(2,'0')+'번 '+ '가'.repeat(i<45?190:50));
  let picked: string[] = [];
  const classification=async (parts: string[])=>{ picked=parts; return parts.map(()=>false); };
  const result=await estimateAi(localReport(lines.join('\n')),classification);
  assert.equal(picked.length,16);
  const indexes=picked.map(p=>lines.indexOf(p));
  assert.equal(indexes[0],0); assert.equal(indexes.at(-1),89);
  assert.ok(indexes.every((v,i)=>i===0 || v>indexes[i-1]));
  assert.ok(indexes.filter(i=>i<45).length>8);
  assert.ok(result.status==='ready' && result.analyzedChars===count(picked.join('')) && result.analyzedChars<result.eligibleChars);
  assert.equal(result.eligibleChars,count(lines.join('')));
  assert.equal(result.coverage?.unsampledChars, result.eligibleChars - result.analyzedChars);
  assert.deepEqual(result.ranges?.map(({start,end}) => lines.join('\n').slice(start,end)), picked);
  const before=picked;
  await estimateAi(localReport(lines.join('\n')),classification);
  assert.deepEqual(picked,before);
});

test('inference failure, partial flags, and invalid values yield an unavailable result',async () => {
  const report=localReport(prose);
  for (const classifier of [
    async()=>{throw new Error('upstream failed with original text');},
    async()=>[], async()=>[true,false], async()=>['1'] as unknown as boolean[],
    async()=>Array<boolean>(1),
  ]) {
    const result=await estimateAi(report,classifier);
    assert.deepEqual(result,{status:'unavailable',version:AI_ESTIMATE_VERSION,eligibleChars:count(prose)});
  }
});

test('an abstained unit stays in eligible coverage but has no vote or weight', async () => {
  const other = '한'.repeat(165);
  const report = localReport(prose + '\n' + other);
  const partial = await estimateAi(report, async () => [true, null]);
  assert.deepEqual(partial, {
    status: 'ready', percent: 100, units: 1, aiUnits: 1, aiChars: count(prose), analyzedChars: count(prose),
    eligibleChars: count(prose + other), version: AI_ESTIMATE_VERSION,
    ranges: [{ start: 0, end: prose.length, chars: count(prose), ai: true }],
    coverage: {shortOrNonKoreanChars: 0, unsampledChars: 0, abstainedChars: count(other)},
  });
  assert.deepEqual(await estimateAi(report, async () => [null, null]), {
    status: 'insufficient', eligibleChars: count(prose + other), version: AI_ESTIMATE_VERSION,
  });
  assert.equal((await estimateAi(report, async () => [null])).status, 'unavailable');
});

test('saved passage evidence accepts only ordered, in-bounds offsets, exact Unicode weights and matching classes', () => {
  const source = '가😀 나다';
  const totals = {units: 2, aiUnits: 1, analyzedChars: 4, aiChars: 2};
  const ranges = [{start:0,end:3,chars:2,ai:false},{start:4,end:6,chars:2,ai:true}];
  assert.deepEqual(readEstimateRanges(ranges.map(r => ({...r, internalText: 'must not be returned'})), source, totals), ranges);
  for (const invalid of [
    undefined,
    [...ranges].reverse(),
    [ranges[0], {...ranges[1],start:2}],
    [{...ranges[0],end:2},ranges[1]],
    [ranges[0],{...ranges[1],end:20}],
    [ranges[0],{...ranges[1],ai:false}],
    [ranges[0],{...ranges[1],chars:3}],
  ]) assert.equal(readEstimateRanges(invalid, source, totals), undefined);
});
