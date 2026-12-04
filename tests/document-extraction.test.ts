import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import CFB from 'cfb';
import yazl from 'yazl';
import { extractDocument, DocumentError, MAX_FILE_BYTES } from '../src/server/documents.ts';

const fixture = (f: string) => readFile(new URL('./fixtures/documents/' + f, import.meta.url));
const errorLike = (status: number, message: RegExp) => (e: unknown) => e instanceof DocumentError && e.status === status && message.test(e.message);

async function zip(entries: Record<string,string | Buffer>) {
  const z = new yazl.ZipFile(), chunks: Buffer[] = [];
  for (const [key,value] of Object.entries(entries)) z.addBuffer(Buffer.from(value),key);
  z.end();
  for await (const chunk of z.outputStream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
const hp = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
const section = (text: string) => '<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="' + hp + '"><hp:p><hp:run><hp:t>' + text + '</hp:t></hp:run></hp:p></hs:sec>';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/custom.xml"/></Relationships>';
function docx(xml: string) {
  return zip({'[Content_Types].xml':'<Types/>','_rels/.rels':rels,'word/custom.xml':xml});
}

for (const ext of ['doc','docx','pdf','hwp','hwpx']) test('reads Korean paragraphs, cells, and following body in ' + ext, async () => {
  const file = await fixture('korean.'+ext);
  const { text, warnings } = await extractDocument(file, '내 과제.' + ext.toUpperCase());
  const wanted = ['첫 문단입니다.','표의 왼쪽','표의 오른쪽','둘째 쪽 본문입니다.'];
  let previous = -1;
  for (const phrase of wanted) {
    const pos = text.indexOf(phrase);
    assert.ok(pos > previous, phrase + ' should follow the previous passage');
    previous = pos;
  }
  assert.match(text, /왼쪽[\s\S]*오른쪽[\s\S]*\n/u);
  assert.doesNotMatch(text,/[\x00-\x08\x0e-\x1f\ufffd]/u);
  assert.ok(warnings.length);
  if (ext === 'hwp' || ext === 'hwpx') assert.match(text,/왼쪽[\s\S]*오른쪽[\s\S]*첫째 값[\s\S]*둘째 값/u);
});

test('reports protected and image-only PDFs distinctly', async () => {
  await assert.rejects(extractDocument(await fixture('protected.pdf'), 'p.pdf'), errorLike(422,/암호/u));
  await assert.rejects(extractDocument(await fixture('no-copy.pdf'), 'r.pdf'), errorLike(422,/텍스트 복사를 제한/u));
  await assert.rejects(extractDocument(await fixture('image-only.pdf'), 's.pdf'), errorLike(422,/OCR/u));
});

test('returns local errors for bad format, empty or oversize input, and textual constraints', async () => {
  await assert.rejects(extractDocument(Buffer.alloc(0),'x.pdf'), errorLike(422,/비어/u));
  await assert.rejects(extractDocument(Buffer.alloc(MAX_FILE_BYTES+1),'x.pdf'), errorLike(413,/4 MB/u));
  await assert.rejects(extractDocument(Buffer.from('unsupported'),'x.hwpml'), errorLike(415,/파일/u));
  await assert.rejects(extractDocument(Buffer.from('x'),'x.pdf'), errorLike(422,/구조/u));
  await assert.rejects(extractDocument(Buffer.from('RTF saved as doc'),'x.doc'), errorLike(415,/DOCX/u));
  await assert.rejects(extractDocument(Buffer.from('   '),'x.txt'), errorLike(422,/본문/u));
  await assert.rejects(extractDocument(await fixture('korean.hwp'),'misnamed.docx'), errorLike(422,/문서/u));
});

test('reads UTF-8, BOM UTF-16, CP949 TXT and rejects binary', async () => {
  assert.equal((await extractDocument(Buffer.from('첫 줄\r\n둘째 줄'),'x.txt')).text,'첫 줄\n둘째 줄');
  assert.equal((await extractDocument(Buffer.concat([Buffer.from([255,254]),Buffer.from('한국어','utf16le')]),'x.txt')).text,'한국어');
  const legacy = await extractDocument(Buffer.from([0xb0,0xa1]),'x.txt');
  assert.equal(legacy.text,'가');
  assert.match(legacy.warnings.join(''),/인코딩/u);
  await assert.rejects(extractDocument(Buffer.from([0,1,7,61]),'x.txt'), errorLike(422,/문서/u));
});

test('resolves Word document relationship and extracts displayed inserted text and breaks', async () => {
  const first = '<w:p><w:r><w:t>스터디</w:t><w:tab/><w:t>관찰</w:t><w:br/><w:t>기록</w:t></w:r></w:p>';
  const edits = '<w:p><w:del><w:r><w:delText>지운내용</w:delText></w:r></w:del><w:ins><w:r><w:t>최종내용</w:t></w:r></w:ins><w:r><w:instrText>필드코드</w:instrText></w:r></w:p>';
  const document = '<w:document xmlns:w="'+word+'"><w:body>'+first+edits+'</w:body></w:document>';
  assert.equal((await extractDocument(await docx(document),'x.docx')).text,'스터디\t관찰\n기록\n최종내용');
});

test('HWPX uses package spine order, includes nested table text, and handles protected packages', async () => {
  const hpf = '<opf:package xmlns:opf="http://www.idpf.org/2007/opf"><opf:manifest><opf:item id="one" href="section1.xml"/><opf:item id="two" href="Contents/section0.xml"/></opf:manifest><opf:spine><opf:itemref idref="one"/><opf:itemref idref="two"/></opf:spine></opf:package>';
  const parts = {'Contents/content.hpf':hpf,'Contents/section1.xml':section('먼저 읽는 구역'),'Contents/section0.xml':section('다음 구역')};
  assert.equal((await extractDocument(await zip(parts),'x.hwpx')).text,'먼저 읽는 구역\n\n다음 구역');
  await assert.rejects(extractDocument(await zip({...parts,'META-INF/manifest.xml':'<manifest><encryption-data/></manifest>'}),'x.hwpx'),errorLike(422,/암호/u));
});

test('application documents reject empty, malformed, and oversized XML parts', async () => {
  await assert.rejects(extractDocument(await docx('<w:document xmlns:w="'+word+'"><w:body/></w:document>'),'x.docx'),errorLike(422,/글자/u));
  await assert.rejects(extractDocument(await docx('<doc>'),'x.docx'),errorLike(422,/구조/u));
  const oversizedXml = await docx(' '.repeat(8*1024*1024+1));
  await assert.rejects(extractDocument(oversizedXml,'x.docx'),errorLike(413,/크기/u));
});

test('HWP detects protection and bounds decompressed sections', async () => {
  const original = await fixture('korean.hwp');
  function replace(file: Uint8Array, path: string, content: Buffer) {
    const doc = CFB.read(file,{type:'buffer'});
    const entry = CFB.find(doc, '/' + path)!;
    entry.content = content;
    entry.size = content.length;
    return CFB.write(doc,{type:'buffer'});
  }
  const cfb = CFB.read(original,{type:'buffer'});
  const header = Buffer.from(CFB.find(cfb,'FileHeader')!.content);
  header.writeUInt32LE(header.readUInt32LE(36)|2,36);
  await assert.rejects(extractDocument(replace(original,'FileHeader',header),'x.hwp'),errorLike(422,/암호/u));
  header.writeUInt32LE(1,36);
  const compressed = replace(replace(original,'FileHeader',header),'BodyText/Section0',deflateRawSync(Buffer.alloc(8*1024*1024+1)));
  await assert.rejects(extractDocument(compressed,'x.hwp'),errorLike(413,/크기/u));
});
