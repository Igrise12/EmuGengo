import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bareName, readRom, readSave, writeSave } from './files.ts';
import { isolationHeaders, resolvePath, serve } from './serve.ts';

describe('bareName', () => {
  it.each(['game.gba', 'game.sav', 'Pokémon (J).gba', 'a..b.sav'])('accepts %s', (n) => expect(bareName(n)).toBe(n));
  it.each(['', '.', '..', '../x.sav', 'a/b.gba', 'a\\b.gba', '/etc/passwd', 'x\0.gba', 42, null])('rejects %j', (n) =>
    expect(() => bareName(n)).toThrow(),
  );
});

describe('ROM and save files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shell-test-'));
  writeFileSync(join(dir, 'game.gba'), 'rom');
  writeFileSync(join(dir, 'notes.txt'), 'secret');

  it('reads only .gba ROMs', async () => {
    expect((await readRom(dir, 'game.gba')).toString()).toBe('rom');
    await expect(readRom(dir, 'notes.txt')).rejects.toThrow();
    await expect(readRom(dir, '../game.gba')).rejects.toThrow();
  });

  it('writes saves atomically and reads them back; missing is null', async () => {
    const saves = join(dir, 'saves');
    expect(await readSave(saves, 'game.sav')).toBeNull();
    await writeSave(saves, 'game.sav', new Uint8Array([1, 2]));
    await writeSave(saves, 'game.sav', new Uint8Array([3]));
    expect([...readFileSync(join(saves, 'game.sav'))]).toEqual([3]);
    expect(readdirSync(saves)).toEqual(['game.sav']);
    await expect(writeSave(saves, '../game.gba', new Uint8Array([0]))).rejects.toThrow();
    expect(readFileSync(join(dir, 'game.gba'), 'utf8')).toBe('rom');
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
