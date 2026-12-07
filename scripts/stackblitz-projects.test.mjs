import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const expectedFrameworks = ['vanilla', 'react', 'vue', 'svelte', 'solid', 'angular', 'web-components'];
import { execFileSync } from 'node:child_process';
const generatorUrl = new URL('./stackblitz-projects.mjs', import.meta.url);
const root = new URL('../', import.meta.url);
const canonical = (framework, path) => readFile(new URL(`examples/${framework}/${path}`, root), 'utf8');

test('rejects unknown frameworks and traversal before reading examples', async () => {
  const { createStackBlitzProject } = await import(generatorUrl);
  for (const value of ['../react', '../..', 'React', '', 'toString', '__proto__', null, undefined, {}, ['react']]) {
    await assert.rejects(createStackBlitzProject(value), /Unsupported framework/);
  }
});

test('reads relative to the module, not the calling working directory', () => {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `import { createStackBlitzProject } from ${JSON.stringify(generatorUrl.href)}; console.log((await createStackBlitzProject('react')).template);`], { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(output.trim(), 'node');
});

test('delivery is tracked-only and unknown binary fails closed without mutating canonical files', async (t) => {
  // An isolated repository tests Git membership without changing this checkout's index or examples.
  const fixture = await mkdtemp(join(tmpdir(), 'stackblitz-generator-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'scripts'), { recursive: true });
  await mkdir(join(fixture, 'examples/vanilla/public'), { recursive: true });
  await writeFile(join(fixture, 'scripts/stackblitz-projects.mjs'), await readFile(generatorUrl));
  await writeFile(join(fixture, 'examples/vanilla/package.json'), await canonical('vanilla', 'package.json'));
  await writeFile(join(fixture, 'examples/vanilla/main.js'), '\uFEFFconsole.log("UTF-8 source preserved");\n');
  await writeFile(join(fixture, 'examples/vanilla/public/icon.dat'), 'text asset');
  execFileSync('git', ['init', '--quiet'], { cwd: fixture });
  execFileSync('git', ['add', '.'], { cwd: fixture });
  await writeFile(join(fixture, 'examples/vanilla/public/untracked.svg'), '<svg/>');
  const { createStackBlitzProject } = await import(pathToFileURL(join(fixture, 'scripts/stackblitz-projects.mjs')));
  const { files } = await createStackBlitzProject('vanilla');
  assert.equal(files['public/untracked.svg'], undefined);
  assert.equal(files['main.js'], '\uFEFFconsole.log("UTF-8 source preserved");\n');
  for (const binary of [Buffer.from([0, 1, 2]), Buffer.from([0xff, 0xfe, 0xfd])]) {
    await writeFile(join(fixture, 'examples/vanilla/public/icon.dat'), binary);
    await assert.rejects(createStackBlitzProject('vanilla'), /Unsupported binary delivery file: examples\/vanilla\/public\/icon.dat/);
  }
});

test('exports seven frameworks and generates a standalone React SDK node project', async () => {
  const { FRAMEWORKS, createStackBlitzProject } = await import(generatorUrl);
  assert.deepEqual(FRAMEWORKS, expectedFrameworks);
  const project = await createStackBlitzProject('react');
  assert.equal(project.template, 'node');
  assert.ok(project.title.includes('React'));
  assert.ok(project.description);
  const manifest = JSON.parse(project.files['package.json']);
  const original = JSON.parse(await canonical('react', 'package.json'));
  assert.deepEqual(manifest.dependencies, { ...original.dependencies, '@point-grab/core': '0.2.0', '@point-grab/react': '0.2.0' });
  assert.deepEqual(manifest.devDependencies, original.devDependencies);
  assert.equal(project.files['src/main.jsx'], await canonical('react', 'src/main.jsx'));
  assert.equal(JSON.parse(project.files['.stackblitzrc']).startCommand, 'npm run dev -- --host 0.0.0.0');
});

test('resolves the repository root when Astro relocates the generator into a build chunk', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'stackblitz-bundled-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await mkdir(join(fixture, 'site/dist/chunks'), { recursive: true });
  await mkdir(join(fixture, 'examples/vanilla'), { recursive: true });
  await writeFile(join(fixture, 'site/dist/chunks/project.mjs'), await readFile(generatorUrl));
  await writeFile(join(fixture, 'examples/vanilla/package.json'), await canonical('vanilla', 'package.json'));
  await writeFile(join(fixture, 'examples/vanilla/main.js'), 'console.log("canonical source");');
  execFileSync('git', ['init', '--quiet'], { cwd: fixture });
  execFileSync('git', ['add', '.'], { cwd: fixture });
  const { createStackBlitzProject } = await import(pathToFileURL(join(fixture, 'site/dist/chunks/project.mjs')));
  const project = await createStackBlitzProject('vanilla');
  assert.equal(project.files['main.js'], 'console.log("canonical source");');
});

for (const framework of expectedFrameworks) {
  test(`${framework}: complete standalone dependency closure, safe scripts and faithful delivery files`, async () => {
    const { createStackBlitzProject } = await import(generatorUrl);
    const { files, template } = await createStackBlitzProject(framework);
    assert.equal(template, 'node');
    const manifest = JSON.parse(files['package.json']);
    const original = JSON.parse(await canonical(framework, 'package.json'));
    for (const section of ['dependencies', 'devDependencies']) {
      const expected = Object.fromEntries(Object.entries(original[section] ?? {}).map(([name, version]) => [name, name.startsWith('@point-grab/') ? '0.2.0' : version]));
      assert.deepEqual(manifest[section], expected);
    }
    assert.ok(!files['package.json'].includes('workspace:'));
    assert.equal(manifest.packageManager, undefined);
    const expectedScripts = Object.fromEntries(Object.entries(original.scripts).filter(([name]) => ['dev', 'start', 'build', 'typecheck'].includes(name)));
    assert.deepEqual(manifest.scripts, expectedScripts);
    for (const command of Object.values(manifest.scripts)) {
      const executable = command.split(' ')[0];
      const dependency = { vite: 'vite', ng: '@angular/cli', tsc: 'typescript' }[executable];
      assert.ok(dependency && (manifest.dependencies?.[dependency] || manifest.devDependencies?.[dependency]), command);
    }
    assert.deepEqual(JSON.parse(files['.stackblitzrc']), { installDependencies: true, startCommand: 'npm run dev -- --host 0.0.0.0' });
    const tracked = execFileSync('git', ['ls-files', '-z', '--', `examples/${framework}/`], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).map(path => path.slice(`examples/${framework}/`.length));
    const overlays = new Set(['package.json', ...(framework === 'solid' ? ['tsconfig.json'] : []), ...(framework === 'angular' ? ['angular.json', 'src/index.html', 'public/favicon.ico'] : [])]);
    for (const path of tracked) {
      if (/^(?:src\/|public\/)|^(?:index\.html|main\.js|player-model\.js|style\.css|[jt]sconfig(?:\.app)?\.json|vite\.config\.[jt]s|angular\.json)$/.test(path) && !/\.(test|spec)\./.test(path) && !overlays.has(path)) {
        assert.equal(files[path], await canonical(framework, path), path);
      }
    }
    for (const [path, content] of Object.entries(files)) {
      assert.ok(typeof content === 'string' && !content.includes('\0') && !content.includes('\uFFFD'), path);
      assert.ok(!/(?:^|\/)(?:tests?|e2e|dist|node_modules)(?:\/|$)|playwright|\.(?:test|spec)\.|readme|^\.(?!stackblitzrc$)/i.test(path), path);
      assert.ok(tracked.includes(path) || path === '.stackblitzrc' || (framework === 'angular' && path === 'public/favicon.svg'), path);
    }
    if (framework === 'solid') {
      const parent = JSON.parse(await readFile(new URL('tsconfig.json', root), 'utf8'));
      const originalConfig = JSON.parse(await canonical('solid', 'tsconfig.json'));
      const config = JSON.parse(files['tsconfig.json']);
      assert.equal(config.extends, undefined);
      assert.deepEqual(config.compilerOptions, { ...parent.compilerOptions, ...originalConfig.compilerOptions });
      assert.deepEqual(config.exclude, parent.exclude);
      assert.deepEqual(config.include, originalConfig.include);
      assert.match(files['vite.config.ts'], /plugins: \[pointGrabSolid\(\), solid\(\)\]/);
    }
    if (framework === 'angular') {
      assert.equal(files['public/favicon.ico'], undefined);
      assert.match(files['public/favicon.svg'], /^<svg/);
      assert.equal(files['src/index.html'], (await canonical('angular', 'src/index.html')).replace('type="image/x-icon" href="favicon.ico"', 'type="image/svg+xml" href="favicon.svg"'));
      const config = JSON.parse(files['angular.json']);
      const originalConfig = JSON.parse(await canonical('angular', 'angular.json'));
      assert.deepEqual(config, { ...originalConfig, cli: { ...originalConfig.cli, packageManager: 'npm' } });
    }
  });
}

