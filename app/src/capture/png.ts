// Minimal PNG codec over the platform's (De)CompressionStream, so Node (ocr-score) and the browser share it.

/** Pixels in ImageData's layout; `data` has 1 (grey) or 4 (RGBA) bytes per pixel. */
export interface Img {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Encodes grey (1 byte/pixel) or RGBA (4 bytes/pixel) as an 8-bit PNG, filter 0 on every row. */
export async function encodePng(img: Img): Promise<Uint8Array> {
  const { width: w, height: h } = img;
  const ch = img.data.length / (w * h);
  if (ch !== 1 && ch !== 4) throw new Error('encodePng: need 1 or 4 bytes per pixel');
  const raw = new Uint8Array((w * ch + 1) * h);
  for (let y = 0; y < h; y++) raw.set(img.data.subarray(y * w * ch, (y + 1) * w * ch), y * (w * ch + 1) + 1);
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, ch === 1 ? 0 : 6, 0, 0, 0], 8);
  const chunks: [string, Uint8Array][] = [['IHDR', ihdr], ['IDAT', await pipe(raw, new CompressionStream('deflate'))], ['IEND', new Uint8Array()]];
  const out = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  for (const [type, data] of chunks) {
    const c = new Uint8Array(12 + data.length);
    const v = new DataView(c.buffer);
    v.setUint32(0, data.length);
    c.set(new TextEncoder().encode(type), 4);
    c.set(data, 8);
    v.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length)));
    out.push(c);
  }
  return new Uint8Array(await new Blob(out as Uint8Array<ArrayBuffer>[]).arrayBuffer());
}

/** Decodes a non-interlaced 8-bit grey, grey+alpha, RGB or RGBA PNG to RGBA. */
export async function decodePng(png: Uint8Array): Promise<Img> {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let w = 0, h = 0, type = -1;
  const idat: Uint8Array[] = [];
  for (let p = 8; p < png.length; ) {
    const len = v.getUint32(p);
    const name = String.fromCharCode(...png.subarray(p + 4, p + 8));
    const data = png.subarray(p + 8, p + 8 + len);
    if (name === 'IHDR') {
      [w, h, type] = [v.getUint32(p + 8), v.getUint32(p + 12), data[9]];
      if (data[8] !== 8 || data[12] !== 0 || ![0, 2, 4, 6].includes(type)) throw new Error('decodePng: only 8-bit, non-interlaced, non-palette PNGs');
    }
    if (name === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const ch = [1, 0, 3, 0, 2, 0, 4][type];
  const raw = await pipe(new Uint8Array(await new Blob(idat as Uint8Array<ArrayBuffer>[]).arrayBuffer()), new DecompressionStream('deflate'));
  const stride = w * ch;
  const px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const r = raw[y * (stride + 1) + 1 + x];
      const a = x >= ch ? px[y * stride + x - ch] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= ch && y > 0 ? px[(y - 1) * stride + x - ch] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[y * stride + x] = (r + pred) & 255;
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = px.subarray(i * ch, i * ch + ch);
    rgba.set(ch < 3 ? [s[0], s[0], s[0], ch === 2 ? s[1] : 255] : [s[0], s[1], s[2], ch === 4 ? s[3] : 255], i * 4);
  }
  return { data: rgba, width: w, height: h };
}
