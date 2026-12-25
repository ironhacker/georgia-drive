import { expect, it } from 'vitest';
import { newer, VERSION } from '../src/update';

it('offers only a newer version', () => {
  expect(VERSION).toBeGreaterThan(0);
  expect(newer({ version: 8 }, 7)).toBe(8);
  for (const d of [{ version: 7 }, { version: 6 }, { version: '9' }, { version: 7.5 }, {}, null, 'x']) expect(newer(d, 7)).toBe(0);
});
