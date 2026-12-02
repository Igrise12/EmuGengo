import { expect, it } from 'vitest';
import { version } from '../../package.json';
import { DEVLOG } from './devlog.ts';

it('starts with the current version and lists each version once', () => {
  expect(DEVLOG[0].version).toBe(version);
  expect(new Set(DEVLOG.map((e) => e.version)).size).toBe(DEVLOG.length);
});
