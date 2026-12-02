import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bareName, CONSOLES, listRoms, readRom, readSave, relName, romSize, writeSave } from './files.ts';
import { isolationHeaders, resolvePath, serve } from './serve.ts';

describe('bareName', () => {
  it.each(['game.gba', 'game.sav', 'Pokémon (J).gba', 'a..b.sav'])('accepts %s', (n) => expect(bareName(n)).toBe(n));
  it.each(['', '.', '..', '../x.sav', 'a/b.gba', 'a\\b.gba', '/etc/passwd', 'x\0.gba', 42, null])('rejects %j', (n) =>
    expect(() => bareName(n)).toThrow(),
  );
});

describe('relName', () => {
  it.each(['game.nds', 'Final Fantasy VII/Final Fantasy VII.cue', 'BIOS/SCPH1001.BIN'])('accepts %s', (n) => expect(relName(n)).toBe(n));
  it.each(['', '../x.cue', 'a/b/c.cue', '/etc/passwd', 'a\\b.nds', 'a//b.cue', 'a/', '/a', 42])('rejects %j', (n) => expect(() => relName(n)).toThrow());
});

it('the console table matches the console registry', async () => {
  const registry = '../app/src/consoles/index.ts'; // a variable, so tsc -p desktop does not pull app/src into the shell build
  const { CONSOLE_LIST } = (await import(registry)) as { CONSOLE_LIST: { id: string; name: string; exts: string[] }[] };
  expect(CONSOLE_LIST.map((c) => [c.id, CONSOLES[c.id].folder, CONSOLES[c.id].exts])).toEqual(CONSOLE_LIST.map((c) => [c.id, c.name, c.exts]));
  expect(Object.keys(CONSOLES).sort()).toEqual(CONSOLE_LIST.map((c) => c.id).sort());
});

