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

// Must equal ConsoleDef.name and ConsoleDef.exts in app/src/consoles/ (shell.test.ts checks). `reads`: also readable, never listed.
export const CONSOLES: Record<string, { folder: string; exts: string[]; reads?: string[] }> = {
  gba: { folder: 'GBA', exts: ['.gba'] },
  nds: { folder: 'NDS', exts: ['.nds'] },
  ps1: { folder: 'PS1', exts: ['.cue'], reads: ['.bin', '.img'] }, // disc tracks, and BIOS files under BIOS/
  psp: { folder: 'PSP', exts: ['.iso', '.cso'] },
};

const MAX_READ = 64 * 2 ** 20;
const endsWith = (name: string, exts: string[]) => exts.some((e) => name.toLowerCase().endsWith(e));

function consoleOf(system: unknown) {
  if (typeof system !== 'string' || !Object.hasOwn(CONSOLES, system)) throw new Error(`unknown console: ${JSON.stringify(system)}`);
  return CONSOLES[system];
}

/** A name inside a console's folder: `game.nds` or `Some folder/game.cue`, each part a bareName. Throws otherwise. */
export function relName(name: unknown): string {
  const parts = typeof name === 'string' ? name.split('/') : [];
  if (parts.length < 1 || parts.length > 2) throw new Error(`invalid file name: ${JSON.stringify(name)}`);
  parts.forEach(bareName);
  return name as string;
}

function romPath(gamesDir: string, system: unknown, name: unknown): string {
  const c = consoleOf(system);
  if (!endsWith(relName(name), [...c.exts, ...(c.reads ?? [])])) throw new Error(`${c.folder} files of this kind cannot be read`);
  return join(gamesDir, c.folder, name as string);
}

/** Games directly in each console's folder and one folder below; `stat` follows symbolic links. */
export async function listRoms(gamesDir: string): Promise<{ system: string; name: string; size: number }[]> {
  const out: { system: string; name: string; size: number }[] = [];
  for (const [system, c] of Object.entries(CONSOLES)) {
    const visit = async (sub: string) => {
      for (const name of await readdir(join(gamesDir, c.folder, sub)).catch(() => [])) {
        const info = await stat(join(gamesDir, c.folder, sub, name)).catch(() => null);
        if (info?.isFile() && endsWith(name, c.exts)) out.push({ system, name: sub + name, size: info.size });
        else if (info?.isDirectory() && !sub && !name.startsWith('.') && !/^(saves|bios)$/i.test(name)) await visit(`${name}/`);
      }
    };
    await visit('');
  }
  return out;
}

/** Size in bytes, -1 when the file does not exist. */
export async function romSize(gamesDir: string, system: unknown, name: unknown): Promise<number> {
  const info = await stat(romPath(gamesDir, system, name)).catch(() => null);
  return info?.isFile() ? info.size : -1;
}

/** `length` bytes from `offset`, fewer at the end of the file. Never the whole file: a disc is up to 1.8 GB. */
export async function readRom(gamesDir: string, system: unknown, name: unknown, offset: unknown, length: unknown): Promise<Buffer> {
  const file = romPath(gamesDir, system, name);
  const ok = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!ok(offset) || !ok(length) || length > MAX_READ) throw new Error('bad read range');
  const buf = Buffer.alloc(length);
  const fh = await open(file, 'r');
  try {
    let got = 0;
    while (got < length) {
      const { bytesRead } = await fh.read(buf, got, length - got, offset + got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    return buf.subarray(0, got);
  } finally {
    await fh.close();
  }
}

const savesDir = (gamesDir: string, system: unknown) => join(gamesDir, consoleOf(system).folder, 'saves');

export async function readSave(gamesDir: string, system: unknown, name: unknown): Promise<Buffer | null> {
  try {
    return await readFile(join(savesDir(gamesDir, system), bareName(name)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** Write a temp file, flush it, then rename over the old save, so a crash never leaves a half-written save. */
export async function writeSave(gamesDir: string, system: unknown, name: unknown, bytes: unknown): Promise<void> {
  const dir = savesDir(gamesDir, system);
  const file = join(dir, bareName(name));
  if (!(bytes instanceof Uint8Array)) throw new Error('save data must be bytes');
  await mkdir(dir, { recursive: true });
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
