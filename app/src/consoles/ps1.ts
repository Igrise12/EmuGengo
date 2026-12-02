import type { ConsoleDef, ConsoleButton } from '../contracts.ts';
import { platform } from '../platform/index.ts';
import { baseName, cueTracks, folderOf, headInfo, readWhole, titleOf } from './files.ts';

/** The PlayStation pad without sticks; PSP uses the same buttons minus L2 and R2. */
export const PS_BUTTONS: ConsoleButton[] = [
  { name: 'circle', label: '○', id: 8 },
  { name: 'cross', label: '✕', id: 0 },
  { name: 'triangle', label: '△', id: 9 },
  { name: 'square', label: '□', id: 1 },
  { name: 'select', label: 'Select', id: 2 },
  { name: 'start', label: 'Start', id: 3 },
  { name: 'right', label: 'Right', id: 7 },
  { name: 'left', label: 'Left', id: 6 },
  { name: 'up', label: 'Up', id: 4 },
  { name: 'down', label: 'Down', id: 5 },
  { name: 'r1', label: 'R1', id: 11 },
  { name: 'l1', label: 'L1', id: 10 },
  { name: 'r2', label: 'R2', id: 13 },
  { name: 'l2', label: 'L2', id: 12 },
];
// ○ confirms in Japanese games, so it takes the key and pad button that A has on the other consoles.
export const PS_KEYS = { circle: 'KeyZ', cross: 'KeyX', triangle: 'KeyD', square: 'KeyC', l1: 'KeyA', r1: 'KeyS', l2: 'KeyQ', r2: 'KeyW', start: 'Enter', select: 'Backslash', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
export const PS_PAD = { circle: 0, cross: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: -1, r2: -1, readText: 6, fastForward: 7, select: 8, start: 9, pause: 10, up: 12, down: 13, left: 14, right: 15 };

// Your own console's BIOS, in PS1/BIOS/. Without one the core uses its built-in replacement, which runs fewer games.
// shortcut: known model numbers in upper or lower case only (the shell cannot list a folder); list PS1/BIOS/ if other names turn up.
const BIOS = [1001, 5501, 7001, 1000, 3000, 5500, 7000, 1002, 5502, 7002, 3500, 5000, 7003, 7500, 7501, 7502, 9000, 9001, 9002, 100, 101, 102]
  .map((n) => `SCPH${n}.BIN`)
  .flatMap((n) => [n, n.toLowerCase()]);

const firstTrack = async (cue: string) => folderOf(cue) + cueTracks(new TextDecoder().decode(await readWhole('ps1', cue)))[0];

export const ps1: ConsoleDef = {
  id: 'ps1',
  name: 'PS1',
  longName: 'PlayStation',
  // A disc is listed by its cue sheet; the sheet names the .bin tracks beside it.
  exts: ['.cue'],
  // Games switch between 256 to 640 pixels wide; the core scales every mode to this one size, so boxes stay put.
  size: { w: 640, h: 480 },
  buttons: PS_BUTTONS,
  keys: PS_KEYS,
  pad: PS_PAD,
  ocrScale: 1,
  bottomBox: { x: 32, y: 336, w: 576, h: 112 },
  wholePixels: false,
  reloadOnExit: true,
  states: true,
  createCore: async (canvas) =>
    (await import('../emu/retro.ts')).createRetro(canvas, { core: 'pcsx_rearmed', size: ps1.size, pad: ps1.buttons.map((b) => b.id), savExt: '.srm' }),
  // The id comes from the first track; the title from the cue's own name.
  info: async (name) => ({ id: (await headInfo('ps1')(await firstTrack(name))).id, title: titleOf(name) }),
  files: async (name) => {
    const cue = await readWhole('ps1', name);
    const tracks = cueTracks(new TextDecoder().decode(cue));
    const files = [{ name: baseName(name), bytes: cue }];
    for (const t of tracks) files.push({ name: t, bytes: await readWhole('ps1', folderOf(name) + t) });
    for (const b of BIOS) {
      if ((await platform.romSize('ps1', `BIOS/${b}`)) < 0) continue;
      files.push({ name: b.toLowerCase(), bytes: await readWhole('ps1', `BIOS/${b}`) });
      break;
    }
    return files;
  },
};
