#!/usr/bin/env node
// I0 artifact foundation: inventory, exact-source builds, hashes, served-byte manifest, focused browser probe.
// Usage: node scripts/review-i0.mjs --output <new dir> [--skip-probe]
// Truthful status only: this is NOT product acceptance. Never overwrites; output dir must not exist.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync, lstatSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeOutput } from './review-e2e.mjs';

const require = createRequire(import.meta.url);
const { REVIEW_SUITES } = require('./review-settings.cjs');
export const repoRoot = resolve(fileURLToPath(new URL('../', import.meta.url)));
const sha = buf => createHash('sha256').update(buf).digest('hex');

export function parseArgs(argv) {
  const o = { skipProbe: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--output') o.output = argv[++i];
    else if (argv[i] === '--skip-probe') o.skipProbe = true;
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  if (!o.output) throw new Error('--output <new directory> is required');
  return o;
}

/** Exclusive creation: refuses an existing path (no overwrite); resolved from caller cwd. */
export function createExclusiveOutput(path) {
  const out = resolve(path);
  assertSafeOutput(out);
  if (existsSync(out)) throw new Error(`Output already exists, refusing to overwrite: ${out}`);
  mkdirSync(dirname(out), { recursive: true });
  mkdirSync(out); // throws EEXIST on a race
  return out;
}

export function walk(dir, base = dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isDirectory()) files.push(...walk(p, base));
    else if (st.isFile()) files.push(p);
  }
  return files;
}
export const hashTree = dir => Object.fromEntries(walk(dir).map(f => [relative(dir, f), { sha256: sha(readFileSync(f)), bytes: statSync(f).size }]));

const log = [];
function run(label, command, args, { cwd = repoRoot, env = {}, out } = {}) {
  const started = Date.now();
  const r = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  const rec = { label, command: [command, ...args].join(' '), cwd: relative(repoRoot, cwd) || '.', status: r.status, signal: r.signal, ms: Date.now() - started };
  if (out) {
    writeFileSync(join(out, `${label}.log`), `${r.stdout ?? ''}\n--- stderr ---\n${r.stderr ?? ''}`);
    rec.log = `${label}.log`;
  }
  log.push(rec);
  return { ...rec, stdout: r.stdout ?? '' };
}

export function resolvedDeps(pkgDir) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  const result = {};
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies })) {
    try {
      // Package exports may deliberately hide package.json. Resolve the installed
      // package directory, not its public export map; pnpm links are authoritative.
      let current = pkgDir, real;
      for (;;) {
        const candidate = join(current, 'node_modules', name);
        if (existsSync(join(candidate, 'package.json'))) { real = realpathSync(candidate); break; }
        const parent = dirname(current);
        if (parent === current) throw new Error(`Missing installed dependency: ${name}`);
        current = parent;
      }
      result[name] = { version: JSON.parse(readFileSync(join(real, 'package.json'), 'utf8')).version, realpath: real, insideStage: real.startsWith(repoRoot + '/') };
    } catch (e) { result[name] = { unresolved: String(e.code ?? e.message).slice(0, 80) }; }
  }
  return result;
}

