import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));

test('site workspace graph orders branch core before Vanilla before site and hashes external generators', async () => {
  const site = await json('site/package.json');
  const vanilla = await json('examples/vanilla/package.json');
  const turbo = await json('turbo.json');
  const siteTurbo = await json('site/turbo.json');
  assert.equal(site.dependencies['@stackblitz/sdk'], '1.11.1');
  assert.equal(site.devDependencies[vanilla.name], 'workspace:*');
  assert.equal(vanilla.dependencies['@point-grab/core'], 'workspace:*');
  assert(turbo.tasks.build.dependsOn.includes('^build'));
  assert(siteTurbo.tasks.build.inputs.includes('$TURBO_ROOT$/scripts/prepare-site-demo.mjs'));
  assert(siteTurbo.tasks.build.inputs.includes('$TURBO_ROOT$/scripts/stackblitz-projects.mjs'));
  assert(siteTurbo.tasks.build.outputs.includes('public/demo/**'));
  const config = await readFile(new URL('site/astro.config.mjs', root), 'utf8');
  assert.match(config, /prepareSiteDemo\(\{ rebuildCore: !process\.env\.TURBO_HASH \}\)/);
});

// Execute the real orchestration function in a disposable dependency fixture.
// The stub binaries expose whether tsup's destructive clean would be invoked;
// the full parallel workspace build is the integration control with real tools.
for (const rebuildCore of [undefined, false]) {
  test(`demo preparation ${rebuildCore === false ? 'does not clean graph-built core' : 'rebuilds standalone core by default'}`, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'pg-demo-wiring-'));
    try {
      for (const dir of ['scripts', 'packages/core/node_modules/tsup/dist', 'examples/vanilla/node_modules/vite']) {
        await mkdir(join(temp, dir), { recursive: true });
      }
      await copyFile(new URL('scripts/prepare-site-demo.mjs', root), join(temp, 'scripts/prepare-site-demo.mjs'));
      await writeFile(join(temp, 'packages/core/package.json'), '{}');
      await writeFile(join(temp, 'examples/vanilla/package.json'), '{}');
      await writeFile(join(temp, 'packages/core/node_modules/tsup/package.json'), '{"name":"tsup"}');
      await writeFile(join(temp, 'packages/core/node_modules/tsup/dist/cli-default.js'), `require('node:fs').writeFileSync('core-rebuilt', 'yes')`);
      await writeFile(join(temp, 'examples/vanilla/node_modules/vite/package.json'), '{"name":"vite","type":"module","main":"index.js"}');
      await writeFile(join(temp, 'examples/vanilla/node_modules/vite/index.js'), `export async function build(options) { globalThis.__pgDemoOptions = options; }`);
      const { prepareSiteDemo } = await import(pathToFileURL(join(temp, 'scripts/prepare-site-demo.mjs')));
      await prepareSiteDemo(rebuildCore === false ? { rebuildCore } : undefined);
      if (rebuildCore === false) await assert.rejects(readFile(join(temp, 'packages/core/core-rebuilt')), { code: 'ENOENT' });
      else assert.equal(await readFile(join(temp, 'packages/core/core-rebuilt'), 'utf8'), 'yes');
      const opts = globalThis.__pgDemoOptions;
      assert.equal(opts.base, '/demo/');
      assert.equal(opts.build.outDir, join(temp, 'site/public/demo'));
      assert.equal(opts.build.emptyOutDir, true);
      assert.match(opts.plugins[0].transformIndexHtml('add a note and Send it to your AI.'), /Sending is disabled/);
      delete globalThis.__pgDemoOptions;
    } finally { await rm(temp, { recursive: true, force: true }); }
  });
}
