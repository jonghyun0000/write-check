import { crc32 } from 'node:zlib';
import { posix } from 'node:path';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { fromBufferPromise, type Entry } from 'yauzl';
import { invalid, MAX_EXPANDED, MAX_PART, oversized, protectedFile, TextOutput, type Extracted } from './limits.ts';

type XmlHooks = { open?: (tag: SaxesTagNS, pos: number) => void; close?: (tag: SaxesTagNS, pos: number) => void; text?: (value: string) => void };

export function decodeOfficeXml(bytes: Buffer) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe || bytes[0] === 0x3c && bytes[1] === 0;
  const utf16be = bytes[0] === 0xfe && bytes[1] === 0xff || bytes[0] === 0 && bytes[1] === 0x3c;
  return new TextDecoder(utf16 ? 'utf-16le' : utf16be ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes);
}
export function readXml(bytes: Buffer, hooks: XmlHooks) {
  const text = decodeOfficeXml(bytes);
  const parser = new SaxesParser({ xmlns: true, fragment: false });
  let depth = 0, nodes = 0;
  parser.on('doctype', invalid);
  parser.on('opentag', t => {
    if (++depth > 100 || ++nodes > 150_000) oversized();
    hooks.open?.(t, parser.position);
  });
  parser.on('closetag', t => { hooks.close?.(t, parser.position); depth--; });
  parser.on('text', value => hooks.text?.(value));
  parser.on('cdata', value => hooks.text?.(value));
  parser.write(text).close();
}

const isWord = (uri: string) => uri === 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' || uri === 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const isHan = (uri: string) => /^https?:\/\/www\.hancom\.co\.kr\/hwpml\/\d{4}\/paragraph$/u.test(uri);

export type BodyMap = {
  enter(tag: SaxesTagNS, xmlEnd: number): void;
  leave(tag: SaxesTagNS, xmlEnd: number): void;
  text(openEnd: number, closeEnd: number, rawStart: number, rawEnd: number): void;
};

function bodyXml(xml: Buffer, word: boolean, out: TextOutput, map?: BodyMap) {
  const textStarts: { xml: number; raw: number }[] = [];
  let root = true, body = false, skipped = 0, textLevel = 0, paragraphDepth = 0;
  const skipWord = new Set(['del','moveFrom','instrText','delText']);
  const skipHan = new Set(['header','footer','footNote','endNote','memo','hiddenComment']);
  readXml(xml, {
    open(t, pos) {
      map?.enter(t, pos);
      if (root) {
        if (word ? !(t.local === 'document' && isWord(t.uri)) : !(t.local === 'sec' && /\/section$/u.test(t.uri))) invalid();
        root = false;
        body = !word;
      }
      if (skipped) { skipped++; return; }
      if (word && t.local === 'Fallback' && /\/markup-compatibility\//u.test(t.uri)) { skipped=1; return; }
      if (!(word ? isWord(t.uri) : isHan(t.uri))) return;
      if (word && t.local === 'body') body = true;
      if (!body) return;
      if ((word ? skipWord : skipHan).has(t.local)) { skipped=1; return; }
      if (t.local === 'p') { if (paragraphDepth) out.add('\n'); paragraphDepth++; }
      if (t.local === 't' && paragraphDepth) {
        textLevel++;
        if (map) textStarts.push({ xml: pos, raw: out.size });
      }
      if (paragraphDepth && ['br','cr','lineBreak','pageBreak','columnBreak'].includes(t.local)) out.add('\n');
      if (paragraphDepth && t.local === 'tab') out.add('\t');
      if (paragraphDepth && ['fwSpace','nbSpace'].includes(t.local)) out.add(' ');
    },
    close(t, pos) {
      if (map && !skipped && (word ? isWord(t.uri) : isHan(t.uri)) && t.local === 't' && textLevel) {
        const start = textStarts.pop()!;
        if (!t.isSelfClosing) map.text(start.xml, pos, start.raw, out.size);
      }
      map?.leave(t, pos);
      if (skipped) { skipped--; return; }
      if (!(word ? isWord(t.uri) : isHan(t.uri))) return;
      if (t.local === 't' && textLevel) textLevel--;
      if (t.local === 'p' && paragraphDepth) { paragraphDepth--; out.add('\n'); }
      if (word && t.local === 'body') body = false;
    },
    text(s) { if (body && !skipped && textLevel && paragraphDepth) out.add(s); },
  });
}

function attr(t: SaxesTagNS, key: string): string {
  return Object.values(t.attributes).find(a => a.local === key)?.value ?? '';
}
function partName(href: string, base = '') {
  const path = decodeURIComponent(href);
  if (!path || /(?:\\|[\x00-\x1f]|^[a-z][a-z0-9.+-]*:|^\/\/)/iu.test(path)) invalid();
  const filename = posix.normalize(path.startsWith('/') ? path.slice(1) : posix.join(base, path));
  if (filename.startsWith('../') || filename === '..') invalid();
  return filename;
}

export type OfficeArchive = { entries: Map<string, Entry>; get: (name: string) => Promise<Buffer> };

export async function withOfficeArchive<T>(bytes: Buffer, run: (archive: OfficeArchive) => Promise<T>): Promise<T> {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true });
  const entries = new Map<string, Entry>();
  let expanded = 0;
  async function get(name: string) {
    const entry = entries.get(name);
    if (!entry) invalid();
    if (entry.uncompressedSize > MAX_PART) oversized();
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = await zip.openReadStreamPromise(entry);
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > MAX_PART || size > entry.uncompressedSize) oversized();
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    if (size !== entry.uncompressedSize || crc32(data) !== entry.crc32) invalid();
    return data;
  }
  try {
    if (zip.entryCount > 1800) oversized();
    for await (const e of zip.eachEntry()) {
      if (e.isEncrypted()) protectedFile();
      if (entries.has(e.fileName)) invalid();
      entries.set(e.fileName, e);
      expanded += e.uncompressedSize;
      if (expanded > MAX_EXPANDED) oversized();
    }
    return await run({ entries, get });
  } finally { zip.close(); }
}

