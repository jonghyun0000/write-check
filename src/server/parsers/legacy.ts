import { inflateRawSync } from 'node:zlib';
import { CompoundFile } from './compound.ts';
import { DocumentError, invalid, MAX_EXPANDED, MAX_PART, MAX_TEXT, oversized, protectedFile, TextOutput, type Extracted } from './limits.ts';

type HwpNode = { kind: 'p' | 'control'; id: string; level: number; text: Array<string | { control: string }>; children: HwpNode[] };
const textControls = new Set(['tbl ', 'gso ']);

function hwpControlId(data: Buffer, offset: number) {
  return String.fromCharCode(data[offset + 3], data[offset + 2], data[offset + 1], data[offset]);
}

function sectionText(section: Buffer, output: TextOutput) {
  const roots: HwpNode[] = [], stack: HwpNode[] = [];
  let records = 0, textUnits = 0;
  for (let p = 0; p < section.length;) {
    if (p + 4 > section.length) invalid();
    if (++records > 120_000) oversized();
    const h = section.readUInt32LE(p);
    const tag = h & 0x3ff, level = h >>> 10 & 0x3ff;
    let size = h >>> 20;
    p += 4;
    if (size === 0xfff) {
      if (p + 4 > section.length) invalid();
      size = section.readUInt32LE(p);
      p += 4;
    }
    if (size > section.length - p || level > 64) invalid();
    const content = section.subarray(p, p + size);
    p += size;
    if (tag === 66 || tag === 71) { // HWPTAG_PARA_HEADER / HWPTAG_CTRL_HEADER
      if (tag === 71 && size < 4) invalid();
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      const node: HwpNode = { kind: tag === 66 ? 'p' : 'control', id: tag === 71 ? hwpControlId(content,0) : '', level, text: [], children: [] };
      (stack.at(-1)?.children ?? roots).push(node);
      stack.push(node);
    } else if (tag === 67) {
      const para = stack.at(-1);
      if (para?.kind !== 'p' || size % 2) invalid();
      textUnits += size / 2;
      if (textUnits > MAX_TEXT * 2) oversized();
      let run = 0;
      for (let i = 0; i < size;) {
        const ch = content.readUInt16LE(i);
        if (ch >= 32) { i += 2; continue; }
        if (run < i) para.text.push(content.toString('utf16le', run, i));
        const extended = ch >= 1 && ch <= 23 && ch !== 10 && ch !== 13;
        if (extended && i + 16 > size) invalid();
        if (ch === 9) para.text.push('\t');
        else if (ch === 10) para.text.push('\n');
        else if (ch === 11) para.text.push({ control: hwpControlId(content, i + 2) });
        else if (ch === 24) para.text.push('-');
        else if (ch === 30 || ch === 31) para.text.push(' ');
        i += extended ? 16 : 2;
        run = i;
      }
      if (run < size) para.text.push(content.toString('utf16le', run));
    }
  }
  function render(node: HwpNode) {
    if (node.kind === 'control') {
      if (textControls.has(node.id)) for (const child of node.children) render(child);
      return;
    }
    const grouped = new Map<string, { nodes: HwpNode[]; cursor: number }>();
    for (const child of node.children) {
      const group = grouped.get(child.id) ?? { nodes: [], cursor: 0 };
      group.nodes.push(child);
      grouped.set(child.id, group);
    }
    for (const part of node.text) {
      if (typeof part === 'string') output.add(part);
      else {
        const group = grouped.get(part.control);
        if (textControls.has(part.control) && group && group.cursor < group.nodes.length) {
          output.add('\n');
          render(group.nodes[group.cursor++]);
        }
      }
    }
    for (const group of grouped.values()) for (const extra of group.nodes.slice(group.cursor)) render(extra);
    output.add('\n');
  }
  for (const root of roots) render(root);
}

