// Reading a game's files through window.platform, the same way for every console.
import type { ConsoleDef, SystemId } from '../contracts.ts';
import { platform } from '../platform/index.ts';

const MIB = 2 ** 20;
/** The most one platform.readRom call may return. */
export const CHUNK = 64 * MIB;

/** A whole file, read in parts into one array: a disc image does not fit in one message from the shell. */
export async function readWhole(system: SystemId, name: string): Promise<Uint8Array> {
  const size = await platform.romSize(system, name);
  if (size < 0) throw new Error(`File not found: ${name}`);
  const out = new Uint8Array(size);
  for (let at = 0; at < size; at += CHUNK) out.set(await platform.readRom(system, name, at, Math.min(CHUNK, size - at)), at);
  return out;
}

export const baseName = (name: string) => name.split('/').pop()!;
export const folderOf = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);

/** `0186 - Gyakuten Saiban - Yomigaeru Gyakuten (J)(Trashman).nds` → `Gyakuten Saiban - Yomigaeru Gyakuten`. */
export const titleOf = (name: string) =>
  baseName(name)
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+\s*-\s*/, '')
    .replace(/\s*[([].*$/, '')
    .replace(/_/g, ' ')
    .trim() || baseName(name);

/** Id of a game too big to hash whole: SHA-1 of its first MiB, `-`, its size. */
export async function headId(head: Uint8Array, size: number): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', head as Uint8Array<ArrayBuffer>));
  return `${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}-${size}`;
}

/** The data files a cue sheet names, in order. */
export const cueTracks = (cue: string) => [...cue.matchAll(/^\s*FILE\s+"([^"]+)"/gim)].map((m) => m[1]);

/** ConsoleDef.info from the file's first MiB. `title` reads a title from the header; without one the file name gives it. */
export const headInfo =
  (system: SystemId, title?: (head: Uint8Array) => string): ConsoleDef['info'] =>
  async (name, bytes) => {
    const size = bytes ? bytes.length : await platform.romSize(system, name);
    const head = bytes ? bytes.subarray(0, MIB) : await platform.readRom(system, name, 0, Math.min(MIB, size));
    return { id: await headId(head, size), title: title?.(head) || titleOf(name) };
  };

/** ConsoleDef.files for a game that is one file. */
export const oneFile =
  (system: SystemId): ConsoleDef['files'] =>
  async (name, bytes) => [{ name: baseName(name), bytes: bytes ?? (await readWhole(system, name)) }];
