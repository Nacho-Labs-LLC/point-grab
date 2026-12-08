import { test, expect, reviewFill } from './review-test';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { expandContextReferences } from './framework/compact-context.mts';
import { checkpoint } from './checkpoint';
let server: Server, url: string;
test.beforeAll(async () => {
  const bundle = await readFile('packages/core/dist/index.global.js');
  server = createServer((request, response) => {
    if (request.url === '/workspace-core.js') { response.setHeader('Content-Type', 'text/javascript; charset=utf-8'); response.end(bundle); return; }
    response.setHeader('Content-Type', 'text/html');
    response.end(`<!doctype html><title>Local capture session</title><style>body{font:16px sans-serif;padding:60px;background:#eef2ff}button.target{margin:30px;padding:24px} @keyframes move{to{transform:translateX(80px)}}#motion{animation:move 3s linear infinite alternate;width:40px;height:30px;background:coral}</style><h1>Local capture review</h1><div id="motion">Live</div><button class="target" id="one">First target</button><button class="target" id="two">Second target</button><button class="target" id="three">Third target</button><script src="/workspace-core.js"></script><script>window.events=[];addEventListener('point-grab:capture-session',event=>events.push(event.detail));window.pg=PointGrab.init({devOnly:false,mcpWebhook:false});</script>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); url = `http://127.0.0.1:${(server.address() as any).port}`;
});
test.afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); });
test('compact context shares batch metadata, preserves full instructions and bounds real clipboard output', async ({ page }) => {
  await page.goto(url);
  const path = 'src/features/review/controls/ActionButton.tsx';
  await page.evaluate((filePath) => {
    const pg = (window as any).pg;
    (window as any).deliveries = [];
    pg.setSourceResolver(() => ({ filePath, line: 24, column: 3 }));
    pg.setComponentResolver(() => ({ name: 'ActionButton', stack: ['ActionButton', 'ReviewPanel', 'Workspace', 'App'].map((name, i) => ({
      name, hostElement: null, source: { filePath, line: i + 1, column: 1 },
    })) }));
    pg.registerPlugin({ name: 'browser-context-observer', hooks: { onCopySuccess(snippet: string, context: any) {
      (window as any).deliveries.push({ snippet, html: context.html, stack: context.componentStack });
    } } });
    for (const target of document.querySelectorAll('button.target')) target.setAttribute('data-long-context', 'x'.repeat(3000));
  }, path);
  const notes = ['Keep this exact instruction. '.repeat(500), 'Align the second action.', 'Keep the third label.'];
  const dialog = page.getByRole('dialog', { name: 'Add comment', exact: true });
  await page.keyboard.down('Control'); await page.keyboard.down('b');
  for (const [i, id] of ['one', 'two', 'three'].entries()) {
    await page.locator(`#${id}`).click();
    if (i === 0) { await page.keyboard.up('b'); await page.keyboard.up('Control'); }
    await reviewFill(dialog.locator('textarea'), notes[i]);
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(`#${i + 1} ${notes[i].trim()}`);
  }
  // UI trims surrounding whitespace; internal instruction content is not truncated.
  const instructions = notes.map(note => note.trim());
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  await test.info().attach('actual-shared-batch-context', { body: shared, contentType: 'text/plain' });
  expect(shared).toMatch(/^file \$f\d+ = /m);
  expect(shared).toMatch(/^chain \$c\d+ = /m);
  const expanded = expandContextReferences(shared);
  for (const [i, note] of instructions.entries()) expect(expanded).toContain(`#${i + 1} ${note}\ntarget: button#`);
  expect(expanded.match(new RegExp(`source: ${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:24:3`, 'g'))).toHaveLength(3);
  expect(expanded).toContain('[1 frame omitted]');
  expect(shared).toContain('[HTML omitted]');
  expect(shared.length - instructions.reduce((n, note) => n + note.length, 0)).toBeLessThanOrEqual(12000);
  expect(await page.evaluate(() => (window as any).deliveries)).toEqual([]);
  await page.evaluate(() => (window as any).pg.setOptions({ maxContextChars: 800 }));
  await page.locator('[data-point-grab-marker="3"]').click();
  await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    return text.length - instructions.reduce((n, note) => n + note.length, 0);
  }).toBeLessThanOrEqual(800);
  const bounded = await page.evaluate(() => navigator.clipboard.readText());
  await test.info().attach('actual-budgeted-context-full-instructions', { body: bounded, contentType: 'text/plain' });
  expect(bounded).toContain('[context omitted]');
  for (const [i, note] of instructions.entries()) expect(bounded).toContain(`#${i + 1} ${note}\n`);
  expandContextReferences(bounded);
  await page.getByRole('button', { name: /End Capture & Copy/ }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(bounded);
  const deliveries = await page.evaluate(() => (window as any).deliveries);
  expect(deliveries).toHaveLength(3);
  for (const [i, delivery] of deliveries.entries()) {
    expect(delivery.html.length).toBeGreaterThan(3000);
    expect(delivery.stack).toHaveLength(4);
    expect(expandContextReferences(delivery.snippet)).toContain(`#${i + 1} ${instructions[i]}\n`);
  }
});
test('workspace artifact supports comment-first repeat, skip, markers, finish and screenshot/freeze continuity', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  expect(await page.locator('script[src]').getAttribute('src')).toBe('/workspace-core.js');
  await page.keyboard.down('Control'); await page.keyboard.down('b');
  await page.locator('#one').click();
  await page.keyboard.up('b'); await page.keyboard.up('Control');
  const dialog = page.getByRole('dialog', { name: 'Add comment', exact: true });
  await expect(dialog).toBeVisible();
  await reviewFill(dialog.locator('textarea'), 'Clarify the primary action'); await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  await checkpoint(page, 'first-comment-accepted-capture-continues');
  await expect(page.locator('[data-point-grab-marker="1"]')).toBeVisible();
  await page.locator('#two').click(); await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  expect(await page.evaluate(() => (window as any).events.at(-1).action)).toBe('skipped');
  for (const note of ['Second note', 'Third note', 'Fourth note']) {
    await page.locator('#three').click(); await reviewFill(dialog.locator('textarea'), note); await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  }
  await expect(page.locator('[data-point-grab-marker]')).toHaveCount(4);
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#__point-grab-toast__')).not.toHaveClass(/point-grab-toast-visible/);
  await page.screenshot({ path: testInfo.outputPath('four-review-markers.png') });
  await page.locator('[data-point-grab-marker="1"]').click(); await reviewFill(dialog.locator('textarea'), 'Edited primary action'); await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  await page.locator('[data-point-grab-marker="2"]').click(); await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('[data-point-grab-marker]')).toHaveCount(3);
  await checkpoint(page, 'accepted-markers-after-edit-and-delete');
  await page.getByRole('button', { name: 'Freeze page (F)', exact: true }).click();
  const animation = () => page.locator('#motion').evaluate(element => ({ time: element.getAnimations()[0].currentTime, state: element.getAnimations()[0].playState }));
  await expect.poll(async () => (await animation()).state).toBe('paused');
  const frozen = await animation(); await page.waitForTimeout(120); expect(await animation()).toEqual(frozen);
  await page.getByRole('button', { name: 'Actions', exact: true }).click(); await page.getByText('Add screenshot', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Select current page region', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /End Capture & Copy/ }).click();
  await expect.poll(() => page.evaluate(() => (window as any).pg.isActive())).toBe(false);
  await expect.poll(async () => (await animation()).state).toBe('running');
  await expect.poll(async () => (await animation()).time).not.toBe(frozen.time);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  await test.info().attach('actual-final-comment-batch', { body: copied, contentType: 'text/plain' });
  expect(copied).toContain('Edited primary action'); expect(copied).toContain('Fourth note'); expect(copied).not.toContain('Second note');
  expect(await page.evaluate(() => (window as any).events.at(-1).annotationCount)).toBe(3);
  await expect(page.locator('[data-point-grab-marker]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Selection mode', exact: true }).click(); await page.locator('#two').click();
  await reviewFill(dialog.locator('textarea'), 'Fresh review'); await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  await page.getByRole('button', { name: /End Capture & Copy/ }).click();
  await expect.poll(() => page.evaluate(() => (window as any).pg.isActive())).toBe(false);
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('Edited primary action');
  await page.screenshot({ path: testInfo.outputPath('completed-session.png') }); expect(errors).toEqual([]);
});

test('phone width keeps automatic comment and finish controls within the viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url);
  await page.keyboard.down('Control'); await page.keyboard.down('b'); await page.locator('#one').click();
  await page.keyboard.up('b'); await page.keyboard.up('Control');
  const dialog = page.getByRole('dialog', { name: 'Add comment', exact: true });
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath('phone-comment-first.png') });
  await reviewFill(dialog.locator('textarea'), 'A phone review note'); await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
  const end = page.getByRole('button', { name: /End Capture & Copy/ }); await end.scrollIntoViewIfNeeded();
  await expect(end).toBeInViewport(); await end.click();
  await expect.poll(() => page.evaluate(() => (window as any).pg.isActive())).toBe(false);
});