export function extractHwp(file: CompoundFile): Extracted {
  const header = file.get('FileHeader');
  if (header.length < 40 || header.toString('ascii', 0,17) !== 'HWP Document File') invalid();
  if (header[35] !== 5) throw new DocumentError(415, '한글 HWP 5 문서만 지원합니다. HWPX로 다시 저장해 주세요.');
  const flags = header.readUInt32LE(36);
  if (flags & (2 | 4 | 16 | 256 | 1024)) protectedFile();
  const sections = file.names().filter(n => /^BodyText\/Section\d+$/u.test(n)).sort((a,b) => Number(a.slice(16)) - Number(b.slice(16)));
  if (!sections.length) invalid();
  if (sections.length > 256) oversized();
  const output = new TextOutput();
  let expanded = 0;
  for (const name of sections) {
    const raw = file.get(name);
    const limit = Math.min(MAX_PART, MAX_EXPANDED - expanded);
    if (limit < 1) oversized();
    let section: Buffer;
    try { section = flags & 1 ? inflateRawSync(raw, { maxOutputLength: limit }) : raw; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') oversized();
      return invalid();
    }
    if (section.length > limit) oversized();
    expanded += section.length;
    sectionText(section, output);
    output.add('\n');
  }
  return { text: output.result(), warnings: ['표·글상자의 순서와 수식·그림 속 글자는 원본과 대조해 주세요.'] };
}

export function extractDoc(file: CompoundFile): Extracted {
  const word = file.get('WordDocument');
  if (word.length < 32 || word.readUInt16LE(0) !== 0xa5ec) invalid();
  const fib = word.readUInt16LE(2), flags = word.readUInt16LE(10);
  if (flags & (0x0100 | 0x8000)) protectedFile();
  if (fib < 0xc1) throw new DocumentError(415, 'Word 97 이전 형식입니다. DOCX로 다시 저장해 주세요.');
  if (word.length < 426 || word.readUInt16LE(32) !== 14 || word.readUInt16LE(62) !== 22 || word.readUInt16LE(152) <= 33) invalid();
  const bodyChars = word.readUInt32LE(76);
  if (bodyChars > MAX_TEXT) oversized();
  const table = file.get(flags & 0x0200 ? '1Table' : '0Table');
  const start = word.readUInt32LE(418), length = word.readUInt32LE(422), end = start + length;
  if (end > table.length || !length) invalid();
  let p = start;
  while (p < end && table[p] === 1) {
    if (p + 3 > end) invalid();
    p += 3 + table.readUInt16LE(p + 1);
  }
  if (p + 5 > end || table[p] !== 2) invalid();
  const plcSize = table.readUInt32LE(p+1), pieces = (plcSize - 4) / 12;
  p += 5;
  if (!Number.isInteger(pieces) || pieces < 0 || pieces > 100_000 || p + plcSize > end) invalid();
  if (table.readUInt32LE(p) !== 0 || table.readUInt32LE(p+pieces*4) < bodyChars) invalid();
  const decoder = new TextDecoder('windows-1252');
  const raw: string[] = [];
  for (let i = 0; i < pieces; i++) {
    const cp = table.readUInt32LE(p+i*4), next = table.readUInt32LE(p+(i+1)*4);
    if (next < cp) invalid();
    if (cp >= bodyChars) break;
    const count = Math.min(next, bodyChars) - cp;
    const fc = table.readUInt32LE(p+(pieces+1)*4+i*8+2);
    const compressed = Boolean(fc & 0x40000000);
    const offset = (fc & 0x3fffffff) / (compressed ? 2 : 1), stop = offset + count * (compressed ? 1 : 2);
    if (!Number.isInteger(offset) || stop > word.length) invalid();
    raw.push(compressed ? decoder.decode(word.subarray(offset, stop)) : word.toString('utf16le', offset, stop));
  }
  // Word field instructions are delimited by 0x13/14/15. Keep only the displayed field result.
  const output = new TextOutput(), hidden: boolean[] = [];
  let hiddenCount = 0;
  for (const ch of raw.join('')) {
    if (ch === '\x13') { hidden.push(true); hiddenCount++; }
    else if (ch === '\x14') {
      if (hidden.at(-1)) { hidden[hidden.length-1] = false; hiddenCount--; }
    } else if (ch === '\x15') { if (hidden.pop()) hiddenCount--; }
    else if (!hiddenCount) output.add(ch === '\r' || ch === '\x07' ? '\n' : ch);
  }
  return { text: output.result(), warnings: ['Word 본문의 텍스트를 추출했습니다. 표·변경 이력은 원본과 대조해 주세요.'] };
}
