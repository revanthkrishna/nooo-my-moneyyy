'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('the store package lists every file the extension refers to, and they all exist', async () => {
  const pkg = await import('../scripts/package.mjs');
  assert.deepEqual(pkg.problems(), []);
  const files = pkg.packageFiles();
  assert.ok(files.includes('manifest.json'));
  assert.ok(!files.some((f) => /^(design|test|scripts|store|misc|node_modules)\//.test(f)), 'nothing but the extension');
});
