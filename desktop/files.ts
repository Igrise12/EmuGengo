// Disk side of window.platform. Every name here comes from the web page: treat it as untrusted.
import { mkdir, open, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

/** A bare file name: no separators, no `.`/`..`, no NUL. Throws otherwise. */
export function bareName(name: unknown): string {
  if (typeof name !== 'string' || name === '' || name === '.' || name === '..' || /[/\\\0]/.test(name)) {
    throw new Error(`invalid file name: ${JSON.stringify(name)}`);
  }
  return name;
}

const isRom = (name: string) => /\.gba$/i.test(name);

export async function listRoms(gbaDir: string): Promise<{ name: string; size: number }[]> {
  const entries = await readdir(gbaDir, { withFileTypes: true }).catch(() => []);
  const roms = entries.filter((e) => (e.isFile() || e.isSymbolicLink()) && isRom(e.name));
  return Promise.all(roms.map(async (e) => ({ name: e.name, size: (await stat(join(gbaDir, e.name))).size })));
}

export async function readRom(gbaDir: string, name: unknown): Promise<Buffer> {
  if (!isRom(bareName(name))) throw new Error('only .gba files can be read');
  return readFile(join(gbaDir, name as string));
}

export async function readSave(savesDir: string, name: unknown): Promise<Buffer | null> {
  try {
    return await readFile(join(savesDir, bareName(name)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** Write a temp file, flush it, then rename over the old save, so a crash never leaves a half-written save. */
export async function writeSave(savesDir: string, name: unknown, bytes: unknown): Promise<void> {
  const file = join(savesDir, bareName(name));
  if (!(bytes instanceof Uint8Array)) throw new Error('save data must be bytes');
  await mkdir(savesDir, { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`; // unique: overlapping saves to one slot must not share it
  const fh = await open(tmp, 'w');
  try {
    await fh.writeFile(bytes);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await rename(tmp, file);
}

/** Dev only: test/frames/<game>/NN.png + NN.txt (next free number) and region.json. */
export async function saveTestFrame(framesDir: string, game: unknown, png: unknown, text: unknown, regions: unknown) {
  if (!(png instanceof Uint8Array) || typeof text !== 'string') throw new Error('bad test frame');
  const dir = join(framesDir, bareName(game));
  await mkdir(dir, { recursive: true });
  const used = (await readdir(dir)).map((f) => /^(\d+)\.png$/.exec(f)?.[1]).filter(Boolean).map(Number);
  const nn = String(Math.max(0, ...used) + 1).padStart(2, '0');
  await writeFile(join(dir, `${nn}.png`), png);
  await writeFile(join(dir, `${nn}.txt`), text);
  await writeFile(join(dir, 'region.json'), JSON.stringify(regions, null, 2));
}
