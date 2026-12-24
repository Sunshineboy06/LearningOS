const SECTOR = 512;
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;

function u16(bytes: Uint8Array, offset: number, value: number) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
}

function u32(bytes: Uint8Array, offset: number, value: number) {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function record(type: number, data: Uint8Array, instance = 0, ver = 0): Uint8Array {
  const out = new Uint8Array(8 + data.byteLength);
  u16(out, 0, ((instance & 0xfff) << 4) | (ver & 0x0f));
  u16(out, 2, type);
  u32(out, 4, data.byteLength);
  out.set(data, 8);
  return out;
}

function textChars(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) u16(bytes, i * 2, text.charCodeAt(i));
  return bytes;
}

function textHeader(textType: number): Uint8Array {
  const bytes = new Uint8Array(4);
  u32(bytes, 0, textType);
  return bytes;
}

function buildLegacyPptStream(): Uint8Array {
  const slideList = record(
    4080,
    concat([
      record(1011, new Uint8Array(20)),
      record(3999, textHeader(0)),
      record(4000, textChars('旧版标题\r第一条结论')),
      record(1011, new Uint8Array(20)),
      record(3999, textHeader(1)),
      record(4008, new TextEncoder().encode('Legacy bullet'))
    ]),
    0,
    0xf
  );
  return record(1000, slideList, 0, 0xf);
}

function writeDirectoryEntry(
  bytes: Uint8Array,
  offset: number,
  name: string,
  type: number,
  startSector: number,
  size: number
) {
  for (let i = 0; i < name.length; i++) u16(bytes, offset + i * 2, name.charCodeAt(i));
  u16(bytes, offset + 64, (name.length + 1) * 2);
  bytes[offset + 66] = type;
  u32(bytes, offset + 68, FREESECT);
  u32(bytes, offset + 72, FREESECT);
  u32(bytes, offset + 76, FREESECT);
  u32(bytes, offset + 116, startSector);
  u32(bytes, offset + 120, size);
  u32(bytes, offset + 124, 0);
}

export function buildLegacyPptFixture(): ArrayBuffer {
  const stream = buildLegacyPptStream();
  const normalized = new Uint8Array(Math.max(stream.byteLength, 4096));
  normalized.set(stream);
  const streamSectors = Math.ceil(normalized.byteLength / SECTOR);
  const totalSectors = 2 + streamSectors;
  const bytes = new Uint8Array(SECTOR + totalSectors * SECTOR);
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  u16(bytes, 24, 0x3e);
  u16(bytes, 26, 3);
  u16(bytes, 28, 0xfffe);
  u16(bytes, 30, 9);
  u16(bytes, 32, 6);
  u32(bytes, 40, 0);
  u32(bytes, 44, 1);
  u32(bytes, 48, 1);
  u32(bytes, 56, 4096);
  u32(bytes, 60, ENDOFCHAIN);
  u32(bytes, 64, 0);
  u32(bytes, 68, ENDOFCHAIN);
  u32(bytes, 72, 0);
  for (let i = 0; i < 109; i++) u32(bytes, 76 + i * 4, i === 0 ? 0 : FREESECT);

  const fat = SECTOR;
  for (let i = 0; i < SECTOR / 4; i++) u32(bytes, fat + i * 4, FREESECT);
  u32(bytes, fat, FATSECT);
  u32(bytes, fat + 4, ENDOFCHAIN);
  for (let i = 0; i < streamSectors; i++) {
    const sectorId = 2 + i;
    u32(bytes, fat + sectorId * 4, i === streamSectors - 1 ? ENDOFCHAIN : sectorId + 1);
  }

  const dir = 2 * SECTOR;
  writeDirectoryEntry(bytes, dir, 'Root Entry', 5, ENDOFCHAIN, 0);
  writeDirectoryEntry(bytes, dir + 128, 'PowerPoint Document', 2, 2, normalized.byteLength);
  bytes.set(normalized, 3 * SECTOR);
  return bytes.buffer;
}
