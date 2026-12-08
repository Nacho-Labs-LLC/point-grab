import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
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

test('framework and both Solid consumer configs anchor server cwd when loaded from a sibling', () => {
  const sibling = mkdtempSync(join(tmpdir(), 'i0-config-'));
  for (const [config, framework, version, expected, testDir] of [
    ['playwright.framework-matrix.config.ts', 'vanilla', '1', 'examples/vanilla', 'e2e/framework'],
    ['playwright.framework-matrix.config.ts', 'solid', '2', 'examples/solid2', 'e2e/framework'],
    ['examples/solid/playwright.config.ts', 'solid', '1', 'examples/solid', 'examples/solid/tests'],
    ['examples/solid/playwright.config.ts', 'solid', '2', 'examples/solid2', 'examples/solid/tests'],
  ]) {
    const env = { ...process.env, POINT_GRAB_FRAMEWORK: framework, POINT_GRAB_SOLID_VERSION: version };
    delete env.POINT_GRAB_EVIDENCE_DIR;
    // FullConfig.webServer is deliberately null for array configurations. Capture
    // the actual imported user config, not the reporter's deprecated scalar field.
    const serversFile = join(sibling, 'servers.json');
    const wrapper = join(sibling, 'wrapper.config.mts');
    writeFileSync(wrapper, `import imported from ${JSON.stringify(join(root, config))};\nimport { writeFileSync } from 'node:fs';\nconst config = imported.default ?? imported;\nwriteFileSync(${JSON.stringify(serversFile)}, JSON.stringify(config.webServer));\nexport default { ...config, testDir: ${JSON.stringify(join(root, testDir))} };\n`);
    const r = spawnSync(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--list', '--forbid-only', `--config=${wrapper}`, '--reporter=json'], { cwd: sibling, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.stdout);
    assert.deepEqual(report.errors, []);
    const servers = JSON.parse(readFileSync(serversFile, 'utf8'));
    const entries = Array.isArray(servers) ? servers : [servers];
    assert.equal(entries.length, 1);
    assert.equal(resolve(entries[0].cwd), join(root, expected));
    assert.equal(entries[0].reuseExistingServer, false);
    if (version === '2') assert.ok(report.config.projects.every(p => p.outputDir.includes('solid2') || p.name === 'solid2'));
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
