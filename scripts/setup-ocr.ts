// Puts every OCR engine's files under app/public/ so the app never fetches them at run time:
// Tesseract's worker, cores and jpn data (tesseract/), and the pinned
// manga-ocr and MeikiOCR models (ocr-models/, downloaded once and SHA-256 checked).
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const nm = join(root, 'node_modules');
const pub = join(root, 'app/public');

const copies: [string, string][] = [
  ['tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  // LSTM-only cores (OEM 1); the worker picks one by the CPU's WASM SIMD support.
  ...['lstm', 'simd-lstm', 'relaxedsimd-lstm'].map((v): [string, string] => [`tesseract.js-core/tesseract-core-${v}.wasm.js`, `tesseract/tesseract-core-${v}.wasm.js`]),
  ['@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz', 'tesseract/jpn.traineddata.gz'],
];
for (const [from, to] of copies) {
  await mkdir(dirname(join(pub, to)), { recursive: true });
  await copyFile(join(nm, from), join(pub, to));
}
console.log(`copied ${copies.length} files into ${pub}`);

const HF = 'https://huggingface.co';
const MANGA = `${HF}/onnx-community/manga-ocr-base-ONNX/resolve/f9023406bb2f6b17df67bc4a327c56ecd20611f0`;
// [url, sha256, path under app/public/ocr-models/]
const models: [string, string, string][] = [
  // manga-ocr (Apache-2.0), quantized: the full-precision pair fixed 4 of 214 smoke characters for 340 MB more.
  [`${MANGA}/onnx/encoder_model_quantized.onnx`, 'ddd1af56963093795705fa38da6ce7e6567d1658e7c7359db7e13fcd37dbf279', 'manga-ocr/onnx/encoder_model_quantized.onnx'],
  [`${MANGA}/onnx/decoder_model_quantized.onnx`, '2e7177d2b0a59f1c612b694ed70c13971bee765cc2b2bc7bc9376e4753652f27', 'manga-ocr/onnx/decoder_model_quantized.onnx'],
  // The ONNX conversion ships no tokenizer; the character vocabulary comes from the original model.
  [`${HF}/kha-white/manga-ocr-base/resolve/aa6573bd10b0d446cbf622e29c3e084914df9741/vocab.txt`, '344fbb6b8bf18c57839e924e2c9365434697e0227fac00b88bb4899b78aa594d', 'manga-ocr/vocab.txt'],
  // MeikiOCR (model weights LGPL-3.0): text-line detector and character recogniser.
  [`${HF}/rtr46/meiki.text.detect.v0/resolve/a9cffa4f60cbf72ddb87edf19c6f98a01cd042e6/meiki.text.detect.v0.1.320x192.onnx`, '8cdc5daa5c13a5f93adb40ee2e53ad1a3d2f7e372584c5c665b038adeb74ae6d', 'meiki/meiki.text.detect.v0.1.320x192.onnx'],
  [`${HF}/rtr46/meiki.txt.recognition.v0/resolve/a28cf5874dc2438ebb1c86336be26bcec51e3375/meiki.text.rec.v0.960x32.onnx`, '3e96bc772fbee9717e536a6353032bb944c3382dd2f6960ef4890decda43b000', 'meiki/meiki.text.rec.v0.960x32.onnx'],
];
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
for (const [url, sum, to] of models) {
  const file = join(pub, 'ocr-models', to);
  if (existsSync(file) && sha(await readFile(file)) === sum) continue;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status} for ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha(bytes) !== sum) throw new Error(`SHA-256 mismatch for ${url}: got ${sha(bytes)}, pinned ${sum}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
}
console.log(`${models.length} model files ready in ${join(pub, 'ocr-models')}`);
