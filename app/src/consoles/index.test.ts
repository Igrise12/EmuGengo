import { expect, it } from 'vitest';
import { defaultSettings } from '../contracts.ts';
import { CONSOLE_LIST, consoleOf, consoleOfFile, consoleSettings, withConsole } from './index.ts';

it('gives every button of every console a key, and every pad action a button', () => {
  for (const c of CONSOLE_LIST) {
    expect(c.buttons.filter((b) => !c.keys[b.name]).map((b) => `${c.id}.${b.name}`)).toEqual([]);
    expect([...c.buttons.map((b) => b.name), 'readText', 'fastForward', 'pause'].filter((n) => c.pad[n] === undefined)).toEqual([]);
    expect(c.bottomBox.x + c.bottomBox.w).toBeLessThanOrEqual(c.size.w);
    expect(c.bottomBox.y + c.bottomBox.h).toBeLessThanOrEqual(c.size.h);
  }
});

it('finds the console of a record and of a file', () => {
  expect(consoleOf({}).id).toBe('gba'); // records from before 0.3 have no system
  expect(consoleOf({ system: 'psp' }).id).toBe('psp');
  expect(consoleOfFile('Sub/Game.CUE')?.id).toBe('ps1');
  expect(consoleOfFile('notes.txt')).toBeUndefined();
});

it('layers defaults, pre-0.3 GBA bindings and per-console changes', () => {
  const old = { ...defaultSettings, keys: { ...defaultSettings.keys, a: 'KeyK' }, pad: { a: 3 } };
  expect(consoleSettings(old, 'gba').keys.a).toBe('KeyK');
  expect(consoleSettings(old, 'gba').pad).toMatchObject({ a: 3, b: 1 });
  expect(consoleSettings(old, 'nds').keys.a).toBe('KeyZ'); // the old maps were GBA's only
  expect(consoleSettings(old, 'gba').keys.readText).toBeUndefined(); // panel keys stay global

  // The old map gave pad button 2 (now Pause's default) to B: B keeps it.
  expect(consoleSettings({ ...old, pad: { b: 2 } }, 'gba').pad).toMatchObject({ b: 2, pause: -1 });

  const now = { ...old, consoles: withConsole(old, 'gba', { keys: { a: 'KeyJ' }, ocrScale: 3 }) };
  expect(consoleSettings(now, 'gba')).toMatchObject({ keys: { a: 'KeyJ', b: 'KeyX' }, ocrScale: 3 });
  expect(consoleSettings(now, 'nds').ocrScale).toBe(1);
});
