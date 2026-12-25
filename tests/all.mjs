// Runs every *.test.mjs in this folder, each in its own Node process. Run: node tests/all.mjs
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
let failed = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
  const r = spawnSync(process.execPath, [dir + f], { encoding: 'utf8' });
  const summary = (r.stdout.trim().split('\n').pop() || '').trim();
  const ok = r.status === 0;
  if (!ok) { failed++; process.stdout.write(r.stdout + r.stderr); }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f}  (${summary})`);
}
process.exitCode = failed ? 1 : 0;
