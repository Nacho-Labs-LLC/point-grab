import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

export const FRAMEWORKS = Object.freeze(['vanilla', 'react', 'vue', 'svelte', 'solid', 'angular', 'web-components']);
const moduleDirectory = new URL('../', import.meta.url);
const exec = promisify(execFile);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Generate an SDK Project at build time; canonical examples remain the only app sources. */
export async function createStackBlitzProject(framework) {
  if (typeof framework !== 'string' || !FRAMEWORKS.includes(framework)) {
    throw new TypeError('Unsupported framework; expected one of: ' + FRAMEWORKS.join(', '));
  }
  // Astro relocates server modules into dist/.prerender; resolve from that
  // module's repository rather than assuming the original scripts/ depth.
  const { stdout: repository } = await exec('git', ['rev-parse', '--show-toplevel'], { cwd: fileURLToPath(moduleDirectory) });
  const root = pathToFileURL(`${repository.replace(/\r?\n$/, '')}/`);
  const prefix = `examples/${framework}/`;
  const { stdout } = await exec('git', ['ls-files', '-z', '--', prefix], { cwd: fileURLToPath(root) });
  const files = {};
  for (const tracked of stdout.split('\0').filter(Boolean)) {
    const path = tracked.slice(prefix.length);
    // Only tracked application delivery and native build configuration belong in the SDK payload.
    if (/(?:^|\/)(?:tests?|e2e|dist|node_modules)(?:\/|$)|\.(?:test|spec)\.|playwright/i.test(path)) continue;
    if (!/^(?:src\/|public\/)|^(?:package\.json|index\.html|main\.js|player-model\.js|style\.css|[jt]sconfig(?:\.app)?\.json|vite\.config\.[jt]s|angular\.json)$/.test(path)) continue;
    if (framework === 'angular' && path === 'public/favicon.ico') {
      // SDK files are UTF-8 strings, not binary/base64 assets. Replace this known icon deliberately.
      files['public/favicon.svg'] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#6366f1"/><circle cx="16" cy="16" r="7" fill="white"/></svg>\n';
      continue;
    }
    const bytes = await readFile(new URL(tracked, root));
    try {
      files[path] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(files[path])) throw new Error('Binary control character');
    } catch (cause) {
      throw new Error(`Unsupported binary delivery file: ${tracked}`, { cause });
    }
  }
  const manifest = JSON.parse(files['package.json']);
  for (const dependencies of [manifest.dependencies, manifest.devDependencies]) {
    for (const name of Object.keys(dependencies ?? {})) {
      if (name.startsWith('@point-grab/')) dependencies[name] = '0.2.0';
    }
  }
  delete manifest.packageManager;
  manifest.scripts = Object.fromEntries(Object.entries(manifest.scripts).filter(([name]) => ['dev', 'start', 'build', 'typecheck'].includes(name)));
  files['package.json'] = json(manifest);
  if (framework === 'solid') {
    const parent = JSON.parse(await readFile(new URL('tsconfig.json', root), 'utf8'));
    const config = JSON.parse(files['tsconfig.json']);
    delete config.extends;
    files['tsconfig.json'] = json({ ...parent, ...config, compilerOptions: { ...parent.compilerOptions, ...config.compilerOptions } });
  }
  if (framework === 'angular') {
    const config = JSON.parse(files['angular.json']);
    config.cli.packageManager = 'npm';
    files['angular.json'] = json(config);
    files['src/index.html'] = files['src/index.html'].replace('type="image/x-icon" href="favicon.ico"', 'type="image/svg+xml" href="favicon.svg"');
  }
  files['.stackblitzrc'] = json({ installDependencies: true, startCommand: 'npm run dev -- --host 0.0.0.0' });
  const label = framework === 'react' ? 'React' : framework;
  return { title: `Point Grab · ${label}`, description: `Canonical Point Grab ${label} playground.`, template: 'node', files };
}
