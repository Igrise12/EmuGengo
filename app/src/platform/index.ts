import type { Platform } from '../contracts.ts';

declare global {
  interface Window {
    platform?: Platform;
  }
}

// Browser fallback for development: ROMs picked by hand and held in memory, saves in the Cache API.
const roms = new Map<string, File>();
const saves = () => caches.open('gba-saves');
const saveUrl = (name: string) => `/saves/${encodeURIComponent(name)}`;

const browserPlatform: Platform = {
  async listRoms() {
    return [...roms.values()].map((f) => ({ name: f.name, size: f.size }));
  },
  async readRom(name) {
    const f = roms.get(name);
    if (!f) throw new Error(`ROM not loaded: ${name}`);
    return new Uint8Array(await f.arrayBuffer());
  },
  async readSave(name) {
    const r = await (await saves()).match(saveUrl(name));
    return r ? new Uint8Array(await r.arrayBuffer()) : null;
  },
  async writeSave(name, bytes) {
    await (await saves()).put(saveUrl(name), new Response(bytes as Uint8Array<ArrayBuffer>));
  },
  // No folder in a browser: "Open GBA folder" opens a file picker instead (needs the user's click).
  openGbaFolder() {
    return new Promise((resolve) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.gba', multiple: true });
      input.onchange = () => {
        for (const f of input.files ?? []) roms.set(f.name, f);
        resolve();
      };
      input.oncancel = () => resolve();
      input.click();
    });
  },
};

export const platform: Platform = window.platform ?? browserPlatform;
