import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import yazl from 'yazl';
import { extractDocument } from '../src/server/documents.ts';
import { withOfficeArchive } from '../src/server/parsers/xml-office.ts';
import {
  createWordDocument,
  reviseOfficeDocument,
  type RevisionFormat,
} from '../src/server/revisions.ts';
import { POST } from '../src/app/api/revision/route.ts';

const site = 'https://write.example';
const fixture = (ext: string) =>
  readFile(new URL('./fixtures/documents/korean.' + ext, import.meta.url));
const asText = async (bytes: Buffer, kind: string) =>
  (await extractDocument(bytes, 'draft.' + kind)).text;
const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const hp = 'http://www.hancom.co.kr/hwpml/2011/paragraph';

async function parts(bytes: Buffer) {
  return withOfficeArchive(bytes, async (archive) => {
    const result = new Map<string, Buffer>();
    for (const name of archive.entries.keys())
      if (!name.endsWith('/')) result.set(name, await archive.get(name));
    return result;
  });
}

async function replaceParts(
  base: Buffer,
  replacements: Record<string, string | Buffer>,
) {
  const members = await parts(base);
  for (const [name, value] of Object.entries(replacements))
    members.set(name, Buffer.from(value));
  const zip = new yazl.ZipFile();
  for (const [name, value] of members)
    zip.addBuffer(value, name, { compress: name !== 'mimetype' });
  zip.end();
  const output = [];
  for await (const chunk of zip.outputStream) output.push(Buffer.from(chunk));
  return Buffer.concat(output);
}

for (const kind of ['docx', 'hwpx'] as const) {
  test(
    kind +
      ' 수정본은 선택한 문단과 표 셀을 바꾸고 나머지 패키지 내용은 그대로 유지한다',
    async () => {
      const original = await fixture(kind);
      const before = await asText(original, kind);
      const after = before
        .replace('첫 문단입니다.', '첫 문단에 관찰한 결과를 적었습니다.')
        .replace('표의 왼쪽', '표 안의 왼쪽 <값> & 비교');
      const revised = await reviseOfficeDocument(original, kind, before, after);
      assert.equal(await asText(revised, kind), after);
      assert.equal(await asText(original, kind), before);
      const originalParts = await parts(original),
        resultParts = await parts(revised);
      assert.deepEqual([...resultParts.keys()], [...originalParts.keys()]);
      const body =
        kind === 'docx' ? 'word/document.xml' : 'Contents/section0.xml';
      for (const [name, value] of originalParts) {
        if (name !== body && name !== 'Preview/PrvText.txt')
          assert.deepEqual(resultParts.get(name), value, name);
      }
      if (kind === 'hwpx') {
        assert.equal(resultParts.get('Preview/PrvText.txt')!.toString(), after);
        await withOfficeArchive(revised, async (archive) => {
          assert.equal([...archive.entries.keys()][0], 'mimetype');
          assert.equal(archive.entries.get('mimetype')!.compressionMethod, 0);
        });
      }
      assert.deepEqual(
        await reviseOfficeDocument(original, kind, before, before),
        original,
      );
      await assert.rejects(
        reviseOfficeDocument(original, kind, '다른 초안입니다.', after),
        /일치하지/u,
      );
      await assert.rejects(
        reviseOfficeDocument(original, kind, before, after + '\n새 문단'),
        /새 Word/u,
      );
    },
  );
}

test('원문 위치로 같은 문장 두 번째만 고치고 다른 run의 서식과 본문 이미지 바이트를 보존한다', async () => {
  const inner =
    '<w:r><w:rPr><w:b/></w:rPr><w:t>📝 </w:t></w:r><w:r><w:t>같은 문장</w:t></w:r>' +
    '<w:r><w:rPr><w:i/></w:rPr><w:t>입니다.</w:t></w:r>';
  const xml =
    '<w:document xmlns:w="' +
    w +
    '"><w:body><w:p>' +
    inner +
    '</w:p><w:p>' +
    inner +
    '</w:p></w:body></w:document>';
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlT0OwAAAAASUVORK5CYII=',
    'base64',
  );
  const bytes = await replaceParts(await fixture('docx'), {
    'word/document.xml': xml,
    'word/media/photo.png': image,
  });
  const before = await asText(bytes, 'docx');
  const after =
    before.slice(0, before.lastIndexOf('같은')) + '새로운 표현입니다.';
  const result = await parts(
    await reviseOfficeDocument(bytes, 'docx', before, after),
  );
  assert.deepEqual(result.get('word/media/photo.png'), image);
  const nextXml = result.get('word/document.xml')!.toString();
  assert.ok(nextXml.includes('<w:p>' + inner + '</w:p>'));
  assert.equal((nextXml.match(/<w:b\/>/gu) ?? []).length, 2);
  assert.equal((nextXml.match(/<w:i\/>/gu) ?? []).length, 2);
  assert.ok(nextXml.includes('<w:rPr><w:i/></w:rPr><w:t>입니다.</w:t>'));
});

