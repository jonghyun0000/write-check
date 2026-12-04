import { crc32 } from 'node:zlib';
import { posix } from 'node:path';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { fromBufferPromise, type Entry } from 'yauzl';
import { invalid, MAX_EXPANDED, MAX_PART, oversized, protectedFile, TextOutput, type Extracted } from './limits.ts';

type XmlHooks = { open?: (tag: SaxesTagNS) => void; close?: (tag: SaxesTagNS) => void; text?: (value: string) => void };

function readXml(bytes: Buffer, hooks: XmlHooks) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe || bytes[0] === 0x3c && bytes[1] === 0;
  const utf16be = bytes[0] === 0xfe && bytes[1] === 0xff || bytes[0] === 0 && bytes[1] === 0x3c;
  const text = new TextDecoder(utf16 ? 'utf-16le' : utf16be ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes);
  const parser = new SaxesParser({ xmlns: true, fragment: false });
  let depth = 0, nodes = 0;
  parser.on('doctype', invalid);
  parser.on('opentag', t => {
    if (++depth > 100 || ++nodes > 150_000) oversized();
    hooks.open?.(t);
  });
  parser.on('closetag', t => { hooks.close?.(t); depth--; });
  parser.on('text', value => hooks.text?.(value));
  parser.on('cdata', value => hooks.text?.(value));
  parser.write(text).close();
}

const isWord = (uri: string) => uri === 'http://schemas.openxmlformats.org/wordprocessingml/2006/main' || uri === 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const isHan = (uri: string) => /^https?:\/\/www\.hancom\.co\.kr\/hwpml\/\d{4}\/paragraph$/u.test(uri);

function bodyXml(xml: Buffer, word: boolean, out: TextOutput) {
  let root = true, body = false, skipped = 0, textLevel = 0, paragraphDepth = 0;
  const skipWord = new Set(['del','moveFrom','instrText','delText']);
  const skipHan = new Set(['header','footer','footNote','endNote','memo','hiddenComment']);
  readXml(xml, {
    open(t) {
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
      if (t.local === 't' && paragraphDepth) textLevel++;
      if (paragraphDepth && ['br','cr','lineBreak','pageBreak','columnBreak'].includes(t.local)) out.add('\n');
      if (paragraphDepth && t.local === 'tab') out.add('\t');
      if (paragraphDepth && ['fwSpace','nbSpace'].includes(t.local)) out.add(' ');
    },
    close(t) {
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

export async function extractPackage(bytes: Buffer, kind: 'docx' | 'hwpx'): Promise<Extracted> {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true });
  const entries = new Map<string, Entry>(), out = new TextOutput();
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
      bodyXml(await get(main), true, out);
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
      for (const part of parts) { bodyXml(await get(part), false, out); out.add('\n'); }
      warnings.push('구역·문단 순서로 가져왔습니다. 복잡한 표와 그림·수식은 원본과 대조해 주세요.');
    }
    return { text: out.result(), warnings };
  } finally { zip.close(); }
}
