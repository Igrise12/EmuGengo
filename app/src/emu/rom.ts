export interface RomInfo {
  /** SHA-1 hex of the whole file. */
  id: string;
  title: string;
  gameCode: string;
}

const ascii = (b: Uint8Array) => String.fromCharCode(...b).replace(/\0+$/, '').trim();

export async function romInfo(bytes: Uint8Array): Promise<RomInfo> {
  // Header complement check over 0xA0–0xBC, the same one the GBA BIOS runs before booting.
  let sum = 0;
  for (let i = 0xa0; i <= 0xbc; i++) sum -= bytes[i] ?? 0;
  if (bytes.length < 0xc0 || ((sum - 0x19) & 0xff) !== bytes[0xbd]) {
    throw new Error('Not a GBA ROM: the header checksum at 0xBD does not match.');
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>));
  return {
    id: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''),
    title: ascii(bytes.subarray(0xa0, 0xac)),
    gameCode: ascii(bytes.subarray(0xac, 0xb0)),
  };
}
