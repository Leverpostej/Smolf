// Minimal test runner: test(name, fn) then run(). No framework.
const tests = [];
export function test(name, fn) { tests.push({ name, fn }); }
export async function run() {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log(`  ok   ${t.name}`); }
    catch (e) { failed++; console.log(`  FAIL ${t.name}\n       ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e}`); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  if (failed > 0) process.exitCode = 1;
}
