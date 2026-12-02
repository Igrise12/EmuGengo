// Puts the NDS, PS1 and PSP emulator cores under app/public/cores/ so the app never fetches them at run time.
// The cores are EmulatorJS's builds of RetroArch with one libretro core each (GPL; licences in the About text).
// Each archive is downloaded once, SHA-256 checked and unpacked with the system's `7z`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const out = join(root, 'app/public/cores');
const cache = join(root, '.cache/cores');
// 4.2.3, the newest release on npm, cannot be used: its PPSSPP gets no hardware renderer (broken text, software
// speed) and its cores leak every save state. 4.3.0-pre fixes both.
const CDN = 'https://cdn.emulatorjs.org/4.3.0-pre/data/cores';

// [file on the CDN, sha256, folder under app/public/cores/]
const archives: [string, string, string][] = [
  ['desmume-thread-wasm.data', 'd81f2572531e8d6a0c52bc1a667cd9b0e19827bad6aa86d739d933acef8be494', 'desmume'],
  ['pcsx_rearmed-thread-wasm.data', '75d367659a641630bda815141705407964e12b346071fe4dc24a34238dba1521', 'pcsx_rearmed'],
  ['ppsspp-thread-wasm.data', 'b75f51aa9c66bfb20c3b056b0dc5f9246516648786d0f0e73d636f224ff9080f', 'ppsspp'],
  // PPSSPP's own data files (fonts, shaders, language tables); the core reads them from /PPSSPP/.
  ['ppsspp-assets.zip', '360f2a62b4bbb3e1e29f7afbce4d635ad1f225b821b011792dcde32af410d393', 'ppsspp/assets'],
];

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
await mkdir(cache, { recursive: true });
for (const [name, sum, dir] of archives) {
  const file = join(cache, name);
  const to = join(out, dir);
  const stamp = join(to, '.sha256');
  if (existsSync(stamp) && (await readFile(stamp, 'utf8')) === sum) continue;
  if (!existsSync(file) || sha(await readFile(file)) !== sum) {
    console.log(`Downloading ${CDN}/${name}`);
    const res = await fetch(`${CDN}/${name}`);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status} for ${name}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (sha(bytes) !== sum) throw new Error(`SHA-256 mismatch for ${name}: got ${sha(bytes)}, pinned ${sum}`);
    await writeFile(file, bytes);
  }
  await mkdir(to, { recursive: true });
  execFileSync('7z', ['x', '-y', `-o${to}`, file], { stdio: 'ignore' });
  await writeFile(stamp, sum);
}

// The adapter cannot list a folder over HTTP: give it the asset paths.
const assets = join(out, 'ppsspp/assets');
const list = (await readdir(assets, { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile() && e.name !== '.sha256')
  .map((e) => join(e.parentPath, e.name).slice(assets.length + 1))
  .sort();
await writeFile(join(out, 'ppsspp/assets.json'), JSON.stringify(list));
console.log(`${archives.length} core archives ready in ${out}`);
