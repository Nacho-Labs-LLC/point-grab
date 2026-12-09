import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve,extname} from 'node:path';
const dist=resolve(process.env.HOMEPAGE_DIST || resolve(import.meta.dirname,'../dist'));
const output=process.env.HOMEPAGE_TEST_OUTPUT || resolve(import.meta.dirname,'../../../evidence');
const trackerPath=process.env.MATOMO_SCRIPT;
const frameworks=[['react','React','9ky7kb7q','vitejs-vite-9ky7kb7q'],['vue','Vue','','vitejs-vite-skxynnxa'],['svelte','Svelte','','vitejs-vite-f3qoc8pd'],['angular','Angular','','stackblitz-starters-n3xbrkzx'],['solid','Solid','','mlmxgvvc'],['web-components','Web Components','','e1dewxx1'],['vanilla','Vanilla','','6368ng8c']];
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.vtt':'text/vtt','.mp4':'video/mp4','.jpg':'image/jpeg','.txt':'text/plain'};
test('release homepage: real tracker request, seven native copy/setup paths, keyboard and narrow media',async()=>{
 assert.ok(trackerPath,'MATOMO_SCRIPT must point to downloaded actual matomo.js; never send QA pageviews');
 await mkdir(output,{recursive:true});
 const server=createServer(async(req,res)=>{try{let path=decodeURI(new URL(req.url,'http://localhost').pathname);if(!extname(path))path=path.replace(/\/$/,'')+'/index.html';const file=resolve(dist,'.'+path);if(!file.startsWith(dist+'/'))throw Error();const body=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(body)}catch{res.writeHead(404);res.end('Not found')}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin=`http://127.0.0.1:${server.address().port}`;
 let browser;
 try {browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});}
 catch(error){server.close();throw error;}
 const requests=[],errors=[];
 try{
 const context=await browser.newContext({viewport:{width:1280,height:1000},permissions:['clipboard-read','clipboard-write']});
 // Execute the real tracker locally, intercept every outbound request before transport.
 await context.route('https://analytics.therchrdsns.com/**',async route=>{const u=new URL(route.request().url());if(u.pathname==='/matomo.js')await route.fulfill({contentType:'application/javascript',body:await readFile(trackerPath)});else{requests.push({url:u.href,method:route.request().method(),body:route.request().postData()});await route.fulfill({status:204})}});
 const html=await readFile(resolve(dist,'index.html'),'utf8');
 assert.equal((html.match(/\['trackPageView'\]/g)||[]).length,1);
 assert.equal((html.match(/\['enableLinkTracking'\]/g)||[]).length,1);
 assert.equal((html.match(/idsite=5&amp;rec=1|idsite=5&rec=1/g)||[]).length,1);
 const nojs=await browser.newContext({javaScriptEnabled:false});const pixels=[];
 await nojs.route('https://analytics.therchrdsns.com/**',async route=>{pixels.push(route.request().url());await route.fulfill({status:204})});
 const plain=await nojs.newPage();await plain.goto(origin);assert.equal(pixels.length,1);assert.equal(new URL(pixels[0]).searchParams.get('idsite'),'5');await nojs.close();
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(origin);await page.waitForFunction(()=>document.querySelectorAll('[role=tab]').length===7);
 await page.waitForTimeout(1200);
 assert.equal(requests.length,1,'exactly one pageview');
 const params=new URL(requests[0].url).searchParams;assert.equal(params.get('idsite'),'5');assert.equal(params.get('rec'),'1');assert.equal(params.get('url'),origin+'/');
 assert.equal(await page.locator('script[src="https://analytics.therchrdsns.com/matomo.js"]').count(),1);
 assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://point-grab.com/');
 assert.equal(await page.locator('meta[name=robots]').count(),0);
 assert.ok(await page.locator('meta[name=description]').getAttribute('content'));
 for(const [key,name,,project] of frameworks){
  await page.getByRole('tab',{name:key==='vanilla'?'Vanilla JS':name,exact:true}).click();
  const card=page.locator('.framework-install:visible');
  const copy=card.locator('.install-copy-btn');
  const demo=card.locator('.stackblitz-demo');
  const cmd='npm install @point-grab/core'+(key==='vanilla'?'':' @point-grab/'+key);
  assert.equal(await copy.getAttribute('data-copy-text'),cmd);
  assert.equal(await demo.getAttribute('href'),'https://stackblitz.com/edit/'+project);
  assert.equal(await demo.locator('svg').count(),1);
  assert.equal(await demo.getAttribute('target'),'_blank');
  assert.match(await demo.getAttribute('rel'),/noopener/);
  await copy.click();
  await card.getByRole('status').filter({hasText:'Copied.'}).waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),cmd);
  const setup=await card.getByRole('link',{name:'Setup guide'}).getAttribute('href');
  const doc=await context.newPage();await doc.goto(new URL(setup,origin).href);assert.equal(await doc.locator('#'+setup.split('#')[1]).count(),1);await doc.close();
 }
 await page.getByRole('tab',{name:'React',exact:true}).click();await page.keyboard.press('End');assert.equal((await page.locator(':focus').textContent()).trim(),'Vanilla JS');await page.keyboard.press('ArrowRight');assert.equal((await page.locator(':focus').textContent()).trim(),'React');await page.keyboard.press('ArrowLeft');assert.equal((await page.locator(':focus').textContent()).trim(),'Vanilla JS');await page.keyboard.press('Home');assert.equal((await page.locator(':focus').textContent()).trim(),'React');
 await page.keyboard.press('Tab');assert.equal(await page.locator(':focus').getAttribute('role'),'tabpanel');await page.keyboard.press('Tab');assert.match(await page.locator(':focus').getAttribute('class'),/install-copy-btn/);
 // Real denial and retry; native API is restored before successful recovery.
 const card=page.locator('.framework-install:visible');const copy=card.locator('.install-copy-btn');
 await page.evaluate(()=>{window.savedClipboard=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=()=>Promise.reject(Error('denied'))});await page.keyboard.press('Enter');await card.getByRole('status').filter({hasText:'copy manually'}).waitFor();assert.equal(await copy.locator('.check-icon').isVisible(),false);await page.evaluate(()=>navigator.clipboard.writeText=window.savedClipboard);await copy.click();await card.getByRole('status').filter({hasText:'Copied.'}).waitFor();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await copy.getAttribute('data-copy-text'));
 const video=page.locator('video');await video.evaluate(v=>v.play());await page.waitForFunction(()=>document.querySelector('video').currentTime>0.3);await video.evaluate(v=>v.pause());assert.ok(await video.evaluate(v=>v.controls&&v.playsInline&&v.duration>43&&v.duration<45));
 await page.waitForFunction(()=>document.querySelector('video').textTracks[0]?.cues?.length>0);assert.equal(await video.evaluate(v=>v.textTracks[0].mode),'showing');
 await page.screenshot({path:output+'/desktop.png',fullPage:true});
 for(const width of [360,390]){await page.setViewportSize({width,height:844});await page.screenshot({path:output+`/narrow-${width}.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.ok(await video.evaluate(v=>v.getBoundingClientRect().right<=innerWidth));}
 const transcript=await page.getByRole('link',{name:'Read transcript'}).getAttribute('href');await page.getByRole('link',{name:'Read transcript'}).click();assert.equal(await page.locator('body').innerText(),await readFile(resolve(dist,'.'+transcript),'utf8'));
 assert.deepEqual(errors,[]);
 await writeFile(output+'/runtime.json',JSON.stringify({requests,noscriptPixels:pixels,errors,frameworks:7,viewports:[1280,360,390],analytics:'Actual Matomo JS executed; all collection intercepted. Docs navigations also intercepted.'},null,2));
 await context.close();
 }finally{await browser.close();await new Promise(r=>server.close(r));}
});
