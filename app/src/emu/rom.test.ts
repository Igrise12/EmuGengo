import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { romInfo } from './rom.ts';

function fakeRom(title: string, code: string) {
  const b = new Uint8Array(0x200);
  b.set(new TextEncoder().encode(title), 0xa0);
  b.set(new TextEncoder().encode(code), 0xac);
  let sum = 0;
  for (let i = 0xa0; i <= 0xbc; i++) sum -= b[i];
  b[0xbd] = (sum - 0x19) & 0xff;
  return b;
}

describe('romInfo', () => {
  it('reads title and game code from the header and hashes the file', async () => {
    const rom = fakeRom('GYAKUTEN', 'ASBJ');
    expect(await romInfo(rom)).toEqual({
      id: createHash('sha1').update(rom).digest('hex'),
      title: 'GYAKUTEN',
      gameCode: 'ASBJ',
    });
  });

  it('rejects a bad header checksum', async () => {
    const rom = fakeRom('GYAKUTEN', 'ASBJ');
    rom[0xbd] ^= 1;
    await expect(romInfo(rom)).rejects.toThrow(/Not a GBA ROM/);
  });

  it('rejects a file too short to hold a header', async () => {
    await expect(romInfo(new Uint8Array(16))).rejects.toThrow(/Not a GBA ROM/);
  });
});