describe('game and save files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shell-test-'));
  const put = (path: string, data: string | Uint8Array) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), data);
  };
  put('GBA/game.gba', 'rom');
  put('GBA/notes.txt', 'secret');
  put('GBA/game.sav', 'save');
  put('GBA/saves/old.gba', 'x');
  put('NDS/Sub/game.nds', 'nds');
  put('NDS/Sub/Deeper/too-deep.nds', 'x');
  put('NDS/.hidden/hidden.nds', 'x');
  put('PS1/BIOS/SCPH1001.BIN', 'bios');
  put('PS1/Bios/other.cue', 'x');
  put('elsewhere/FF/ff.cue', 'FILE "ff.bin" BINARY');
  put('elsewhere/FF/ff.bin', 'track');
  symlinkSync(join(dir, 'elsewhere/FF'), join(dir, 'PS1/FF'));
  const disc = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
  put('PSP/disc.iso', disc);

  it('lists games in each console folder and one folder below, following symbolic links', async () => {
    const list = await listRoms(dir);
    expect(list.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { system: 'ps1', name: 'FF/ff.cue', size: 20 },
      { system: 'gba', name: 'game.gba', size: 3 },
      { system: 'psp', name: 'disc.iso', size: 1000 },
      { system: 'nds', name: 'Sub/game.nds', size: 3 },
    ].sort((a, b) => a.name.localeCompare(b.name)));
    expect(await listRoms(join(dir, 'missing'))).toEqual([]);
  });

  it('reads ranges of game files only', async () => {
    const a = await readRom(dir, 'psp', 'disc.iso', 0, 600);
    const b = await readRom(dir, 'psp', 'disc.iso', 600, 600); // past the end: the 400 bytes that exist
    expect([...a, ...b]).toEqual([...disc]);
    expect((await readRom(dir, 'ps1', 'FF/ff.bin', 0, 100)).toString()).toBe('track');
    expect((await readRom(dir, 'ps1', 'BIOS/SCPH1001.BIN', 0, 100)).toString()).toBe('bios');
    await expect(readRom(dir, 'psp', 'disc.iso', 0, 64 * 2 ** 20 + 1)).rejects.toThrow();
    await expect(readRom(dir, 'psp', 'disc.iso', -1, 10)).rejects.toThrow();
    await expect(readRom(dir, 'gba', 'game.sav', 0, 10)).rejects.toThrow();
    await expect(readRom(dir, 'gba', 'notes.txt', 0, 10)).rejects.toThrow();
    await expect(readRom(dir, 'gba', 'FF/ff.bin', 0, 10)).rejects.toThrow(); // .bin is a PS1 ending only
    await expect(readRom(dir, 'snes', 'game.gba', 0, 10)).rejects.toThrow();
    await expect(readRom(dir, 'gba', '../NDS/Sub/game.nds', 0, 10)).rejects.toThrow();
  });

  it('gives sizes, -1 when missing', async () => {
    expect(await romSize(dir, 'ps1', 'FF/ff.bin')).toBe(5);
    expect(await romSize(dir, 'ps1', 'BIOS/SCPH5500.BIN')).toBe(-1);
  });

  it('keeps saves per console', async () => {
    await writeSave(dir, 'nds', 'game.sav', new Uint8Array([7]));
    expect([...readFileSync(join(dir, 'NDS/saves/game.sav'))]).toEqual([7]);
    expect(await readSave(dir, 'gba', 'game.sav')).toBeNull();
    expect([...(await readSave(dir, 'nds', 'game.sav'))!]).toEqual([7]);
  });

  it('overlapping writes to one save both finish and leave one whole file', async () => {
    const a = new Uint8Array(600_000).fill(1);
    const b = new Uint8Array(500_000).fill(2);
    await Promise.all([writeSave(dir, 'psp', 'game.state1', a), writeSave(dir, 'psp', 'game.state1', b)]);
    const got = new Uint8Array((await readSave(dir, 'psp', 'game.state1'))!);
    expect([a, b].some((x) => x.length === got.length && got.every((v) => v === x[0]))).toBe(true);
    expect(readdirSync(join(dir, 'PSP/saves'))).toEqual(['game.state1']);
  });

  it('writes saves atomically and reads them back; missing is null', async () => {
    expect(await readSave(dir, 'gba', 'game2.sav')).toBeNull();
    await writeSave(dir, 'gba', 'game2.sav', new Uint8Array([1, 2]));
    await writeSave(dir, 'gba', 'game2.sav', new Uint8Array([3]));
    expect([...readFileSync(join(dir, 'GBA/saves/game2.sav'))]).toEqual([3]);
    await expect(writeSave(dir, 'gba', '../game.gba', new Uint8Array([0]))).rejects.toThrow();
    expect(readFileSync(join(dir, 'GBA/game.gba'), 'utf8')).toBe('rom');
  });
});

describe('static server', () => {
  it('keeps paths inside the root', () => {
    expect(resolvePath('/srv/app', '/')).toBe('/srv/app');
    expect(resolvePath('/srv/app', '/assets/a.js?v=1')).toBe('/srv/app/assets/a.js');
    expect(resolvePath('/srv/app', '/../../etc/passwd')).toBe('/srv/app/etc/passwd');
    expect(resolvePath('/srv/app', '/a%2F..%2F..%2F..%2Fetc%2Fpasswd')).toBeNull();
    expect(resolvePath('/srv/app', '/%2e%2e/app2/x')).toBe('/srv/app/app2/x');
    expect(resolvePath('/srv/app', '/x%00')).toBeNull();
    expect(resolvePath('/srv/app', '/%E0%A4%A')).toBeNull();
  });

  it('serves files with optional isolation headers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'serve-test-'));
    writeFileSync(join(root, 'index.html'), '<p>hi</p>');
    const server = await serve(root, 0, isolationHeaders('credentialless'));
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/`);
    expect(await res.text()).toBe('<p>hi</p>');
    expect(res.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
    expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(res.headers.get('etag')).toBeNull();
    expect(res.headers.get('last-modified')).toBeNull();
    const conditional = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'If-None-Match': '*', 'If-Modified-Since': new Date().toUTCString() } });
    expect(conditional.status).toBe(200);
    const missing = await fetch(`http://127.0.0.1:${port}/missing.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
    await expect(serve(root, port, {})).rejects.toThrow(/EADDRINUSE/);
    server.close();
    expect(isolationHeaders(undefined)['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    expect(isolationHeaders('off')).toEqual({});
    expect(() => isolationHeaders('yes')).toThrow();
  });
});
