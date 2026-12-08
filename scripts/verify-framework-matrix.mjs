#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const all = ['vanilla', 'react', 'vue', 'angular', 'svelte', 'web-components', 'solid', 'solid2'];
const selected = process.argv.slice(2);
const frameworks = selected.length ? selected : all;
for (const framework of frameworks) if (!all.includes(framework)) throw new Error(`Unknown framework: ${framework}`);
for (const adapter of new Set(['core', 'mcp-server', ...frameworks.filter(f => f !== 'vanilla').map(f => f === 'solid2' ? 'solid' : f)])) {
  if (!existsSync(`packages/${adapter}/dist/index.js`)) throw new Error(`Missing built @point-grab/${adapter}. Run pnpm --filter './packages/**' --workspace-concurrency=1 run build first.`);
}
const results = [];
const fingerprint = () => createHash('sha256').update(readFileSync('packages/core/dist/index.js')).digest('hex');
const initialCoreSha256 = fingerprint();
function saveSummary() {
  mkdirSync('test-results/framework-matrix', { recursive: true });
  writeFileSync('test-results/framework-matrix/summary.json', JSON.stringify(results, null, 2) + '\n');
  const totals = results.reduce((sum, result) => {
    for (const key of ['expected', 'unexpected', 'flaky', 'skipped']) sum[key] += result.tests?.[key] ?? 0;
    return sum;
  }, { expected: 0, unexpected: 0, flaky: 0, skipped: 0 });
  writeFileSync('test-results/framework-matrix/totals.json', JSON.stringify({
    requested: frameworks, completed: results.length, totals, initialCoreSha256,
    finalCoreSha256: fingerprint(), stableCoreArtifact: fingerprint() === initialCoreSha256,
    frameworks: results,
  }, null, 2) + '\n');
}
for (const framework of frameworks) {
  console.log(`\n=== Framework regression: ${framework} ===`);
  const start = Date.now();
  rmSync(`test-results/framework-matrix/${framework}.json`, { force: true });
  const result = spawnSync('pnpm', ['exec', 'playwright', 'test', '--config=playwright.framework-matrix.config.ts'], {
    stdio: 'inherit', env: { ...process.env, POINT_GRAB_FRAMEWORK: framework === 'solid2' ? 'solid' : framework, POINT_GRAB_SOLID_VERSION: framework === 'solid2' ? '2' : '1', NG_BUILD_MAX_WORKERS: '1' },
  });
  let tests;
  try { tests = JSON.parse(readFileSync(`test-results/framework-matrix/${framework}.json`, 'utf8')).stats; }
  catch { /* Server/runner failures may not produce a report; exitCode remains authoritative. */ }
  results.push({ framework, status: result.status === 0 ? 'passed' : 'failed', exitCode: result.status, error: result.error?.message, durationMs: Date.now() - start, tests, coreSha256: fingerprint() });
  saveSummary();
}
console.table(results);
process.exitCode = results.every(result => result.status === 'passed') && fingerprint() === initialCoreSha256 ? 0 : 1;
