import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));

// A build-only deployment policy, not a second maintained demo. The canonical
// example deliberately supports a local MCP server; a public marketing embed
// must never POST a visitor's ordinary clipboard grabs to their localhost.
export function marketingDemoSource(source) {
  const init = "init({ activationMode: 'hold', devOnly: false })";
  const start = source.indexOf('// Is Send\'s destination');
  const end = source.indexOf('const tracks = [', start);
  if (!source.includes(init) || start < 0 || end < start) {
    throw new Error('Canonical Vanilla initialization changed. Review the marketing demo transport policy before building.');
  }
  return source.slice(0, start).replace(init, "init({ activationMode: 'hold', devOnly: false, mcpWebhook: false })")
    + `// Public site: no local-server probes or automatic network delivery.\nconst mcpStatus = document.querySelector('[data-testid="mcp-status"]');\nmcpStatus.dataset.state = 'offline';\nmcpStatus.textContent = 'Browser-only demo · no AI backend connected';\n\n`
    + source.slice(end);
}

function run(command, args, cwd) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? done() : reject(new Error(`${command} exited with ${code}`)));
  });
}

export async function prepareSiteDemo({ rebuildCore = true } = {}) {
  const coreRoot = resolve(repositoryRoot, 'packages/core');
  const exampleRoot = resolve(repositoryRoot, 'examples/vanilla');
  const coreRequire = createRequire(resolve(coreRoot, 'package.json'));
  const exampleRequire = createRequire(resolve(exampleRoot, 'package.json'));
  // Standalone Astro rebuilds stale dist. Turbo callers have already built core
  // through the declared workspace graph and must not clean it under consumers.
  if (rebuildCore) {
    const tsupRoot = dirname(coreRequire.resolve('tsup/package.json'));
    await run(process.execPath, [resolve(tsupRoot, 'dist/cli-default.js')], coreRoot);
  }
  const { build } = await import(pathToFileURL(exampleRequire.resolve('vite')).href);
  await build({
    root: exampleRoot,
    base: '/demo/',
    plugins: [{
      name: 'point-grab-marketing-demo-safety',
      enforce: 'pre',
      transformIndexHtml(html) {
        const instruction = 'add a note and Send it to your AI.';
        if (!html.includes(instruction)) {
          throw new Error('Review the marketing demo screenshot instructions before building.');
        }
        return html.replace(instruction, 'and preview the capture. Sending is disabled in this browser-only demo.');
      },
      transform(source, id) {
        if (id.split('?')[0] === resolve(exampleRoot, 'main.js')) {
          return { code: marketingDemoSource(source), map: null };
        }
      },
    }],
    build: {
      outDir: resolve(repositoryRoot, 'site/public/demo'),
      emptyOutDir: true,
    },
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareSiteDemo();
}
