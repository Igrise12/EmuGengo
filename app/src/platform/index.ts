import type { Platform, SystemId } from '../contracts.ts';

declare global {
  interface Window {
    platform?: Platform;
  }
}

// Browser fallback for development: games picked by hand and held in memory (keyed `system/name`), saves in the Cache API.
const roms = new Map<string, File>();
const saves = () => caches.open('gba-saves');
const saveUrl = (system: SystemId, name: string) => `/saves/${system}/${encodeURIComponent(name)}`;

// Loaded on use: the console modules import this file.
const consoles = () => import('../consoles/index.ts');

const browserPlatform: Platform = {
  async listRoms() {
    const { consoleOfFile } = await consoles();
    return [...roms].flatMap(([key, f]) => {
      const [system, name] = [key.slice(0, key.indexOf('/')) as SystemId, key.slice(key.indexOf('/') + 1)];
      return consoleOfFile(name)?.id === system ? [{ system, name, size: f.size }] : [];
    });
  },
  async romSize(system, name) {
    return roms.get(`${system}/${name}`)?.size ?? -1;
  },
  async readRom(system, name, offset, length) {
    const f = roms.get(`${system}/${name}`);
    if (!f) throw new Error(`File not loaded: ${name}`);
    return new Uint8Array(await f.slice(offset, offset + length).arrayBuffer());
  },
  async readSave(system, name) {
    const r = await (await saves()).match(saveUrl(system, name));
    return r ? new Uint8Array(await r.arrayBuffer()) : null;
  },
  async writeSave(system, name, bytes) {
    await (await saves()).put(saveUrl(system, name), new Response(bytes as Uint8Array<ArrayBuffer>));
  },
  // No folder in a browser: "Open games folder" opens a file picker instead (needs the user's click).
  async openGamesFolder() {
    const { CONSOLE_LIST, consoleOfFile } = await consoles();
    return new Promise((resolve) => {
      const accept = [...CONSOLE_LIST.flatMap((c) => c.exts), '.bin'].join(',');
      const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple: true });
      input.onchange = () => {
        for (const f of input.files ?? []) {
          const system = consoleOfFile(f.name)?.id;
          // A .bin is a PS1 disc track, or a BIOS file where ps1.ts looks for one.
          if (system) roms.set(`${system}/${f.name}`, f);
          else if (/\.bin$/i.test(f.name)) roms.set(`ps1/${/^scph/i.test(f.name) ? 'BIOS/' : ''}${f.name}`, f);
        }
        resolve();
      };
      input.oncancel = () => resolve();
      input.click();
    });
  },
};

// `?.`: the tests import this file where there is no window.
export const platform: Platform = globalThis.window?.platform ?? browserPlatform;
