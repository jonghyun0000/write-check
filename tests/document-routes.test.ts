import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { POST as check } from '../src/app/api/check/route.ts';
import { POST as upload } from '../src/app/api/import/route.ts';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { MAX_FILE_BYTES } from '../src/server/documents.ts';

const site = 'https://app.example';
function json(data: unknown, extra: Record<string,string> = {}) {
  return new Request(site + '/api/check/', { method: 'POST',
    headers: { 'content-type':'application/json; charset=utf-8', origin: site, ...extra }, body: JSON.stringify(data) });
}
function raw(bytes: Uint8Array, ext: string, extra: Record<string,string> = {}) {
  return new Request(site + '/api/import/', { method:'POST',
    headers: { 'content-type':'application/octet-stream', 'x-document-extension':ext, ...extra }, body:new Uint8Array(bytes) });
}
async function expectError(response: Response, code: number, privateText = '비공개학생원문') {
  assert.equal(response.status, code);
  assert.match(response.headers.get('cache-control')!, /no-store/u);
  const body = await response.json();
  assert.equal(typeof body.error, 'string');
  assert.ok(!JSON.stringify(body).includes(privateText));
}
test('check returns the same report as the engine without retaining unexpected fields',async () => {
  const text = '관찰 결과 25% 증가했다. 이 수치의 출처를 적는다.\n참고문헌\n김민수 (2020).';
  const options = defaultOptions();
  const reply = await check(json({text,options:{...options, extra:'비공개필드'}}));
  assert.equal(reply.status,200);
  assert.match(reply.headers.get('cache-control')!,/private.*no-store/u);
  const {aiEstimate,...writingReport} = (await reply.json()).report;
  assert.deepEqual(writingReport,analyze(text,options));
  assert.equal(aiEstimate.status,'insufficient');
});

test('check rejects malformed encodings, wrong types, bad flags, and overlength input',async () => {
  const options = defaultOptions(), text='비공개학생원문';
  await expectError(await check(json({text,options},{'content-type':'text/plain'})),415);
  await expectError(await check(new Request(site,{method:'POST',headers:{'content-type':'application/json'},body:'{비공개학생원문'})),400);
  await expectError(await check(new Request(site,{method:'POST',headers:{'content-type':'application/json'},body:new Uint8Array([0xff])})),400);
  await expectError(await check(json({text:'   ',options})),422);
  await expectError(await check(json({text,options:{...options,genre:'other'}})),422);
  await expectError(await check(json({text,options:{...options,exclude:{...options.exclude,quotes:'true'}}})),422);
  await expectError(await check(json({text,options:{...options,includeParagraphs:[-1]}})),422);
  await expectError(await check(json({text:'😀'.repeat(20_001),options})),413);
  await expectError(await check(json({text,options},{origin:'https://other.example'})),403);
  await expectError(await check(json({text,options},{'sec-fetch-site':'cross-site'})),403);
  await expectError(await check(json({text,options},{'content-encoding':'gzip'})),415);
});

test('large reports negotiate gzip and round trip with the original schema',async () => {
  const text='한다.'.repeat(6_666), options=defaultOptions(), data={text,options};
  const gzip = await check(json(data,{'accept-encoding':'br, gzip'}));
  assert.equal(gzip.status,200);
  assert.equal(gzip.headers.get('content-encoding'),'gzip');
  assert.equal(gzip.headers.get('vary'),'Accept-Encoding');
  const report = JSON.parse(gunzipSync(Buffer.from(await gzip.arrayBuffer())).toString()).report;
  assert.equal(report.sentences.length,6_666);
  assert.equal(report.text,text);
  const plain = await check(json(data,{'accept-encoding':'*, gzip;q=0'}));
  assert.equal(plain.headers.get('content-encoding'),null);
  assert.deepEqual((await plain.json()).report.counts,report.counts);
});

test('import accepts file bytes with extension only and returns private Korean preview',async () => {
  for (const ext of ['pdf','doc','docx','hwp','hwpx']) {
    const bytes = await readFile(new URL('./fixtures/documents/korean.' + ext, import.meta.url));
    const response=await upload(raw(bytes, ext.toUpperCase()));
    assert.equal(response.status,200,ext);
    assert.match(response.headers.get('cache-control')!,/no-store/u);
    const body=await response.json();
    assert.match(body.text,/첫 문단입니다/u);
    assert.ok(Array.isArray(body.warnings));
    assert.ok(!('filename' in body));
  }
});

test('import bounds streams with or without content length, and validates actual format and origin',async () => {
  const bytes = new TextEncoder().encode('비공개학생원문');
  await expectError(await upload(raw(bytes,'exe')),415);
  await expectError(await upload(raw(bytes,'docx')),422);
  await expectError(await upload(raw(bytes,'txt',{origin:'https://other.example'})),403);
  await expectError(await upload(raw(bytes,'txt',{'content-type':'multipart/form-data; boundary=x'})),415);
  await expectError(await upload(raw(bytes,'txt',{'content-length':'-7'})),400);
  await expectError(await upload(raw(bytes,'txt',{'content-length':'1'})),400);
  await expectError(await upload(raw(bytes,'txt',{'content-length':String(MAX_FILE_BYTES+1)})),413);
  const stream = new ReadableStream<Uint8Array>({start(controller) {
    controller.enqueue(new Uint8Array(MAX_FILE_BYTES-1)); controller.enqueue(new Uint8Array(2)); controller.close();
  }});
  const init: RequestInit & {duplex: 'half'} = { method:'POST',headers:{'x-document-extension':'txt'},body:stream,duplex:'half' };
  await expectError(await upload(new Request(site,init)),413);
});
