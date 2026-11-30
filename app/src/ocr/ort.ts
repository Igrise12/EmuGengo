// The one ONNX Runtime both ONNX engines (manga.ts, meiki.ts) share: its env is global, and whichever engine
// creates the first session fixes the settings for both.
import * as ort from 'onnxruntime-web';

if (typeof document !== 'undefined') {
  // Never the library's CDN default: Vite serves the binary from the app's own origin (the same file its
  // bundled JSEP glue expects). Not reached in Node, which loads the package's own files.
  ort.env.wasm.wasmPaths = { wasm: (await import('onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url')).default };
  // Inference runs in ONNX Runtime's own worker so the emulator on the main thread keeps running.
  ort.env.wasm.proxy = true;
}

export { ort };
