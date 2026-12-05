import { diffChars } from 'diff';
import yazl from 'yazl';
import { MAX_CHARS, countCharacters } from '../lib/analysis.ts';
import { DocumentError, MAX_FILE_BYTES, TextOutput } from './parsers/limits.ts';
import {
  decodeOfficeXml,
  extractPackage,
  readPackageBody,
  readXml,
  withOfficeArchive,
  type BodyMap,
  type OfficeArchive,
} from './parsers/xml-office.ts';

export type RevisionFormat = 'docx' | 'hwpx';
const wordNs = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const packageNs = 'http://schemas.openxmlformats.org/package/2006';
const officeNs = 'http://schemas.openxmlformats.org/officeDocument/2006';
const xmlHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAX_EXPORT_BYTES = 4_400_000;
const cannotMap = () =>
  new DocumentError(
    422,
    '이 수정은 원본 서식에 정확하게 반영하기 어렵습니다. 새 Word 문서로 저장해 주세요.',
  );

export function validateRevisionText(text: unknown): asserts text is string {
  if (typeof text !== 'string' || !text.trim())
    throw new DocumentError(422, '저장할 본문을 입력해 주세요.');
  if (countCharacters(text) > MAX_CHARS)
    throw new DocumentError(413, '수정본은 20,000자까지 저장할 수 있습니다.');
  // XML 1.0 character data may contain tabs and line endings, but not isolated surrogates or other controls.
  if (
    /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(
      text,
    )
  )
    throw new DocumentError(
      422,
      '본문에 문서로 저장할 수 없는 제어 문자가 있습니다.',
    );
}

const escapeXml = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

async function finishZip(zip: yazl.ZipFile) {
  zip.end();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of zip.outputStream) {
    size += chunk.length;
    if (size > MAX_EXPORT_BYTES)
      throw new DocumentError(
        413,
        '수정한 파일이 내려받기 크기 제한을 넘었습니다. 새 Word 문서로 저장해 주세요.',
      );
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function createWordDocument(text: string) {
  validateRevisionText(text);
  const zip = new yazl.ZipFile();
  const add = (name: string, body: string) =>
    zip.addBuffer(Buffer.from(xmlHead + body), name);
  add(
    '[Content_Types].xml',
    '<Types xmlns="' +
      packageNs +
      '/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  add(
    '_rels/.rels',
    '<Relationships xmlns="' +
      packageNs +
      '/relationships"><Relationship Id="rId1" Type="' +
      officeNs +
      '/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  const paragraphs = text.split(/\r\n|[\r\n]/u).map((line) => {
    const runs = line
      .split('\t')
      .map((s) => '<w:t xml:space="preserve">' + escapeXml(s) + '</w:t>')
      .join('<w:tab/>');
    return '<w:p><w:r>' + runs + '</w:r></w:p>';
  });
  add(
    'word/document.xml',
    '<w:document xmlns:w="' +
      wordNs +
      '"><w:body>' +
      paragraphs.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>',
  );
  return finishZip(zip);
}

interface Patch {
  start: number;
  end: number;
  put: string;
}
interface Paragraph {
  layout: Patch[];
  changed: boolean;
}
interface Piece {
  start: number;
  end: number;
  openEnd: number;
  closeStart: number;
  paragraph: Paragraph;
  group: number;
  edits: Patch[];
}
interface Part {
  name: string;
  bytes: Buffer;
  xml: string;
  pieces: Piece[];
  paragraphs: Paragraph[];
}

function mapPart(part: Part, format: RevisionFormat): BodyMap {
  const parents: Paragraph[] = [];
  const protectedTags = new Set([
    'sdt',
    'fldSimple',
    'ins',
    'moveTo',
    'del',
    'moveFrom',
    'txbxContent',
    'subListHidden',
    'memo',
  ]);
  const boundaries = new Set([
    'hyperlink',
    'drawing',
    'object',
    'pict',
    'ctrl',
    'tbl',
    'pic',
    'bookmarkStart',
    'bookmarkEnd',
    'footnoteReference',
    'commentRangeStart',
    'commentRangeEnd',
    'proofErr',
  ]);
  const relevant = (uri: string) =>
    format === 'docx'
      ? uri === wordNs ||
        uri === 'http://purl.oclc.org/ooxml/wordprocessingml/main'
      : /^https?:\/\/www\.hancom\.co\.kr\/hwpml\/\d{4}\/paragraph$/u.test(uri);
  let blocked = 0,
    fields = 0,
    group = 0,
    layoutStart = -1;
  return {
    enter(tag, end) {
      if (!relevant(tag.uri)) return;
      const name = tag.local;
      if (protectedTags.has(name)) blocked++;
      if (name === 'fldChar' || name === 'fieldBegin' || name === 'fieldEnd') {
        const kind = Object.values(tag.attributes).find(
          (a) => a.local === 'fldCharType',
        )?.value;
        if (name === 'fieldBegin' || kind === 'begin') fields++;
        if (name === 'fieldEnd' || kind === 'end')
          fields = Math.max(0, fields - 1);
        group++;
      }
      if (boundaries.has(name)) group++;
      if (name === 'p') {
        const paragraph: Paragraph = { layout: [], changed: false };
        parents.push(paragraph);
        part.paragraphs.push(paragraph);
      }
      if (name === 'linesegarray' && parents.length)
        layoutStart = part.xml.lastIndexOf('<', end - 1);
    },
    leave(tag, end) {
      if (!relevant(tag.uri)) return;
      const name = tag.local;
      if (name === 'linesegarray' && layoutStart >= 0) {
        parents.at(-1)?.layout.push({ start: layoutStart, end, put: '' });
        layoutStart = -1;
      }
      if (name === 'p') parents.pop();
      if (protectedTags.has(name)) blocked--;
      if (boundaries.has(name)) group++;
    },
    text(openEnd, end, start, finish) {
      const paragraph = parents.at(-1);
      if (!paragraph || blocked || fields || finish === start) return;
      const closeStart = part.xml.lastIndexOf('</', end - 1);
      // Complex mixed-content nodes (tabs, embedded controls, CDATA) require their native editor.
      if (
        closeStart < openEnd ||
        part.xml.slice(openEnd, closeStart).includes('<')
      )
        return;
      part.pieces.push({
        start,
        end: finish,
        openEnd,
        closeStart,
        paragraph,
        group,
        edits: [],
      });
    },
  };
}

