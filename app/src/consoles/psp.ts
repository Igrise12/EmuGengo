import type { ConsoleDef } from '../contracts.ts';
import { headInfo, oneFile } from './files.ts';
import { PS_BUTTONS, PS_KEYS, PS_PAD } from './ps1.ts';

const buttons = PS_BUTTONS.filter((b) => !/2$/.test(b.name)).map((b) => ({ ...b, name: b.name.replace(/1$/, ''), label: b.label.replace(/1$/, '') }));
const without2 = <T,>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k]) => !/2$/.test(k)).map(([k, v]) => [k.replace(/1$/, ''), v]));

export const psp: ConsoleDef = {
  id: 'psp',
  name: 'PSP',
  longName: 'PlayStation Portable',
  exts: ['.iso', '.cso'],
  size: { w: 480, h: 272 },
  buttons,
  keys: without2(PS_KEYS),
  pad: without2(PS_PAD),
  ocrScale: 1,
  bottomBox: { x: 16, y: 184, w: 448, h: 80 },
  wholePixels: false,
  reloadOnExit: true,
  states: false,
  createCore: async (canvas) =>
    (await import('../emu/retro.ts')).createRetro(canvas, {
      core: 'ppsspp',
      size: psp.size,
      pad: buttons.map((b) => b.id),
      saveDir: 'PSP',
      states: false,
      assetsTo: '/PPSSPP',
      // A Japanese console: games pick their Japanese text, and ○ confirms in the system dialogs.
      // Backend none = PPSSPP's software renderer. With the hardware one this build emulates on a second thread
      // and hands the sound over without a lock: 4–23 % of it was lost (3–15 holes a second), docs/tech-stack.md §11.
      // shortcut: a 3D-heavy game may be too slow drawn in software; then this needs a core built with PPSSPP's
      // fix (output_audio_buffer_mutex in libretro/libretro.cpp), or a per-game choice of renderer.
      options: { ppsspp_language: 'Japanese', ppsspp_button_preference: 'Circle', ppsspp_backend: 'none' },
    }),
  info: headInfo('psp'),
  files: oneFile('psp'),
};
