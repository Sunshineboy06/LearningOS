import { describe, expect, it } from 'vitest';
import { encodeQrMatrix, qrMatrixPath } from './qr';

const HELLO_WORLD_MATRIX = [
  '111111100101101111111',
  '100000100010001000001',
  '101110101111001011101',
  '101110101110101011101',
  '101110101010101011101',
  '100000101001001000001',
  '111111101010101111111',
  '000000001010000000000',
  '101111100101001111100',
  '011011010101111111101',
  '101011110110111001110',
  '101001000101110011100',
  '000101111100111000001',
  '000000001010100011001',
  '111111100001001000110',
  '100000101000010101111',
  '101110101001001100001',
  '101110101100111111000',
  '101110101100100100100',
  '100000100110110011100',
  '111111101101101010010'
];

describe('QR encoder', () => {
  it('matches the reference matrix for "hello world" (level M, version 1, mask 2)', () => {
    const matrix = encodeQrMatrix('hello world');
    expect(matrix.version).toBe(1);
    expect(matrix.size).toBe(21);
    expect(matrix.mask).toBe(2);
    const rows = matrix.modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));
    expect(rows).toEqual(HELLO_WORLD_MATRIX);
  });

  it('draws finder patterns, timing patterns, dark module and valid format bits', () => {
    const matrix = encodeQrMatrix(JSON.stringify({ v: 1, pin: '123456', nonce: '0123456789abcdef0123456789abcdef' }));
    const { size, modules, mask, version } = matrix;
    expect(version).toBeGreaterThanOrEqual(1);
    expect(size).toBe(version * 4 + 17);

    for (let i = 0; i < 7; i++) {
      expect(modules[0][i]).toBe(true);
      expect(modules[i][0]).toBe(true);
      expect(modules[0][size - 1 - i]).toBe(true);
      expect(modules[size - 1][i]).toBe(true);
    }
    for (let i = 8; i < size - 8; i++) {
      expect(modules[6][i]).toBe(i % 2 === 0);
      expect(modules[i][6]).toBe(i % 2 === 0);
    }
    expect(modules[size - 8][8]).toBe(true);

    let bits = 0;
    const coords: Array<[number, number]> = [
      ...Array.from({ length: 6 }, (_, i) => [8, i] as [number, number]),
      [8, 7],
      [8, 8],
      [7, 8],
      ...Array.from({ length: 6 }, (_, i) => [14 - (9 + i), 8] as [number, number])
    ];
    coords.forEach(([x, y], i) => {
      if (modules[y][x]) bits |= 1 << i;
    });
    const format = bits ^ 0x5412;
    const dataBits = format >> 10;
    expect((dataBits >> 3) & 3).toBe(0); // error correction level M
    expect(dataBits & 7).toBe(mask);
    let rem = dataBits;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    expect(bits).toBe(((dataBits << 10) | rem) ^ 0x5412);
  });

  it('picks the smallest version that fits the payload', () => {
    expect(encodeQrMatrix('A').version).toBe(1);
    expect(encodeQrMatrix('x'.repeat(150)).version).toBe(8);
    expect(encodeQrMatrix('x'.repeat(300)).version).toBe(13);
    const pairPayload = JSON.stringify({
      v: 1,
      serverId: 'lo_0123456789abcdef',
      serverName: '宿舍电脑',
      endpoints: [
        { kind: 'lan', url: 'http://192.168.1.8:5202' },
        { kind: 'lan', url: 'http://127.0.0.1:5202' },
        { kind: 'vpn', url: 'http://100.76.129.64:5202' }
      ],
      pin: '123456',
      nonce: '0123456789abcdef0123456789abcdef',
      expiresAt: 1767139200000
    });
    const pairMatrix = encodeQrMatrix(pairPayload);
    expect(pairMatrix.version).toBeGreaterThanOrEqual(1);
    expect(pairMatrix.version).toBeLessThanOrEqual(20);
  });

  it('throws when the payload exceeds version 40 capacity', () => {
    expect(() => encodeQrMatrix('x'.repeat(3000))).toThrow();
  });

  it('builds a compact SVG path shifted by the quiet zone', () => {
    const matrix = encodeQrMatrix('hello world');
    const d = qrMatrixPath(matrix);
    expect(d.startsWith('M4,4h7v1h-7z')).toBe(true);
    expect(qrMatrixPath(matrix, 0).startsWith('M0,0h7v1h-7z')).toBe(true);
    let darkCount = 0;
    for (const row of matrix.modules) for (const cell of row) if (cell) darkCount++;
    let pathCount = 0;
    for (let y = 0; y < matrix.size; y++) {
      for (let x = 0; x < matrix.size; x++) {
        if (matrix.modules[y][x] && (x === 0 || !matrix.modules[y][x - 1])) pathCount++;
      }
    }
    expect(d.match(/M/g)?.length).toBe(pathCount);
    expect(darkCount).toBeGreaterThan(100);
  });
});
