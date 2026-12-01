import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createExclusiveOutput, parseArgs, resolvedDeps, servedManifest } from './review-i0.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const require = createRequire(import.meta.url);

test('output is exclusive and never overwritten', () => {
  const d = join(mkdtempSync(join(tmpdir(), 'i0-')), 'o');
  createExclusiveOutput(d);
  assert.throws(() => createExclusiveOutput(d), /refusing to overwrite/);
  assert.throws(() => parseArgs([]), /--output/);
});

test('evidence reporter resolves from a sibling cwd (no ancestry lookup)', () => {
  const sibling = mkdtempSync(join(tmpdir(), 'i0-sibling-'));
  const script = `import('${join(root, 'e2e/evidence.ts')}').catch(()=>{});` ;
  // Use the CJS shared module root directly: independent of cwd.
  const { moduleRoot } = require('./review-settings.cjs');
  assert.equal(moduleRoot, root);
  assert.ok(existsSync(join(moduleRoot, 'scripts/evidence-reporter.mjs')));
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '-e',
    `process.env.POINT_GRAB_EVIDENCE_DIR='${sibling}/e';const m=await import('${join(root, 'e2e/evidence.ts')}');console.log(JSON.stringify(m.evidenceReporters('x')))`, '--input-type=module'],
    { cwd: sibling, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /evidence-reporter\.mjs/);
  void script; void mkdirSync; void writeFileSync;
});

test('pnpm shim fails closed on a missing POINT_GRAB_PNPM_CLI', () => {
  const r = spawnSync(join(root, 'scripts/bin/pnpm'), ['--version'], { env: { ...process.env, POINT_GRAB_PNPM_CLI: '/nonexistent/pnpm.cjs' }, encoding: 'utf8' });
  assert.equal(r.status, 127);
});

test('root CJS and Solid ESM configs anchor server cwd when listed from a sibling', () => {
  const sibling = mkdtempSync(join(tmpdir(), 'i0-config-'));
  for (const [config, expected] of [
    ['playwright.framework-matrix.config.ts', 'examples/vanilla'],
    ['examples/solid/playwright.config.ts', 'examples/solid'],
  ]) {
    const env = { ...process.env, POINT_GRAB_FRAMEWORK: 'vanilla' };
    delete env.POINT_GRAB_EVIDENCE_DIR;
    const r = spawnSync(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--list', '--forbid-only', `--config=${join(root, config)}`, '--reporter=json'], { cwd: sibling, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.stdout);
    assert.deepEqual(report.errors, []);
    assert.equal(resolve(report.config.webServer.cwd), join(root, expected));
  }
});

test('installed dependency identity works when package exports hide package.json', () => {
  const deps = resolvedDeps(join(root, 'packages/react'));
  assert.equal(deps['@point-grab/core'].realpath, join(root, 'packages/core'));
  assert.equal(deps['@point-grab/core'].insideStage, true);
  assert.equal(deps['@point-grab/core'].version, '0.2.0');
  assert.equal(deps['@point-grab/core'].unresolved, undefined);
});

test('served manifest hashes genuine HTTP bytes including encoded path names', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'i0-http-'));
  const file = join(dir, 'unit fixture #1.js');
  writeFileSync(file, 'UNIT FIXTURE, NOT PRODUCT EVIDENCE');
  const report = await servedManifest(dir, [file]);
  assert.equal(report.entries['unit fixture #1.js'].status, 200);
  assert.equal(report.entries['unit fixture #1.js'].matchesDisk, true);
  assert.match(report.entries['unit fixture #1.js'].url, /unit%20fixture%20%231\.js$/);
});

test('I0 evidence cannot overlap disposable runner cleanup roots', () => {
  assert.throws(() => createExclusiveOutput(join(root, 'test-results/capture-session/new-evidence')), /overlaps runner output/);
});

test('pnpm opt-in forwards args to an existing CLI and rejects relative paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i0-pnpm-'));
  const cli = join(dir, 'fixture.cjs');
  writeFileSync(cli, 'console.log(JSON.stringify(process.argv.slice(2)))');
  let r = spawnSync(join(root, 'scripts/bin/pnpm'), ['exec', 'test argument'], { env: { ...process.env, POINT_GRAB_PNPM_CLI: cli }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), ['exec', 'test argument']);
  r = spawnSync(join(root, 'scripts/bin/pnpm'), ['--version'], { env: { ...process.env, POINT_GRAB_PNPM_CLI: 'relative.cjs' }, encoding: 'utf8' });
  assert.equal(r.status, 127);
});
