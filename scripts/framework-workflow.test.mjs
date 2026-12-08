import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const { FRAMEWORKS } = createRequire(import.meta.url)('./review-settings.cjs');
const workflow = readFileSync(new URL('../.github/workflows/framework-matrix.yml', import.meta.url), 'utf8');
const job = name => workflow.split(`\n  ${name}:\n`)[1]?.split(/\n  [\w-]+:\n/)[0];

test('framework CI partitions all seven hosts, preserving one worker/server per job and the time budget', () => {
  const demos = job('framework-demo');
  assert.ok(demos, 'the 2119-case serial run must be partitioned by host');
  assert.match(demos, /fail-fast: false/);
  const hosts = demos.match(/framework: \[([^\]]+)\]/)?.[1].split(',').map(x => x.trim());
  assert.deepEqual(hosts, [...FRAMEWORKS, 'solid2']);
  assert.match(demos, /timeout-minutes: 20/);
  assert.match(demos, /node scripts\/verify-framework-matrix\.mjs "\$\{\{ matrix\.framework \}\}"/);
  assert.doesNotMatch(demos, /--grep|--max-failures|continue-on-error/);
});
test('shared browser suites still run once and retain cancellation/failure reports', () => {
  const shared = job('shared-browser-regression');
  assert.ok(shared);
  for (const config of ['playwright.page-capture.config.ts', 'playwright.freeze.config.ts', 'examples/solid/playwright.config.ts']) {
    assert.equal(shared.split(`--config=${config}`).length - 1, 1, config);
  }
  for (const name of ['framework-demo', 'shared-browser-regression']) {
    const section = job(name);
    assert.match(section, /if: failure\(\) \|\| cancelled\(\)/);
    assert.match(section, /path: test-results\//);
    assert.match(section, /pnpm install --frozen-lockfile/);
    assert.match(section, /--workspace-concurrency=1 run build/);
  }
});
test('original framework check remains a gate on every partition, not a skipped green', () => {
  const gate = job('framework-browser-regression');
  assert.ok(gate);
  assert.match(gate, /needs: \[framework-demo, shared-browser-regression\]/);
  assert.match(gate, /if: always\(\)/);
  for (const name of ['framework-demo', 'shared-browser-regression']) {
    assert.ok(gate.includes(`needs.${name}.result`));
  }
  assert.match(gate, /!= success/);
  assert.match(gate, /exit 1/);
  const script = gate.split('run: |\n')[1]?.split('\n').map(line => line.replace(/^          /, '')).join('\n');
  assert.ok(script, 'execute the actual gate, not a test-only reimplementation');
  for (const framework of ['success', 'failure', 'cancelled', 'skipped']) {
    for (const shared of ['success', 'failure', 'cancelled', 'skipped']) {
      const result = spawnSync('bash', ['-e', '-c', script], {
        env: { ...process.env, FRAMEWORK_RESULT: framework, SHARED_RESULT: shared }, encoding: 'utf8',
      });
      assert.equal(result.status, framework === 'success' && shared === 'success' ? 0 : 1,
        `${framework}/${shared}: ${result.stderr}`);
    }
  }
});