function encodeLike(original: Buffer, xml: string) {
  const bom = original.subarray(0, 2);
  if (
    bom.equals(Buffer.from([0xff, 0xfe])) ||
    (original[0] === 0x3c && original[1] === 0)
  )
    return Buffer.from((original[0] === 0xff ? '\ufeff' : '') + xml, 'utf16le');
  if (
    bom.equals(Buffer.from([0xfe, 0xff])) ||
    (original[0] === 0 && original[1] === 0x3c)
  )
    return Buffer.from(
      (original[0] === 0xfe ? '\ufeff' : '') + xml,
      'utf16le',
    ).swap16();
  return Buffer.from(
    (original.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))
      ? '\ufeff'
      : '') + xml,
  );
}

// Extraction only drops whitespace / control characters and normalizes line separators.
// Match every surviving UTF-16 code unit in document order, even when whole paragraphs repeat.
function rawOffsets(raw: string, extracted: string) {
  const result = new Int32Array(extracted.length);
  let from = 0;
  for (let i = 0; i < extracted.length; i++) {
    while (from < raw.length) {
      const char = raw[from];
      if (
        char === extracted[i] ||
        (/[\r\v\f\u2028\u2029]/u.test(char) && extracted[i] === '\n')
      )
        break;
      if (!/[\s\x00-\x1f\x7f]/u.test(char)) throw cannotMap();
      from++;
    }
    if (from === raw.length) throw cannotMap();
    result[i] = from++;
  }
  return result;
}

function lineEdits(before: string, after: string): Patch[] {
  // Bound the cost of a wholesale rewrite. Larger rewrites can still replace a simple paragraph.
  const diff = diffChars(before, after, { maxEditLength: 256, timeout: 30 });
  if (!diff) return [{ start: 0, end: before.length, put: after }];
  const edits: Patch[] = [];
  let position = 0,
    change: Patch | undefined;
  for (const item of diff) {
    if (!item.added && !item.removed) {
      if (change) edits.push(change);
      change = undefined;
      position += item.value.length;
      continue;
    }
    change ??= { start: position, end: position, put: '' };
    if (item.added) change.put += item.value;
    else {
      position += item.value.length;
      change.end = position;
    }
  }
  if (change) edits.push(change);
  return edits;
}

function projectEdits(
  parts: Part[],
  raw: string,
  original: string,
  revised: string,
) {
  const before = original.split('\n'),
    after = revised.split('\n');
  if (before.length !== after.length) throw cannotMap();
  const map = rawOffsets(raw, original);
  const owners: (Piece | undefined)[] = new Array(raw.length);
  for (const part of parts)
    for (const piece of part.pieces) owners.fill(piece, piece.start, piece.end);
  let base = 0;
  for (const [lineIndex, line] of before.entries()) {
    if (line !== after[lineIndex])
      for (const edit of lineEdits(line, after[lineIndex])) {
        if (/[\t\r\n]/u.test(edit.put)) throw cannotMap();
        const first = base + edit.start,
          last = base + edit.end;
        if (first === last) {
          const left = edit.start > 0 ? owners[map[first - 1]] : undefined;
          const right =
            edit.start < line.length ? owners[map[first]] : undefined;
          const piece = left ?? right;
          if (!piece) throw cannotMap();
          const at = left ? map[first - 1] + 1 : map[first];
          piece.edits.push({
            start: at - piece.start,
            end: at - piece.start,
            put: edit.put,
          });
          piece.paragraph.changed = true;
          continue;
        }
        const start = map[first],
          end = map[last - 1] + 1;
        const firstPiece = owners[start];
        if (!firstPiece) throw cannotMap();
        for (let at = start; at < end;) {
          const piece = owners[at];
          if (
            !piece ||
            piece.paragraph !== firstPiece.paragraph ||
            piece.group !== firstPiece.group
          )
            throw cannotMap();
          const until = Math.min(end, piece.end);
          piece.edits.push({
            start: at - piece.start,
            end: until - piece.start,
            put: at === start ? edit.put : '',
          });
          piece.paragraph.changed = true;
          at = until;
        }
      }
    base += line.length + 1;
  }
}

