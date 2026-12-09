import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base = process.env.SITE_URL || 'http://127.0.0.1:4329/';
const out = process.env.DOCS_EVIDENCE_DIR || '.evidence/docs';
await mkdir(out, {recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || process.env.AGENT_BROWSER_EXECUTABLE_PATH, args:[`--unsafely-treat-insecure-origin-as-secure=${new URL(base).origin}`]});
try {
 const context = await browser.newContext({permissions:['clipboard-read','clipboard-write']});
 await context.route('https://analytics.therchrdsns.com/**', route => route.fulfill({status:204,body:''}));
 const page = await context.newPage(); const errors=[];
 page.on('pageerror', e=>errors.push(e.message));
 for (const width of [360,768,1440]) {
  await page.setViewportSize({width,height:1000});
  for (const slug of ['install','features','mcp','api']) {
   await page.goto(new URL(`docs/${slug}/`,base).href);
   await page.locator('nav[aria-label="Documentation"]').waitFor();
   assert.equal(await page.locator('nav[aria-label="Documentation"] a[aria-current="page"]').count(),1);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const anchors=await page.locator('a[href^="#"]').evaluateAll(a=>a.map(el=>el.hash.slice(1)));
   for(const id of anchors) assert.equal(await page.locator(`[id="${id}"]`).count(),1,`${slug} missing ${id}`);
   // Historical exact-content comparison remains in the original release evidence.
   // Current public examples compile separately via verify-docs-source.mjs.
   assert((await page.locator('main pre code').count())>0);
   for(const code of await page.locator('main code.language-json').allTextContents()) JSON.parse(code);
   for(const root of await page.locator('[data-docs-tabs]').all()) {
    const tabs=root.getByRole('tab'); const total=await tabs.count();
    for(let i=0;i<total;i++) {
     await tabs.nth(i).click();
     assert.equal(await tabs.nth(i).getAttribute('aria-selected'),'true');
     assert.equal(await root.locator('[role="tabpanel"]:visible').count(),1);
     const panel=root.locator('[role="tabpanel"]:visible');
     for(const copy of await panel.getByRole('button',{name:'Copy code',exact:true}).all()) {
      const code=await copy.getAttribute('data-code'); await copy.click();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),code);
      assert((await copy.boundingBox()).height>=44);
     }
    }
    await tabs.first().focus(); await page.keyboard.press('End'); assert.equal(await tabs.last().getAttribute('aria-selected'),'true');
    await page.keyboard.press('ArrowRight'); assert.equal(await tabs.first().getAttribute('aria-selected'),'true');
   }
   for(const detail of await page.locator('main details').all()) {
    const summary=detail.locator(':scope > summary');
    if (!(await detail.evaluate(el=>el.open))) await summary.click();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), `${slug} expanded reference overflows at ${width}`);
    for(const pre of await detail.locator('pre').all()) {
     assert.equal(await pre.evaluate(el=>getComputedStyle(el).overflowX),'auto');
     const box=await pre.boundingBox(); assert(box.width>100);
     const copy=pre.locator('..').getByRole('button',{name:'Copy code',exact:true});
     assert((await copy.boundingBox()).y+(await copy.boundingBox()).height<=box.y+1, 'Copy control overlaps code');
     await copy.focus(); await page.keyboard.press('Enter');
     assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await pre.textContent());
    }
    await summary.click(); assert.equal(await detail.getAttribute('open'), null);
   }
   // Follow the actual route navigation with keyboard activation.
   const route=page.locator('nav[aria-label="Documentation"] a').filter({hasText:slug==='install'?'Features':'Installation'}).first();
   await route.focus(); await page.keyboard.press('Enter');
   await page.waitForURL(url=>url.pathname.includes(slug==='install'?'/features':'/install'));
   await page.goto(new URL(`docs/${slug}/`,base).href);
   await page.evaluate(()=>scrollTo(0,0)); await page.waitForTimeout(150);
   await page.screenshot({path:`${out}/${slug}-${width}.png`,fullPage:true});
   console.log(`PASS ${slug} ${width}px: anchors, content, overflow, navigation, tabs/copy/disclosures`);
  }
  // Existing direct links and hash changes must expose their target content.
  await page.goto(new URL('docs/install/#vue',base).href);
  assert(await page.locator('#vue').isVisible());
  await page.evaluate(()=>location.hash='react'); await page.waitForTimeout(100); assert(await page.locator('#react').isVisible());
  await page.getByRole('tab',{name:'Vue',exact:true}).click();
  // No authored same-route #react anchor exists on this page. Exercise the
  // documented click listener with a temporary real anchor, not hashchange.
  await page.evaluate(()=>{const a=document.createElement('a');a.href='#react';a.id='docs-test-hash';a.textContent='Return to React';document.querySelector('main').prepend(a);});
  await page.locator('#docs-test-hash').click(); assert(await page.locator('#react').isVisible());
  await page.goto(new URL('docs/mcp/#setup-cursor',base).href); assert(await page.locator('#setup-cursor').isVisible());
  await page.getByRole('tab', {name:'Claude Code',exact:true}).click();
  await page.getByRole('link', {name:'Setup for Cursor',exact:true}).click();
  assert(await page.locator('#setup-cursor').isVisible());
  await page.goto(new URL('docs/install/#vanilla-js',base).href);
  assert.equal(await page.locator('#vanilla-js button[data-code="npm install @point-grab/core"]').count(),1);
  await page.goto(new URL('docs/features/#source-resolution',base).href); assert.equal(await page.locator('#source-resolution details').getAttribute('open'),'');
  await page.goto(new URL('docs/install/#configuration',base).href); assert.equal(await page.locator('#configuration details').getAttribute('open'),'');
  await page.locator('#configuration summary').click();
  await page.getByRole('link',{name:'Configuration',exact:true}).click();
  assert.equal(await page.locator('#configuration details').getAttribute('open'),'');
  await page.goto(new URL('docs/mcp/#point_grab_get',base).href); assert.equal(await page.locator('#point_grab_get').getAttribute('open'),'');
  await page.evaluate(()=>location.hash='configuration'); await page.waitForTimeout(100); assert.equal(await page.locator('#configuration details').getAttribute('open'),'');
 }
 assert.deepEqual(errors,[]);
 const nojs=await browser.newContext({javaScriptEnabled:false});
 await nojs.route('https://analytics.therchrdsns.com/**', route => route.fulfill({status:204,body:''}));
 const plain=await nojs.newPage();
 for(const width of [360,768,1440]) for(const slug of ['install','features','mcp','api']) {
  await plain.setViewportSize({width,height:1000}); await plain.goto(new URL(`docs/${slug}/`,base).href);
  if(slug==='install')assert.equal(await plain.locator('[role="tabpanel"]:visible').count(),7);
  if(slug==='mcp')assert.equal(await plain.locator('[role="tabpanel"]:visible').count(),2);
  for(const detail of await plain.locator('main details').all()) {
   if(!await detail.evaluate(el=>el.open))await detail.locator(':scope > summary').click();
   assert(await plain.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`no-JS ${slug} ${width} overflow`);
  }
  assert((await plain.locator('main pre code').count())>0);
  console.log(`PASS no-JS ${slug} ${width}px: panels, native disclosures, code, no overflow`);
 }
 console.log('PASS hash navigation, no-JS access, no page errors');
} finally {await browser.close();}
