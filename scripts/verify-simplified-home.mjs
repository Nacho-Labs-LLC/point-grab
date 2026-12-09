import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base = process.env.SITE_URL || 'http://127.0.0.1:4329';
const out = process.env.HOME_EVIDENCE_DIR || '.evidence/home';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || process.env.AGENT_BROWSER_EXECUTABLE_PATH, args: [`--unsafely-treat-insecure-origin-as-secure=${new URL(base).origin}`] });
try {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route('https://analytics.therchrdsns.com/**', route => route.fulfill({ status: 204, body: '' }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const packages = ['react', 'angular', 'vue', 'svelte', 'solid', 'web-components', null];
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(base);
    await page.locator('iframe[title="Point Grab live demo"]').waitFor();
    assert.equal(await page.locator('main > section').count(), 2);
    assert.equal(await page.locator('.framework-install').count(), 7);
    assert.equal(await page.locator('.stackblitz-demo').count(), 7);
    const brokenAnchors = await page.locator('a[href*="#"]').evaluateAll(links => links.filter(a => new URL(a.href).pathname === location.pathname && new URL(a.href).hash && !document.getElementById(new URL(a.href).hash.slice(1))).map(a => a.getAttribute('href')));
    assert.deepEqual(brokenAnchors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const [i, adapter] of packages.entries()) {
      const tab = page.getByRole('tab').nth(i);
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('[role="tabpanel"]:visible').count(), 1);
      assert.equal(await page.locator('.stackblitz-demo:visible').count(), 1);
      const card = page.locator('.framework-install').nth(i);
      assert.equal(await card.isVisible(), true);
      assert.equal(await tab.getAttribute('aria-controls'), await card.getAttribute('id'));
      assert((await tab.boundingBox()).height >= 44);
      const command = `npm install @point-grab/core${adapter ? ` @point-grab/${adapter}` : ''}`;
      const copy = card.locator('.install-copy-btn');
      assert.equal(await copy.getAttribute('data-copy-text'), command);
      await copy.click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), command);
      const demo = card.locator('.stackblitz-demo');
      const box = await demo.boundingBox();
      assert(box.height >= 56 && box.width >= 200);
      assert.match(await demo.getAttribute('href'), /^https:\/\/stackblitz.com\/edit\//);
      await demo.focus();
      assert.equal(await demo.evaluate(el => el === document.activeElement), true);
      const href = await card.getByRole('link', { name: 'Setup guide' }).getAttribute('href');
      const response = await context.request.get(new URL(href.split('#')[0], base).href);
      assert(response.ok());
      assert((await response.text()).includes(`id="${href.split('#')[1]}"`));
    }
    const tabs = page.getByRole('tab');
    await tabs.first().focus();
    for (const [key, index] of [['End', 6], ['ArrowRight', 0], ['ArrowLeft', 6], ['Home', 0], ['ArrowRight', 1]]) {
      await page.keyboard.press(key);
      assert.equal(await tabs.nth(index).getAttribute('aria-selected'), 'true');
      assert.equal(await tabs.nth(index).evaluate(el => el === document.activeElement), true);
      assert.equal(await page.locator('[role="tabpanel"]:visible').count(), 1);
    }
    await tabs.first().click();
    await page.locator('#framework-installer').screenshot({ path: `${out}/tabs-${width}.png` });
    const frame = page.frameLocator('iframe[title="Point Grab live demo"]');
    await frame.getByRole('button', {name:'Like',exact:true}).click();
    assert.equal(await frame.getByRole('button',{name:'Like',exact:true}).getAttribute('aria-pressed'), 'true');
    if (width < 768) {
      await page.getByRole('button',{name:'Toggle menu'}).click();
      await page.locator('#mobile-menu').getByRole('link',{name:'Install & Demos'}).click();
      assert.equal(new URL(page.url()).hash, '#frameworks');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${out}/frameworks-${width}.png`, fullPage: true });
    console.log(`PASS ${width}px: seven commands/clipboard, demo CTAs, setup anchors, keyboard focus, no overflow, live demo interaction`);
  }
  assert.deepEqual(errors, []);
  const nojs = await browser.newContext({ javaScriptEnabled: false });
  await nojs.route('https://analytics.therchrdsns.com/**', route => route.fulfill({ status: 204, body: '' }));
  const plain = await nojs.newPage();
  for (const width of [360, 768, 1440]) {
    await plain.setViewportSize({ width, height: 1000 });
    await plain.goto(base);
    assert.equal(await plain.locator('.framework-install:visible').count(), 7);
    assert.equal(await plain.locator('.stackblitz-demo:visible').count(), 7);
    assert.equal(await plain.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const link of await plain.getByRole('link', { name: 'Setup guide', exact: true }).all()) {
      assert.match(await link.getAttribute('href'), /\/docs\/install\/#/);
    }
    console.log(`PASS no-JS home ${width}px: seven install/demo/setup choices, no overflow`);
  }
  console.log('PASS no page errors');
} finally { await browser.close(); }