function applyPatches(original: string, patches: Patch[]) {
  const chunks: string[] = [];
  let end = 0;
  for (const patch of patches.sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )) {
    if (patch.start < end) throw cannotMap();
    chunks.push(original.slice(end, patch.start), patch.put);
    end = patch.end;
  }
  chunks.push(original.slice(end));
  return chunks.join('');
}

function updatedPart(part: Part, raw: string, format: RevisionFormat) {
  const patches = part.paragraphs
    .filter((p) => p.changed)
    .flatMap((p) => p.layout);
  for (const piece of part.pieces) {
    if (!piece.edits.length) continue;
    const text = applyPatches(raw.slice(piece.start, piece.end), piece.edits);
    patches.push({
      start: piece.openEnd,
      end: piece.closeStart,
      put: escapeXml(text),
    });
    if (format === 'docx' && /^\s|\s$/u.test(text)) {
      const start = part.xml.lastIndexOf('<', piece.openEnd - 1);
      const tag = part.xml.slice(start, piece.openEnd);
      const attribute = /\sxml:space\s*=\s*(["'])[^"']*\1/u;
      const replacement = attribute.test(tag)
        ? tag.replace(attribute, ' xml:space="preserve"')
        : tag.slice(0, -1) + ' xml:space="preserve">';
      patches.push({ start, end: piece.openEnd, put: replacement });
    }
  }
  return patches.length
    ? encodeLike(part.bytes, applyPatches(part.xml, patches))
    : undefined;
}

async function checkProtection(archive: OfficeArchive, format: RevisionFormat) {
  for (const name of archive.entries.keys()) {
    if (
      /^_xmlsignatures\/|^META-INF\/.*signature|(?:^|\/)vbaProject\.bin$/iu.test(
        name,
      )
    )
      throw new DocumentError(
        422,
        '서명 또는 매크로가 포함된 파일입니다. 새 Word 문서로 수정본을 저장해 주세요.',
      );
    if (format === 'docx' && /(?:^|\/)settings\.xml$/iu.test(name)) {
      readXml(await archive.get(name), {
        open(tag) {
          if (tag.local !== 'documentProtection') return;
          const enabled = Object.values(tag.attributes).find(
            (a) => a.local === 'enforcement',
          )?.value;
          if (enabled && !['0', 'false', 'off'].includes(enabled.toLowerCase()))
            throw cannotMap();
        },
      });
    }
  }
}

export async function reviseOfficeDocument(
  bytes: Buffer,
  format: RevisionFormat,
  original: string,
  revised: string,
) {
  validateRevisionText(original);
  validateRevisionText(revised);
  if (bytes.length > MAX_FILE_BYTES)
    throw new DocumentError(413, '4 MB 이하인 파일을 선택해 주세요.');
  try {
    return await withOfficeArchive(bytes, async (archive) => {
      const output = new TextOutput();
      const parts: Part[] = [];
      const extracted = await readPackageBody(
        archive,
        format,
        output,
        (name, data) => {
          const part: Part = {
            name,
            bytes: data,
            xml: decodeOfficeXml(data),
            pieces: [],
            paragraphs: [],
          };
          parts.push(part);
          return mapPart(part, format);
        },
      );
      if (extracted.text !== original)
        throw new DocumentError(
          422,
          '처음 불러온 본문과 원본 파일이 일치하지 않습니다. 원본을 다시 선택해 주세요.',
        );
      if (original === revised) return bytes;
      await checkProtection(archive, format);
      const raw = output.raw();
      projectEdits(parts, raw, original, revised);
      const changed = new Map<string, Buffer>();
      for (const part of parts) {
        const data = updatedPart(part, raw, format);
        if (data) changed.set(part.name, data);
      }
      if (format === 'hwpx' && archive.entries.has('Preview/PrvText.txt'))
        changed.set('Preview/PrvText.txt', Buffer.from(revised));
      const zip = new yazl.ZipFile();
      for (const [name, entry] of archive.entries) {
        if (name.endsWith('/')) zip.addEmptyDirectory(name);
        else
          zip.addBuffer(changed.get(name) ?? (await archive.get(name)), name, {
            compress: name !== 'mimetype' && entry.compressionMethod !== 0,
            forceDosTimestamp: true,
          });
      }
      const result = await finishZip(zip);
      if ((await extractPackage(result, format)).text !== revised)
        throw cannotMap();
      return result;
    });
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw cannotMap();
  }
}
