#!/usr/bin/env node
/** Sequential smoke of the real built demo artifacts (no CDN or published-package substitution). */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';

const frameworks = ['vanilla', 'react', 'vue', 'angular', 'svelte', 'web-components', 'solid'];
const targets = {
  vanilla: '#track-title', react: '.post-name', vue: '.product-name', angular: '.task-title',
  svelte: '.note-title-preview', 'web-components': 'forge-service-card .service-name', solid: '.product-card h3',
};
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const output = 'test-results/framework-production';
await mkdir(output, { recursive: true });
const results = [];
for (const framework of frameworks) {
  const root = path.resolve('examples', framework, framework === 'angular' ? 'dist/angular/browser' : 'dist');
  const server = createServer(async (request, response) => {
    try {
      const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const file = path.resolve(root, `.${name === '/' ? '/index.html' : name}`);
      if (!file.startsWith(`${root}${path.sep}`)) { response.writeHead(403).end(); return; }
      response.setHeader('Content-Type', mime[path.extname(file)] ?? 'application/octet-stream');
      response.end(await readFile(file));
    } catch { response.writeHead(404).end(); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const browser = await chromium.launch({
    ...(process.env.AGENT_BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.AGENT_BROWSER_EXECUTABLE_PATH } : {}),
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1100, height: 850 } });
    const errors = [], scripts = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.resourceType() === 'script') scripts.push(request.url()); });
    // Production demos intentionally report the local MCP server as offline in this browser-only smoke.
    await page.route('http://localhost:3456/**', route => route.abort('connectionrefused'));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.goto(origin);
    const guide = page.getByTestId('playground-guide');
    await expect(guide).toContainText('Accept');
    await expect(guide).toContainText('Skip');
    await expect(guide).toContainText('End Capture');
    const target = page.locator(targets[framework]).first();
    await expect(target).toBeVisible();
    await target.scrollIntoViewIfNeeded();
    await page.locator('[data-point-grab-btn="selection"]').click();
    await target.click();
    const editor = page.getByRole('dialog', { name: 'Add comment', exact: true });
    await expect(editor).toBeVisible();
    await editor.getByRole('textbox').fill(`${framework}: production artifact review`);
    await editor.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(`${framework}: production artifact review`);
    await expect(editor).not.toBeVisible();
    await expect(page.locator('#__point-grab-toast__')).not.toHaveClass(/point-grab-toast-visible/);
    await page.screenshot({ path: `${output}/${framework}-accepted.png` });
    await page.locator('[data-point-grab-btn="copyPrompt"]').click();
    await expect(page.locator('[data-point-grab-btn="selection"]')).not.toHaveClass(/point-grab-btn-active/);
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    expect(prompt).toMatch(/^#1 /m);
    expect(prompt).toMatch(/<[a-z]/);
    expect(errors).toEqual([]);
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.every(url => url.startsWith(origin))).toBe(true);
    results.push({ framework, status: 'passed', root, scripts, prompt, errors });
  } catch (error) {
    results.push({ framework, status: 'failed', root, error: String(error) });
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    await writeFile(`${output}/summary.json`, `${JSON.stringify(results, null, 2)}\n`);
  }
}
console.table(results.map(({ framework, status, error }) => ({ framework, status, error })));
process.exitCode = results.every(result => result.status === 'passed') ? 0 : 1;
