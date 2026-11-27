// Downloads the pinned Yomitan Chrome build into <userData>/yomitan (once per version).
// Run: node desktop/scripts/fetch-yomitan.ts
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TAG = '26.11.10.0';
const ZIP_URL = `https://github.com/yomidevs/yomitan/releases/download/${TAG}/yomitan-chrome.zip`;
const ZIP_SHA256 = '1b3da1728cd322f38be246cd3bf26ac9a74d57d8d77a3afc0d21daf795031d07';
const LICENSE_URL = `https://raw.githubusercontent.com/yomidevs/yomitan/${TAG}/LICENSE`;
const LICENSE_SHA256 = '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903';

async function download(url: string, sha256: string): Promise<Buffer> {
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status} for ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== sha256) throw new Error(`SHA-256 mismatch for ${url}: got ${sum}, pinned ${sha256}`);
  return bytes;
}

// Same path Electron's app.getPath('userData') gives on Linux: $XDG_CONFIG_HOME (or ~/.config) + package name.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), pkg.name, 'yomitan');
const stamp = join(dir, '.release');

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === TAG) {
  console.log(`Yomitan ${TAG} already in ${dir}`);
} else {
  const zip = await download(ZIP_URL, ZIP_SHA256);
  const cache = fileURLToPath(new URL('../../.cache/', import.meta.url));
  mkdirSync(cache, { recursive: true });
  const zipPath = join(cache, `yomitan-chrome-${TAG}.zip`);
  writeFileSync(zipPath, zip);
  // A new folder per version replaces the old one; Yomitan's data lives in the session, keyed by the folder path, not here.
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execFileSync('/usr/bin/unzip', ['-q', zipPath, '-d', dir], { stdio: 'inherit' });
  // The zip has no LICENSE file, so take it from the repository at the same tag.
  writeFileSync(join(dir, 'LICENSE'), await download(LICENSE_URL, LICENSE_SHA256));
  writeFileSync(stamp, TAG);
  console.log(`Yomitan ${TAG} (sha256 ${ZIP_SHA256}) unpacked into ${dir}`);
}