test('HWPX는 고친 문단의 줄 배치 캐시만 정리한다', async () => {
  const p = (v: string) =>
    '<hp:p><hp:run charPrIDRef="4"><hp:t>' +
    v +
    '</hp:t></hp:run><hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>';
  const xml =
    '<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="' +
    hp +
    '">' +
    p('문단 하나.') +
    p('문단 둘.') +
    '</hs:sec>';
  const bytes = await replaceParts(await fixture('hwpx'), {
    'Contents/section0.xml': xml,
  });
  const before = await asText(bytes, 'hwpx'),
    after = before.replace('하나', '하나를 수정했다');
  const changed = await parts(
    await reviseOfficeDocument(bytes, 'hwpx', before, after),
  );
  const section = changed.get('Contents/section0.xml')!.toString();
  assert.ok(section.includes(p('문단 둘.')));
  assert.equal((section.match(/<hp:linesegarray>/gu) ?? []).length, 1);
});

test('필드, 서명 파일 또는 복합 텍스트는 불완전한 원본 형식 대신 명확한 오류를 반환한다', async () => {
  const document = (inner: string) =>
    '<w:document xmlns:w="' +
    w +
    '"><w:body><w:p>' +
    inner +
    '</w:p></w:body></w:document>';
  const cases = [
    document(
      '<w:fldSimple w:instr="DATE"><w:r><w:t>2026년 12월</w:t></w:r></w:fldSimple>',
    ),
    document(
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:t>2026년 12월</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>',
    ),
    document('<w:r><w:t><![CDATA[복합 본문]]></w:t></w:r>'),
  ];
  for (const xml of cases) {
    const bytes = await replaceParts(await fixture('docx'), {
      'word/document.xml': xml,
    });
    const before = await asText(bytes, 'docx');
    await assert.rejects(
      reviseOfficeDocument(bytes, 'docx', before, '다른 값입니다.'),
      /새 Word/u,
    );
  }
  const signed = await replaceParts(await fixture('docx'), {
    '_xmlsignatures/sig1.xml': '<signature/>',
  });
  const before = await asText(signed, 'docx');
  await assert.rejects(
    reviseOfficeDocument(
      signed,
      'docx',
      before,
      before.replace('첫 문단', '문단 번호 1'),
    ),
    /서명/u,
  );
});

test('새 Word 문서는 특수 문자, 한글, 빈 문단, 탭과 줄바꿈을 보존한다', async () => {
  const draft = '인용 & 비교 <하나>\n\n📝 다음\t자료를 기록했다.';
  const built = await createWordDocument(draft);
  assert.equal(await asText(built, 'docx'), draft);
  assert.ok((await parts(built)).has('_rels/.rels'));
  await assert.rejects(createWordDocument('x\x01y'), /제어 문자/u);
  await assert.rejects(createWordDocument('가'.repeat(20_001)), /20,000/u);
});

function request(fields: Record<string, string | File>, origin = site) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return new Request(site + '/api/revision/', {
    method: 'POST',
    headers: { origin },
    body: data,
  });
}

test('수정본 경로는 같은 출처에서 다운로드 가능한 바이너리와 비보관 헤더를 반환한다', async () => {
  const kind: RevisionFormat = 'docx';
  const bytes = await fixture(kind);
  const originalText = await asText(bytes, kind);
  const revisedText = originalText.replace(
    '첫 문단입니다.',
    '고친 문단입니다.',
  );
  const file = new File([new Uint8Array(bytes)], '학생과제.docx');
  const response = await POST(
    request({ mode: 'preserve', file, originalText, revisedText }),
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control')!, /no-store/u);
  assert.match(
    response.headers.get('content-disposition')!,
    /attachment.*\.docx/u,
  );
  assert.equal(
    await asText(Buffer.from(await response.arrayBuffer()), kind),
    revisedText,
  );
  const reflow = await POST(request({ mode: 'docx', revisedText }));
  assert.equal(reflow.status, 200);
  assert.equal(
    await asText(Buffer.from(await reflow.arrayBuffer()), kind),
    revisedText,
  );
  assert.equal(
    (
      await POST(
        request({ mode: 'docx', revisedText }, 'https://elsewhere.example'),
      )
    ).status,
    403,
  );
  assert.equal(
    (await POST(request({ mode: 'preserve', originalText, revisedText })))
      .status,
    422,
  );
  assert.equal(
    (
      await POST(
        request({
          mode: 'preserve',
          file: new File(['pdf'], '문서.pdf'),
          originalText,
          revisedText,
        }),
      )
    ).status,
    415,
  );
});
