import type { ConsoleDef } from '../contracts.ts';
import { headInfo, oneFile } from './files.ts';

export const nds: ConsoleDef = {
  id: 'nds',
  name: 'NDS',
  longName: 'Nintendo DS',
  exts: ['.nds'],
  // Both 256×192 screens, the touch screen below: a text box can be marked on either.
  size: { w: 256, h: 384 },
  buttons: [
    { name: 'a', label: 'A', id: 8 },
    { name: 'b', label: 'B', id: 0 },
    { name: 'x', label: 'X', id: 9 },
    { name: 'y', label: 'Y', id: 1 },
    { name: 'select', label: 'Select', id: 2 },
    { name: 'start', label: 'Start', id: 3 },
    { name: 'right', label: 'Right', id: 7 },
    { name: 'left', label: 'Left', id: 6 },
    { name: 'up', label: 'Up', id: 4 },
    { name: 'down', label: 'Down', id: 5 },
    { name: 'r', label: 'R', id: 11 },
    { name: 'l', label: 'L', id: 10 },
  ],
  keys: { a: 'KeyZ', b: 'KeyX', x: 'KeyD', y: 'KeyC', l: 'KeyA', r: 'KeyS', start: 'Enter', select: 'Backslash', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  pad: { a: 0, b: 1, y: 2, x: 3, l: 4, r: 5, readText: 6, fastForward: 7, select: 8, start: 9, pause: 10, up: 12, down: 13, left: 14, right: 15 },
  ocrScale: 1,
  // The lower part of the top screen.
  bottomBox: { x: 4, y: 136, w: 248, h: 52 },
  wholePixels: false,
  reloadOnExit: true,
  states: true,
  screens: [
    { name: 'Top screen', x: 0, y: 0, w: 256, h: 192 },
    { name: 'Touch screen', x: 0, y: 192, w: 256, h: 192 },
  ],
  createCore: async (canvas) =>
    (await import('../emu/retro.ts')).createRetro(canvas, {
      core: 'desmume',
      size: nds.size,
      pad: nds.buttons.map((b) => b.id),
      savExt: '.dsv',
      options: { desmume_screens_layout: 'top/bottom', desmume_screens_gap: '0', desmume_pointer_mouse: 'enabled', desmume_pointer_type: 'touch' },
    }),
  // The header's title is 12 letters, cut off (`GYAKUTEN YOM`): the file name reads better.
  info: headInfo('nds'),
  files: oneFile('nds'),
};
