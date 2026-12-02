import { expect, test } from 'vitest';
import { consoleSettings } from '../../consoles/index.ts';
import { defaultSettings } from '../../contracts.ts';
import { freeKey, rebind, resetControls } from './SettingsDialog.tsx';

test('rebind moves a binding and clears it where it was taken', () => {
  expect(rebind({ a: 'KeyZ', b: 'KeyX', start: 'Enter' }, 'a', 'KeyX', '')).toEqual({ a: 'KeyX', b: '' });
  expect(rebind({ a: 0, b: 1 }, 'b', 1, -1)).toEqual({});
});

test('resetControls returns GBA to its defaults, pre-0.3 global bindings included', () => {
  const s = { ...defaultSettings, keys: { ...defaultSettings.keys, a: 'KeyK', readText: 'KeyQ' }, pad: { a: 7 }, consoles: { gba: { pad: { b: 3 }, ocrScale: 2 }, nds: { keys: { x: 'KeyE' } } } };
  const after = { ...s, ...resetControls(s, 'gba') };
  expect(consoleSettings(after, 'gba')).toEqual({ ...consoleSettings(defaultSettings, 'gba'), ocrScale: 2 });
  expect(after.keys).toEqual(defaultSettings.keys);
  expect(after.consoles.nds).toEqual({ keys: { x: 'KeyE' } });
  const nds = { ...s, ...resetControls(s, 'nds') };
  expect(consoleSettings(nds, 'nds').keys).toEqual(consoleSettings(defaultSettings, 'nds').keys);
  expect(nds.keys.a).toBe('KeyK');
});

test('a panel key set while one console is shown is taken off the other consoles\' buttons', () => {
  // Pause → D while GBA is shown: D is NDS X and PlayStation △ by default.
  const consoles = freeKey(defaultSettings, {}, 'KeyD', 'gba');
  expect(consoles.nds?.keys).toEqual({ x: '' });
  expect(consoles.ps1?.keys).toEqual({ triangle: '' });
  expect(consoles.gba).toBeUndefined();
});
