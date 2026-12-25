// The "new version is out" check reads game/version.js past the cache.
import assert from 'node:assert/strict';
import { test, run } from './harness.mjs';
import { newerVersion } from '../game/update-check.js';
import { VERSION } from '../game/version.js';

const serve = (body, ok = true) => { globalThis.fetch = async () => ({ ok, text: async () => body }); };

test('no notice when the server has the running version, or cannot be reached', async () => {
  serve(`export const VERSION = '${VERSION}';`);
  assert.equal(await newerVersion(VERSION), null);
  serve('', false);
  assert.equal(await newerVersion(VERSION), null);
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.equal(await newerVersion(VERSION), null);
});

test('a different version on the server is reported', async () => {
  serve("// note\nexport const VERSION = '9.9.9';\n");
  assert.equal(await newerVersion(VERSION), '9.9.9');
});

run();
