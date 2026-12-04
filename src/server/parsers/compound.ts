import { invalid, oversized } from './limits.ts';

// Read just the named streams, with bounded traversal of MS-CFB FAT and MiniFAT chains.
export class CompoundFile {
  private streams = new Map<string, { start: number; size: number }>();
  private sectorSize: number;
  private fat: number[];
  private miniFat: number[];
  private miniStream: Buffer;
  private bytes: Buffer;
  private readSize = 0;

  constructor(bytes: Buffer) {
    this.bytes = bytes;
    if (bytes.length < 512 || bytes.toString('hex', 0, 8) !== 'd0cf11e0a1b11ae1') invalid();
    const shift = bytes.readUInt16LE(30), version = bytes.readUInt16LE(26);
    if (!(version === 3 && shift === 9 || version === 4 && shift === 12) ||
        bytes.readUInt16LE(28) !== 0xfffe || bytes.readUInt16LE(32) !== 6 || bytes.readUInt32LE(56) !== 4096) invalid();
    this.sectorSize = 2 ** shift;
    const sectorCount = Math.floor(bytes.length / this.sectorSize) - 1;
    if (sectorCount < 1 || bytes.length % this.sectorSize) invalid();
    const fatSectors: number[] = [];
    function collect(buf: Buffer, start: number, end: number) {
      for (let i = start; i < end; i += 4) {
        const index = buf.readInt32LE(i);
        if (index === -1) continue;
        if (index < 0 || index >= sectorCount || fatSectors.length >= sectorCount) invalid();
        fatSectors.push(index);
      }
    }
    collect(bytes, 76, 512);
    let difat = bytes.readInt32LE(68);
    const difatCount = bytes.readUInt32LE(72);
    if (difatCount > sectorCount) invalid();
    const seen = new Set<number>();
    for (let i = 0; i < difatCount; i++) {
      if (seen.has(difat)) invalid();
      seen.add(difat);
      const block = this.sector(difat);
      collect(block, 0, this.sectorSize - 4);
      difat = block.readInt32LE(this.sectorSize - 4);
    }
    if (fatSectors.length !== bytes.readUInt32LE(44) || new Set(fatSectors).size !== fatSectors.length) invalid();
    this.fat = [];
    for (const id of fatSectors) {
      const block = this.sector(id);
      for (let j = 0; j < this.sectorSize; j += 4) this.fat.push(block.readInt32LE(j));
    }
    const directory = this.chain(bytes.readInt32LE(48), this.fat, this.sectorSize, id => this.sector(id), undefined, 512 * 1024);
    if (directory.length < 128 || directory[66] !== 5) invalid();
    const miniCount = bytes.readUInt32LE(64);
    if (miniCount > sectorCount) invalid();
    const miniData = this.chain(bytes.readInt32LE(60), this.fat, this.sectorSize, id => this.sector(id), miniCount * this.sectorSize);
    this.miniFat = [];
    for (let j = 0; j < miniData.length; j += 4) this.miniFat.push(miniData.readInt32LE(j));
    const sizeAt = (p: number) => {
      const size = directory.readBigUInt64LE(p + 120);
      if (size > BigInt(bytes.length)) invalid();
      return Number(size);
    };
    this.miniStream = this.chain(directory.readInt32LE(116), this.fat, this.sectorSize, id => this.sector(id), sizeAt(0));
    const visited = new Set([0]);
    const pending = [{ id: directory.readInt32LE(76), path: '', depth: 0 }];
    while (pending.length) {
      const { id, path, depth } = pending.pop()!;
      if (id === -1) continue;
      if (id < 0 || (id + 1) * 128 > directory.length || visited.has(id) || depth > 32) invalid();
      visited.add(id);
      const p = id * 128, len = directory.readUInt16LE(p + 64), kind = directory[p + 66];
      if (len < 2 || len > 64 || len % 2 || ![1,2].includes(kind)) invalid();
      const name = directory.toString('utf16le', p, p + len - 2);
      if (!name || /[\\/]/u.test(name)) invalid();
      const fullPath = path + name;
      pending.push({ id: directory.readInt32LE(p+68), path, depth }, { id: directory.readInt32LE(p+72), path, depth });
      if (kind === 1) pending.push({ id: directory.readInt32LE(p+76), path: fullPath + '/', depth: depth + 1 });
      else {
        if (this.streams.has(fullPath)) invalid();
        this.streams.set(fullPath, { start: directory.readInt32LE(p+116), size: sizeAt(p) });
      }
    }
  }

  private sector(id: number): Buffer {
    if (id < 0 || (id + 2) * this.sectorSize > this.bytes.length) invalid();
    return this.bytes.subarray((id + 1) * this.sectorSize, (id + 2) * this.sectorSize);
  }

  private chain(start: number, fat: number[], unit: number, block: (id: number) => Buffer, size?: number, limit = this.bytes.length): Buffer {
    if (size === 0) return Buffer.alloc(0);
    const chunks: Buffer[] = [], seen = new Set<number>();
    for (let id = start; id !== -2; id = fat[id]) {
      if (id < 0 || id >= fat.length || seen.has(id)) invalid();
      if (chunks.length * unit >= (size ?? limit)) invalid();
      seen.add(id);
      const item = block(id);
      if (item.length !== unit) invalid();
      chunks.push(item);
    }
    if (size !== undefined && chunks.length !== Math.ceil(size / unit)) invalid();
    return Buffer.concat(chunks).subarray(0, size);
  }

  names() { return [...this.streams.keys()]; }
  has(name: string) { return this.streams.has(name); }
  get(name: string): Buffer {
    const entry = this.streams.get(name);
    if (!entry) invalid();
    this.readSize += entry.size;
    if (this.readSize > this.bytes.length * 3) oversized();
    if (entry.size < 4096) return this.chain(entry.start, this.miniFat, 64, id => this.miniStream.subarray(id * 64, (id + 1) * 64), entry.size);
    return this.chain(entry.start, this.fat, this.sectorSize, id => this.sector(id), entry.size);
  }
}
