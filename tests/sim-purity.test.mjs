// Scans shared/sim/ for APIs banned by SPEC 1.2.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test, run } from './harness.mjs';

const dir = new URL('../shared/sim/', import.meta.url);
const BANNED = [
  [/Math\.random/, 'Math.random'], [/\bDate\b/, 'Date'], [/performance\s*\./, 'performance'],
  [/Math\.(sin|cos|tan|atan2?|asin|acos|pow|exp|log\w*|hypot|cbrt|sinh|cosh|tanh|fround)\b/, 'banned Math function'],
  [/\*\*/, '** operator'], [/for\s*\([^)]*\bin\b/, 'for...in'], [/\basync\b|\bawait\b|Promise/, 'async code'],
  [/\b(document|window|navigator|localStorage|requestAnimationFrame|setTimeout|setInterval)\b/, 'DOM / timers'],
  [/new\s+(Set|Map)\b/, 'Set/Map (iteration order)'], [/console\./, 'console (sim has no side effects)'],
];

for (const file of readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
  test(`shared/sim/${file} uses only allowed APIs`, () => {
    const src = readFileSync(new URL(file, dir), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [re, what] of BANNED) assert.ok(!re.test(src), `${file} uses ${what}`);
  });
}

run();