export async function readPackageBody(
  {entries, get}: OfficeArchive,
  kind: 'docx' | 'hwpx',
  out: TextOutput,
  mapPart?: (name: string, bytes: Buffer) => BodyMap,
): Promise<Extracted> {
  async function section(name: string) {
    const bytes = await get(name);
    bodyXml(bytes, kind === 'docx', out, mapPart?.(name, bytes));
  }
  const warnings: string[] = [];
  if (kind === 'docx') {
    if (!entries.has('[Content_Types].xml')) invalid();
    let main = '';
    readXml(await get('_rels/.rels'), { open(t) {
      if (t.local === 'Relationship' && attr(t,'Type').endsWith('/officeDocument')) {
        if (main || attr(t,'TargetMode').toLowerCase() === 'external') invalid();
        main = partName(attr(t,'Target'));
      }
    } });
    await section(main);
    warnings.push('본문과 표의 텍스트를 가져왔습니다. 그림·수식과 복잡한 표는 원본과 대조해 주세요.');
  } else {
    if (entries.has('META-INF/manifest.xml')) readXml(await get('META-INF/manifest.xml'), {
      open(t) { if (t.local.toLowerCase().includes('encryption')) protectedFile(); },
    });
    const manifest = new Map<string,string>(), spine: string[] = [];
    readXml(await get('Contents/content.hpf'), { open(t) {
      if (t.local === 'item') {
        const id = attr(t,'id'), href = attr(t,'href');
        if (id && href && /(?:^|\/)section\d+\.xml$/iu.test(href)) {
          const direct = partName(href);
          manifest.set(id, entries.has(direct) ? direct : partName(href, 'Contents'));
        }
      }
      if (t.local === 'itemref') spine.push(attr(t,'idref'));
    } });
    let parts = spine.flatMap(id => manifest.has(id) ? [manifest.get(id)!] : []);
    if (!parts.length) parts = [...entries.keys()].filter(n => /^Contents\/section\d+\.xml$/u.test(n))
      .sort((a,b) => Number(a.match(/\d+/u)?.[0]) - Number(b.match(/\d+/u)?.[0]));
    if (!parts.length || new Set(parts).size !== parts.length) invalid();
    if (parts.length > 256) oversized();
    for (const part of parts) { await section(part); out.add('\n'); }
    warnings.push('구역·문단 순서로 가져왔습니다. 복잡한 표와 그림·수식은 원본과 대조해 주세요.');
  }
  return { text: out.result(), warnings };
}

export function extractPackage(bytes: Buffer, kind: 'docx' | 'hwpx') {
  return withOfficeArchive(bytes, archive => readPackageBody(archive, kind, new TextOutput()));
}