async function serve(root) {
  const server = createServer((req, res) => {
    const p = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + '/') || !existsSync(p) || !statSync(p).isFile()) { res.statusCode = 404; return res.end(); }
    res.end(readFileSync(p));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/** Genuine HTTP GETs of every built file; hashes are of received bytes. */
export async function servedManifest(root, files) {
  const { server, base } = await serve(root);
  try {
    const entries = {};
    for (const f of files) {
      const rel = relative(root, f);
      const url = `${base}/${rel.split('/').map(encodeURIComponent).join('/')}`;
      const res = await fetch(url);
      const body = Buffer.from(await res.arrayBuffer());
      entries[rel] = { url, status: res.status, bytes: body.length, sha256: sha(body), matchesDisk: sha(body) === sha(readFileSync(f)) };
    }
    return { kind: 'static-served-artifact-check (NOT browser-consumed)', entries };
  } finally { server.close(); }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const out = createExclusiveOutput(opts.output);
  const m = { schema: 'point-grab-i0/1', repoRoot, startedAt: new Date().toISOString(), status: 'incomplete', claims: 'artifact foundation only; not product acceptance' };
  const finish = () => {
    m.log = log;
    writeFileSync(join(out, 'manifest.json'), JSON.stringify(m, null, 2));
    console.log(`I0 status=${m.status} manifest=${join(out, 'manifest.json')}`);
    process.exit(m.status === 'pass' ? 0 : 1);
  };
  const fail = why => { (m.failures ??= []).push(why); };
  const node = process.execPath;

  // Identities
  const pw = join(repoRoot, 'node_modules/@playwright/test');
  m.identities = {
    node: process.version, nodeExecutable: process.execPath, nodeSha256: sha(readFileSync(process.execPath)),
    pnpmCli: process.env.POINT_GRAB_PNPM_CLI ?? null,
    pnpmCliSha256: process.env.POINT_GRAB_PNPM_CLI ? sha(readFileSync(process.env.POINT_GRAB_PNPM_CLI)) : null,
    playwright: existsSync(pw) ? JSON.parse(readFileSync(join(pw, 'package.json'), 'utf8')).version : null,
    browserExecutable: process.env.AGENT_BROWSER_EXECUTABLE_PATH ?? null,
    browserSha256: process.env.AGENT_BROWSER_EXECUTABLE_PATH ? sha(readFileSync(process.env.AGENT_BROWSER_EXECUTABLE_PATH)) : null,
    browserVersion: process.env.AGENT_BROWSER_EXECUTABLE_PATH ? run('browser-version', process.env.AGENT_BROWSER_EXECUTABLE_PATH, ['--version']).stdout.trim() : null,
    ffmpeg: (() => { const d = process.env.PLAYWRIGHT_BROWSERS_PATH; if (!d || !existsSync(d)) return null; const f = readdirSync(d).filter(n => n.startsWith('ffmpeg')).map(n => join(d, n, 'ffmpeg-linux')).filter(existsSync); return f.map(p => ({ path: p, sha256: sha(readFileSync(p)) })); })(),
  };

  // Source / config / input hashes
  const inputs = ['package.json', 'pnpm-lock.yaml', 'scripts/review-settings.cjs', 'scripts/evidence-reporter.mjs', 'scripts/inventory-reporter.mjs', 'e2e/evidence.ts', 'playwright.config.ts', 'playwright.capture-session.config.ts',
    ...readdirSync(repoRoot).filter(n => /^playwright\..*\.ts$/.test(n))];
  m.inputs = Object.fromEntries([...new Set(inputs)].filter(f => existsSync(join(repoRoot, f))).map(f => [f, sha(readFileSync(join(repoRoot, f)))]));
  const sourceList = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repoRoot, encoding: 'utf8' });
  if (sourceList.status !== 0) throw new Error('Cannot inventory exact tracked and untracked source');
  m.sourceTree = Object.fromEntries(sourceList.stdout.split('\0').filter(Boolean).sort().map(rel => [rel, sha(readFileSync(join(repoRoot, rel)))]));
  m.sourceTreeSha256 = sha(JSON.stringify(m.sourceTree));

  // Dependency pinning
  m.dependencies = {};
  m.dependencies['.'] = resolvedDeps(repoRoot);
  for (const d of readdirSync(join(repoRoot, 'packages'))) m.dependencies[`packages/${d}`] = resolvedDeps(join(repoRoot, 'packages', d));
  for (const d of [...readdirSync(join(repoRoot, 'examples')).map(n => `examples/${n}`), 'site']) if (existsSync(join(repoRoot, d, 'package.json'))) m.dependencies[d] = resolvedDeps(join(repoRoot, d));
  const outside = Object.entries(m.dependencies).flatMap(([p, ds]) => Object.entries(ds).filter(([, v]) => v.insideStage === false || v.unresolved).map(([n, v]) => `${p}:${n}:${v.realpath ?? v.unresolved}`));
  m.dependencyEscapes = outside;
  if (outside.length) fail(`dependencies outside stage or unresolved: ${outside.length}`);

  // Independent discovery requires built MCP imports. Run only after builds.
  const pwCli = join(pw, 'cli.js');
  const discover = () => {
  m.inventory = { suites: [] };
  mkdirSync(join(out, 'inventory'));
  for (const s of [...REVIEW_SUITES, { name: 'screen-grab', config: 'playwright.screen-grab.config.ts' }]) {
    const dir = join(out, 'inventory', s.name);
    mkdirSync(dir);
    const env = { POINT_GRAB_INVENTORY_SUITE: s.name, POINT_GRAB_EVIDENCE_DIR: dir, ...(s.framework ? { POINT_GRAB_FRAMEWORK: s.framework } : {}) };
    const r = run(`list-${s.name}`, node, [pwCli, 'test', '--list', '--forbid-only', `--config=${s.config}`, `--reporter=${join(repoRoot, 'scripts/inventory-reporter.mjs')}`], { env, out: dir });
    const reportPath = join(dir, s.name, 'inventory.json');
    const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : null;
    m.inventory.suites.push({ suite: s.name, config: s.config, report: relative(out, reportPath), listStatus: r.status, tests: report?.tests?.length ?? null, completed: report?.completed ?? false, status: report?.status, errors: report?.errors });
    if (r.status !== 0 || !report?.completed || report.status !== 'passed' || !report.forbidOnly || report.errors?.length || !report.tests?.length) fail(`inventory failed: ${s.name}`);
  }
  m.inventory.additionalNotExecuted = ['scripts/verify-framework-production.mjs (production smoke entrypoint; not Playwright-discovered)'];
  };

  // Builds: core first, then adapters + MCP, vanilla + site
  const tsup = join(repoRoot, 'packages/core/node_modules/tsup/dist/cli-default.js');
  const builds = {};
  const buildOne = (name, dir) => {
    const t = existsSync(join(dir, 'node_modules/tsup/dist/cli-default.js')) ? join(dir, 'node_modules/tsup/dist/cli-default.js') : tsup;
    const r = run(`build-${name}`, node, [t], { cwd: dir, out });
    builds[name] = { status: r.status, dist: relative(repoRoot, join(dir, 'dist')) };
    if (r.status !== 0) fail(`build failed: ${name}`);
    return r.status === 0;
  };
  if (buildOne('core', join(repoRoot, 'packages/core'))) {
    for (const p of ['react', 'vue', 'angular', 'svelte', 'solid', 'web-components', 'mcp-server']) buildOne(p, join(repoRoot, 'packages', p));
  }
  const prep = run('build-vanilla', node, ['-e', "import('./scripts/prepare-site-demo.mjs').then(m=>m.prepareSiteDemo())"], { out });
  builds.vanilla = { status: prep.status, dist: 'site/public/demo' };
  if (prep.status !== 0) fail('build failed: vanilla/prepare-site-demo');
  const astroBin = join(repoRoot, 'site/node_modules/astro/bin/astro.mjs');
  const site = run('build-site', node, [astroBin, 'build'], { cwd: join(repoRoot, 'site'), out });
  builds.site = { status: site.status, dist: 'site/dist' };
  if (site.status !== 0) fail('build failed: site');
  for (const [name, b] of Object.entries(builds)) {
    const dir = join(repoRoot, b.dist);
    b.outputs = existsSync(dir) ? hashTree(dir) : {};
    if (!Object.keys(b.outputs).length) fail(`no built outputs: ${name}`);
  }
  m.builds = builds;
  discover();

  // Served bytes for every built package/site; static identity, not browser E2E.
  m.served = {};
  for (const [name, b] of Object.entries(builds)) {
    const dist = join(repoRoot, b.dist);
    if (existsSync(dist)) m.served[name] = await servedManifest(dist, walk(dist));
  }
  const bad = Object.values(m.served).flatMap(s => Object.entries(s.entries).filter(([, e]) => e.status !== 200 || !e.matchesDisk));
  if (bad.length) fail(`served bytes mismatch: ${bad.length}`);

  // Focused browser probe: existing capture-session suite with recording enabled.
  if (!opts.skipProbe) {
    const ev = join(out, 'probe-evidence');
    mkdirSync(ev);
    const r = run('probe-capture-session', node, [pwCli, 'test', '--config=playwright.capture-session.config.ts'], { env: { POINT_GRAB_EVIDENCE_DIR: ev }, out });
    const arts = walk(ev).map(f => ({ path: relative(ev, f), bytes: statSync(f).size, sha256: sha(readFileSync(f)) }));
    m.probe = { suite: 'capture-session', status: r.status, artifacts: arts, hasTrace: arts.some(a => a.path.endsWith('.zip')), hasVideo: arts.some(a => /\.(webm|mp4)$/.test(a.path)),
      note: 'Recording fixture retains actual browser response bodies and browser-script-responses JSON attachments. Coordinator verifier compares body SHA256 with builds.core and correlates trace network entries. Current Playwright traces omit script bodies; do not infer them from trace existence.' };
    if (r.status !== 0 || !m.probe.hasTrace || !m.probe.hasVideo) fail('probe failed or missing recorder artifacts');
    const suitePath = join(ev, 'capture-session', 'suite.json');
    const suite = JSON.parse(readFileSync(suitePath, 'utf8'));
    m.probe.browserConsumed = [];
    for (const test of suite.tests) {
      const attempt = test.attempts[0];
      const attachments = Object.fromEntries((attempt?.attachments ?? []).map(a => [a.name, a]));
      const receipt = attachments['browser-script-responses'];
      if (!receipt) { fail(`missing browser-script receipt: ${test.id}`); continue; }
      const responses = JSON.parse(readFileSync(join(ev, 'capture-session', receipt.path), 'utf8'));
      const core = responses.filter(r => r.url.endsWith('/workspace-core.js'));
      if (core.length !== 1) { fail(`missing/ambiguous browser core response: ${test.id}`); continue; }
      const response = core[0], body = attachments[response.attachment];
      const digest = body ? sha(readFileSync(join(ev, 'capture-session', body.path))) : null;
      const matchesBuiltGlobal = !response.error && response.status === 200 && digest === response.sha256 && digest === builds.core.outputs['index.global.js'].sha256;
      m.probe.browserConsumed.push({ testId: test.id, ...response, retainedBodySha256: digest, matchesBuiltGlobal });
      if (!matchesBuiltGlobal) fail(`browser-consumed core differs from build: ${test.id}`);
    }
  } else { m.probe = { skipped: true }; fail('mandatory browser recorder probe skipped'); }

  m.finishedAt = new Date().toISOString();
  m.status = m.failures?.length ? 'fail' : 'pass';
  finish();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exit(2); });
}
