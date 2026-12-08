import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);

test('Astro consumes graph-built core without cleaning dist beneath sibling consumers', async () => {
  const config = await readFile(new URL('site/astro.config.mjs', root), 'utf8');
  assert.match(config, /prepareSiteDemo\(\{ rebuildCore: !process\.env\.TURBO_HASH \}\)/);
  const site = JSON.parse(await readFile(new URL('site/package.json', root), 'utf8'));
  assert.equal(site.devDependencies['point-grab-example-vanilla'], 'workspace:*');
});

// Same execution fixture as the independently reviewed PR101 build correction.
// Stub tools expose invocation; real parallel builds remain the integration gate.
for (const rebuildCore of [undefined, false]) {
  test(`demo preparation ${rebuildCore === false ? 'preserves graph-built core' : 'rebuilds standalone core by default'}`, async () => {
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
