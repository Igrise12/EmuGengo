// Manual test page for the libretro adapter (emu/retro.ts): pick a console, pick the game's files
// (a disc: its .cue and .bin files, plus the BIOS), boot. Keys: arrows, Z X A S, Enter, Backslash.
// Also driven over CDP: window.dev exposes the emulator and a few measurements.
import { CONSOLES } from '../src/consoles/index.ts';
import type { SystemId } from '../src/contracts.ts';
import type { Retro } from '../src/emu/retro.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const select = $<HTMLSelectElement>('core');
for (const c of Object.values(CONSOLES)) if (c.reloadOnExit) select.add(new Option(c.longName, c.id));
const canvas = $<HTMLCanvasElement>('screen');
const out = $('out');

const dev = {
  emu: null as Retro | null,
  isolated: crossOriginIsolated,
  /** `sram`: the game's save from an earlier run, to check it comes back. */
  async boot(id: SystemId = select.value as SystemId, sram?: Uint8Array) {
    const def = CONSOLES[id];
    const picked = [...$<HTMLInputElement>('files').files!];
    // The file that boots goes first; a disc's tracks and the BIOS sit beside it.
    picked.sort((a, b) => +def.exts.every((e) => !a.name.toLowerCase().endsWith(e)) - +def.exts.every((e) => !b.name.toLowerCase().endsWith(e)));
    const files = await Promise.all(picked.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    const t = performance.now();
    const emu = (await def.createCore(canvas)) as Retro;
    await emu.loadRom(files, sram);
    dev.emu = emu;
    // RetroArch renders at the canvas's CSS size: keep that at the frame size and enlarge with a transform.
    Object.assign(canvas.style, { width: `${def.size.w / devicePixelRatio}px`, height: `${def.size.h / devicePixelRatio}px`, transform: 'scale(2)', transformOrigin: '0 0' });
    let mask = 0;
    const key = (e: KeyboardEvent) => {
      const i = def.buttons.findIndex((b) => def.keys[b.name] === e.code);
      if (i < 0 || (e.target as Element).tagName === 'INPUT') return;
      e.preventDefault();
      mask = e.type === 'keydown' ? mask | (1 << i) : mask & ~(1 << i);
      emu.setKeys(mask);
    };
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    return { bootMs: Math.round(performance.now() - t), canvas: [canvas.width, canvas.height] };
  },
  /** Frames the core ran per second over `sec` seconds. */
  async fps(sec = 10) {
    const count = () => (dev.emu as unknown as { f: { frameCount(): number } }).f.frameCount();
    const [a, t] = [count(), performance.now()];
    await new Promise((r) => setTimeout(r, sec * 1000));
    return Math.round(((count() - a) / (performance.now() - t)) * 10000) / 10;
  },
  /** Share of pixels that are not black, and the number of distinct colours: a black frame gives 0 and 1. */
  look() {
    const d = dev.emu!.frame().data;
    const seen = new Set<number>();
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      seen.add(c);
      if (c) lit++;
    }
    return { lit: Math.round((lit / (d.length / 4)) * 100) / 100, colours: seen.size, canvas: [canvas.width, canvas.height] };
  },
  /** Press one button for `ms`. */
  async tap(name: string, ms = 120) {
    const i = CONSOLES[select.value as SystemId].buttons.findIndex((b) => b.name === name);
    dev.emu!.setKeys(1 << i);
    await new Promise((r) => setTimeout(r, ms));
    dev.emu!.setKeys(0);
  },
  png: () => canvas.toDataURL('image/png'),
};
Object.assign(window, { dev });
$('boot').onclick = () => dev.boot().then((r) => (out.textContent = JSON.stringify(r)), (e: Error) => (out.textContent = `${e.message}\n${dev.emu?.log.join('\n') ?? ''}`));
out.textContent = `crossOriginIsolated: ${crossOriginIsolated}`;
