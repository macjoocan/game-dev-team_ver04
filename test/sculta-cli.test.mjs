import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('Sculta CLI usage works offline without local tools or output directories', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'sculta-usage-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const name of ['props', 'report', 'verify', 'mcp-check']) {
    const script = fileURLToPath(new URL('../skills/asset-3d-pipeline/scripts/sculta-' + name + '.mjs', import.meta.url));
    for (const args of [[], ['--help'], ['--unknown']]) {
      const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 15000 });
      const bad = args[0] === '--unknown';
      assert.equal(result.status, bad ? 3 : 0, name + ' ' + result.stderr);
      if (!bad) assert.match(result.stdout, /Usage: node/);
      assert.doesNotMatch(result.stdout + result.stderr, /node:internal|    at /);
      assert.deepEqual(readdirSync(cwd), []);
    }
  }
});
