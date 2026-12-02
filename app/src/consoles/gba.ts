import type { ConsoleDef } from '../contracts.ts';
import { romInfo } from '../emu/rom.ts';
import { oneFile, readWhole } from './files.ts';

export const gba: ConsoleDef = {
  id: 'gba',
  name: 'GBA',
  longName: 'Game Boy Advance',
  exts: ['.gba'],
  size: { w: 240, h: 160 },
  // GBA KEYINPUT bit order (bit 0 = A): mGBA's own button numbering.
  buttons: [
    { name: 'a', label: 'A', id: 0 },
    { name: 'b', label: 'B', id: 1 },
    { name: 'select', label: 'Select', id: 2 },
    { name: 'start', label: 'Start', id: 3 },
    { name: 'right', label: 'Right', id: 4 },
    { name: 'left', label: 'Left', id: 5 },
    { name: 'up', label: 'Up', id: 6 },
    { name: 'down', label: 'Down', id: 7 },
    { name: 'r', label: 'R', id: 8 },
    { name: 'l', label: 'L', id: 9 },
  ],
  keys: { a: 'KeyZ', b: 'KeyX', l: 'KeyA', r: 'KeyS', start: 'Enter', select: 'Backslash', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  pad: { a: 0, b: 1, pause: 2, readText: 3, l: 4, r: 5, fastForward: 7, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 },
  ocrScale: 1,
  // The lower 3/10 of the screen: where most GBA games put their dialogue box.
  // Inset from the screen edge: a box frame inside the region is read as stray characters.
  bottomBox: { x: 4, y: 114, w: 232, h: 44 },
  wholePixels: true,
  reloadOnExit: false,
  states: true,
  createCore: async (canvas) => (await import('../emu/index.ts')).createEmu(canvas),
  // The whole file is hashed: cards and history from before 0.3 refer to this id.
  info: async (name, bytes) => romInfo(bytes ?? (await readWhole('gba', name))),
  files: oneFile('gba'),
};
