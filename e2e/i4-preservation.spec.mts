import { test, expect, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createPointGrabMcpServer, createFileHistoryStore } from '../packages/mcp-server/dist/index.js';
let web: Server, webhook: Server, url: string, directory: string, historyPath: string, client: Client;
let bundle: Buffer;
const history = () => createFileHistoryStore(historyPath).readHistory();
const dialog = (page: Page) => page.getByRole('dialog', {name:'Review screenshot',exact:true});
const select = (page: Page) => page.getByRole('dialog', {name:'Select current page region',exact:true});
const toolbar = (page: Page, name: string) => page.locator(`#__point-grab-toolbar__ [data-point-grab-btn="${name}"]`);
const actual = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const endpoint = () => `http://127.0.0.1:${(webhook.address() as any).port}/inspect`;
test.beforeAll(async () => {
 directory=await mkdtemp(join(tmpdir(),'i4-preservation-'));historyPath=join(directory,'history.json');
 const app=createPointGrabMcpServer({historyPath});await app.historyStore.ensureHistoryFile();
 client=new Client({name:'i4-preservation',version:'1'});const [a,b]=InMemoryTransport.createLinkedPair();await Promise.all([client.connect(a),app.server.connect(b)]);
 webhook=app.startWebhookServer(0);await once(webhook,'listening');bundle=await readFile('packages/core/dist/index.global.js');
 web=createServer((req,res)=>{
  if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(bundle);return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><html><head><title>I4 preservation</title><style>body{margin:0;background:white;height:1600px;font:18px system-ui}#target{position:absolute;left:100px;top:120px;width:220px;height:110px;background:rgb(255,0,0)}@keyframes drift{to{transform:translateX(60px)}}#moving{position:absolute;top:300px;left:100px;width:100px;height:30px;background:coral;animation:drift 2s linear infinite alternate}</style></head><body><div id="target">Preserved target Ω</div><div id="moving">Motion</div><script src="/bundle.js"></script><script>window.events=[];addEventListener('point-grab:capture-session',e=>events.push(e.detail));window.pg=PointGrab.init({devOnly:false,mcpWebhook:true});pg.showToolbar();</script></body></html>`);
 });web.listen(0,'127.0.0.1');await once(web,'listening');url=`http://127.0.0.1:${(web.address() as any).port}`;
});
test.afterAll(async()=>{await client?.close();for(const s of [web,webhook])if(s)await new Promise<void>(r=>s.close(()=>r()));if(directory)await rm(directory,{recursive:true,force:true});});
test.beforeEach(async({page})=>{
 await page.route('http://localhost:3456/inspect',route=>route.continue({url:endpoint()}));
 const response=page.waitForResponse(r=>r.url().endsWith('/bundle.js'));await page.goto(url);const consumed=await(await response).body();
 await test.info().attach('actual-consumed-core-bundle',{body:consumed,contentType:'application/javascript'});expect(consumed.equals(bundle)).toBe(true);
 await page.evaluate(()=>navigator.clipboard.writeText('I4 unchanged sentinel'));
});
async function open(page:Page){await toolbar(page,'actions').click();await page.getByRole('menuitem',{name:'Add screenshot',exact:true}).click();await expect(select(page)).toBeVisible();}
async function drag(page:Page){await region(page,140,150,150,60);await expect(dialog(page)).toBeVisible();}
async function region(page:Page,x:number,y:number,w:number,h:number){await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+w,y+h,{steps:5});await page.mouse.up();}
async function snapshot(page:Page,name:string){await page.screenshot({path:test.info().outputPath(`${name}.png`)});await test.info().attach(name,{body:JSON.stringify(await page.evaluate(()=>({active:document.activeElement?.outerHTML,focus:document.hasFocus(),viewport:{w:innerWidth,h:innerHeight,dpr:devicePixelRatio}})),null,2),contentType:'application/json'});}
async function chain(page:Page,before:Set<string>,src:string,comment:string){
 const entries=(await history()).entries.filter(e=>!before.has(e.id));expect(entries).toHaveLength(1);const entry=entries[0];
 expect(entry.context.screenGrab).toMatchObject({comment,width:150,height:60,region:{x:140,y:150,width:150,height:60}});expect(src).toBe(`data:image/png;base64,${entry.context.screenGrab.data}`);
 const result=await client.callTool({name:'point_grab_get',arguments:{id:entry.id}});expect(result.content).toContainEqual({type:'image',mimeType:'image/png',data:entry.context.screenGrab.data});
 await test.info().attach('complete-image-disk-tool',{body:JSON.stringify({entry,result},null,2),contentType:'application/json'});await test.info().attach('actual-persisted-crop',{body:Buffer.from(entry.context.screenGrab.data,'base64'),contentType:'image/png'});
 expect(await actual(page)).toBe('I4 unchanged sentinel');return entry;
}
test('pending image Send retains modal focus through real delayed ACK and keyboard traversal',async({page})=>{
 const before=new Set((await history()).entries.map(e=>e.id));let release!:()=>void;const gate=new Promise<void>(r=>release=r);let posts=0;
 await page.route('http://localhost:3456/inspect',async r=>{posts++;await gate;await r.continue({url:endpoint()});});
 await open(page);await drag(page);const src=(await page.getByAltText('Selected screenshot region').getAttribute('src'))!;await page.getByLabel('Comment',{exact:true}).fill('Pending focus Ω');expect(posts).toBe(0);
 await dialog(page).getByRole('button',{name:'Send image + comment'}).click();await expect(dialog(page).getByRole('status')).toHaveText('Sending…');
 try{
  await snapshot(page,'pending-focus-original');
  expect.soft(await dialog(page).evaluate(el=>el.contains(document.activeElement)),'disabling Send must not eject modal focus').toBe(true);
  for(const key of ['Tab','Shift+Tab','Tab']){await page.keyboard.press(key);expect.soft(await dialog(page).evaluate(el=>el.contains(document.activeElement)),`pending ${key} stays contained`).toBe(true);}
  await page.keyboard.press('Escape');await expect(dialog(page)).toBeVisible();expect(posts).toBe(1);
  for(const name of ['Retake','Cancel','Send image + comment'])await expect(dialog(page).getByRole('button',{name,exact:true})).toBeDisabled();
 }finally{release();}
 await expect(dialog(page)).not.toBeVisible();await expect(toolbar(page,'actions')).toBeFocused();await chain(page,before,src,'Pending focus Ω');await snapshot(page,'real-ack-focus-return');
});
test('post-persistence15s timeout retains exact preview and records possible duplicate on real retry',async({page})=>{
 test.setTimeout(45000);const before=new Set((await history()).entries.map(e=>e.id));const posts:any[]=[];
 await page.route('http://localhost:3456/inspect',async route=>{
  const res=await route.fetch({url:endpoint()});posts.push({request:route.request().postDataJSON(),status:res.status(),response:await res.json()});
  await new Promise(r=>setTimeout(r,16000));try{await route.fulfill({response:res});}catch{/* Browser actually aborted after persistence. */}
 });
 await open(page);await drag(page);const src=(await page.getByAltText('Selected screenshot region').getAttribute('src'))!;await page.getByLabel('Comment',{exact:true}).fill('Ambiguous persisted Ω');
 await dialog(page).getByRole('button',{name:'Send image + comment'}).click();await expect(dialog(page).getByRole('status')).not.toHaveText('Sending…',{timeout:20000});
 await expect(dialog(page)).toBeVisible();await expect(page.getByLabel('Comment',{exact:true})).toHaveValue('Ambiguous persisted Ω');expect(await page.getByAltText('Selected screenshot region').getAttribute('src')).toBe(src);expect((await history()).entries.filter(e=>!before.has(e.id))).toHaveLength(1);expect(await actual(page)).toBe('I4 unchanged sentinel');await snapshot(page,'post-persistence-timeout-uncertainty');
 await expect(dialog(page).getByRole('button',{name:'Send image + comment'})).toBeFocused();
 await page.unroute('http://localhost:3456/inspect');await page.route('http://localhost:3456/inspect',async route=>{const res=await route.fetch({url:endpoint()});posts.push({request:route.request().postDataJSON(),status:res.status(),response:await res.json()});await route.fulfill({response:res});});
 await page.getByLabel('Comment',{exact:true}).press('Control+Enter');await expect(dialog(page)).not.toBeVisible();
 const entries=(await history()).entries.filter(e=>!before.has(e.id));expect(entries).toHaveLength(2);expect(new Set(entries.map(e=>e.id)).size).toBe(2);
 const tools=[];for(const entry of entries){expect(src).toBe(`data:image/png;base64,${entry.context.screenGrab.data}`);const result=await client.callTool({name:'point_grab_get',arguments:{id:entry.id}});expect(result.content).toContainEqual({type:'image',mimeType:'image/png',data:entry.context.screenGrab.data});tools.push(result);}
 await test.info().attach('timeout-full-post-disk-tool',{body:JSON.stringify({posts,entries,tools},null,2),contentType:'application/json'});expect(await actual(page)).toBe('I4 unchanged sentinel');
});
for(const mode of ['resize','cancel','encoding'])test(`residual render ${mode} invalidation and real recovery`,async({page})=>{
 const before=new Set((await history()).entries.map(e=>e.id));let posts=0;page.on('request',r=>{if(r.method()==='POST')posts++;});
 if(mode==='encoding')await page.evaluate(()=>{const real=HTMLCanvasElement.prototype.toDataURL;(window as any).__restoreEncoding=()=>HTMLCanvasElement.prototype.toDataURL=real;HTMLCanvasElement.prototype.toDataURL=function(...args:any[]){if(this.width===150&&this.height===60)throw Error('Deliberate PNG encoding failure');return real.apply(this,args as any);};});
 else await page.evaluate(()=>{let release!:()=>void;const ready=new Promise<void>(r=>release=r);Object.defineProperty(document.fonts,'ready',{configurable:true,get:()=>ready});(window as any).__releaseRender=()=>{delete(document.fonts as any).ready;release();};});
 await open(page);await region(page,140,150,150,60);
 if(mode==='encoding'){await expect(select(page).getByRole('alert')).toContainText('Deliberate PNG encoding failure');await snapshot(page,'encoding-failure-retained-selection');await page.evaluate(()=>(window as any).__restoreEncoding());}
 else{
  await expect(select(page).getByRole('status')).toContainText('Rendering region');
  if(mode==='resize'){await page.setViewportSize({width:900,height:650});await expect(select(page).getByRole('status')).toContainText('Page moved');}
  else{await page.keyboard.press('Escape');await expect(select(page)).not.toBeVisible();await expect(toolbar(page,'actions')).toBeFocused();}
  await page.evaluate(()=>{(window as any).__renderRemoved=0;const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.removedNodes)if(n instanceof HTMLIFrameElement&&n.classList.contains('html2canvas-container'))(window as any).__renderRemoved++;});observer.observe(document.documentElement,{subtree:true,childList:true});(window as any).__releaseRender();});
  // Observe actual html2canvas cleanup, not merely an initially absent iframe.
  await expect.poll(()=>page.evaluate(()=>(window as any).__renderRemoved)).toBe(1);await page.waitForTimeout(50);
  await expect(dialog(page)).not.toBeVisible();if(mode==='resize')await expect(select(page)).toBeVisible();await snapshot(page,mode+'-settled-no-stale-preview');
  if(mode==='cancel')await open(page);
 }
 expect(posts).toBe(0);expect((await history()).entries.filter(e=>!before.has(e.id))).toHaveLength(0);expect(await actual(page)).toBe('I4 unchanged sentinel');
 await drag(page);const src=(await page.getByAltText('Selected screenshot region').getAttribute('src'))!;await page.getByLabel('Comment',{exact:true}).fill(mode+' real recovery Ω');await snapshot(page,mode+'-real-recovery-preview');expect(posts).toBe(0);
 await dialog(page).getByRole('button',{name:'Send image + comment'}).click();await expect(dialog(page)).not.toBeVisible();await chain(page,before,src,mode+' real recovery Ω');expect(posts).toBe(1);
});
for(const kind of ['iframe','video','cross-origin image','nonexportable canvas'])test(`residual resource ${kind} rejection then corrected-region real recovery`,async({page})=>{
 const before=new Set((await history()).entries.map(e=>e.id));let posts=0;page.on('request',r=>{if(r.method()==='POST')posts++;});await page.route('https://example.invalid/**',r=>r.abort());
 await page.evaluate(kind=>{
  let el:HTMLElement;
  if(kind==='nonexportable canvas'){const c=document.createElement('canvas');c.getContext('2d');c.toDataURL=()=>{throw new DOMException('Tainted canvas','SecurityError');};el=c;}
  else{el=document.createElement(kind==='cross-origin image'?'img':kind);if(el instanceof HTMLImageElement)el.src='https://example.invalid/private.png';}
  el.style.cssText='position:absolute;left:140px;top:150px;width:100px;height:60px';document.body.append(el);
 },kind);
 await open(page);await region(page,140,150,150,60);await expect(select(page).getByRole('alert')).toContainText('Cannot capture');expect(posts).toBe(0);await snapshot(page,'resource-rejected');
 await region(page,250,160,60,40);await expect(dialog(page)).toBeVisible();const src=(await page.getByAltText('Selected screenshot region').getAttribute('src'))!;
 await page.getByLabel('Comment',{exact:true}).fill('Corrected region Ω');await snapshot(page,'resource-corrected-preview');expect(posts).toBe(0);
 await dialog(page).getByRole('button',{name:'Send image + comment'}).click();await expect(dialog(page)).not.toBeVisible();
 const entries=(await history()).entries.filter(e=>!before.has(e.id));expect(entries).toHaveLength(1);const e=entries[0];expect(e.context.screenGrab).toMatchObject({width:60,height:40,region:{x:250,y:160,width:60,height:40},comment:'Corrected region Ω'});expect(src).toBe(`data:image/png;base64,${e.context.screenGrab!.data}`);
 const result=await client.callTool({name:'point_grab_get',arguments:{id:e.id}});expect(result.content).toContainEqual({type:'image',mimeType:'image/png',data:e.context.screenGrab!.data});expect(posts).toBe(1);expect(await actual(page)).toBe('I4 unchanged sentinel');
 await test.info().attach('resource-full-disk-tool',{body:JSON.stringify({entry:e,result},null,2),contentType:'application/json'});await test.info().attach('resource-real-PNG',{body:Buffer.from(e.context.screenGrab!.data,'base64'),contentType:'image/png'});
});
for(const mode of ['legacy','missing'])test(`residual ${mode} transport retained preview then real recovery`,async({page})=>{
 const before=new Set((await history()).entries.map(e=>e.id));
 if(mode==='missing')await page.evaluate(()=>(window as any).pg.unregisterPlugin('mcp-webhook'));
 else await page.route('http://localhost:3456/inspect',r=>r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({success:true,id:'legacy'})}));
 await open(page);await drag(page);const src=(await page.getByAltText('Selected screenshot region').getAttribute('src'))!;await page.getByLabel('Comment',{exact:true}).fill('Transport recovery Ω');await dialog(page).getByRole('button',{name:'Send image + comment'}).click();
 await expect(dialog(page).getByRole('status')).toContainText(mode==='missing'?'exactly one image transport':'did not acknowledge image support');await expect(page.getByLabel('Comment',{exact:true})).toHaveValue('Transport recovery Ω');expect(await page.getByAltText('Selected screenshot region').getAttribute('src')).toBe(src);expect((await history()).entries.filter(e=>!before.has(e.id))).toHaveLength(0);await snapshot(page,'transport-retained-error');
 if(mode==='missing')await page.evaluate(()=>{(window as any).pg.registerPlugin({name:'restored-real-transport',hooks:{async onScreenGrab(context:any,snippet:string){const {element,...serializable}=context;const response=await fetch('http://localhost:3456/inspect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...serializable,snippet})});const result=await response.json();if(!response.ok||result.success!==true||result.imageAccepted!==true||typeof result.id!=='string')throw Error('No image ACK');}}});});else {await page.unroute('http://localhost:3456/inspect');await page.route('http://localhost:3456/inspect',r=>r.continue({url:endpoint()}));}
 await page.getByLabel('Comment',{exact:true}).press('Control+Enter');await expect(dialog(page)).not.toBeVisible();await chain(page,before,src,'Transport recovery Ω');
});
test('residual local history50 newest-first saved text and screenshot metadata excludes PNG',async({page})=>{
 test.setTimeout(90000);await page.evaluate(()=>(window as any).pg.unregisterPlugin('mcp-webhook'));
 const saved:string[]=[];
 for(let i=0;i<51;i++){
  await page.locator('#target').evaluate((el,i)=>{el.textContent=`Saved explicit ${i} Ω`;},i);
  await toolbar(page,'actions').click();await page.getByRole('menuitem',{name:'Copy Element',exact:true}).click();
  if(i===0){await page.mouse.move(160,170);await page.mouse.click(160,170);}
  await expect.poll(()=>page.evaluate(()=>(window as any).pg.getHistory()[0]?.context.textContent)).toBe(`Saved explicit ${i} Ω`);
  saved.push(await actual(page));
 }
 const rows=await page.evaluate(()=>(window as any).pg.getHistory());expect(rows).toHaveLength(50);expect(rows.map((r:any)=>r.snippet)).toEqual(saved.slice(1).reverse());expect(rows.every((r:any)=>!('element'in r.context))).toBe(true);
 await page.evaluate(()=>navigator.clipboard.writeText('replacement'));
 await toolbar(page,'history').click();await page.locator('.point-grab-history-item').first().click();expect(await actual(page)).toBe(saved[50]);
 await page.evaluate(()=>{(window as any).pg.registerPlugin({name:'history-real-transport',hooks:{async onScreenGrab(context:any,snippet:string){const {element,...serializable}=context;const res=await fetch('http://localhost:3456/inspect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...serializable,snippet})});const a=await res.json();if(!res.ok||a.imageAccepted!==true)throw Error('No image ACK');}}});});
 await open(page);await drag(page);await page.getByLabel('Comment',{exact:true}).fill('Summary only Ω');await dialog(page).getByRole('button',{name:'Send image + comment'}).click();await expect(dialog(page)).not.toBeVisible();
 const after=await page.evaluate(()=>(window as any).pg.getHistory());expect(after).toHaveLength(50);expect(after[0].context.screenGrab).toEqual({mimeType:'image/png',width:150,height:60,region:{x:140,y:150,width:150,height:60},comment:'Summary only Ω'});expect(JSON.stringify(after)).not.toContain('base64');expect(after[0].context.screenGrab).not.toHaveProperty('data');
 await toolbar(page,'history').click();await page.locator('.point-grab-history-item').first().click();expect(await actual(page)).toBe(after[0].snippet);expect(await actual(page)).toContain('Summary only Ω');
 await test.info().attach('history-complete-saved-text-and-raw-context',{body:JSON.stringify({saved,rows,after,actual:await actual(page)},null,2),contentType:'application/json'});await snapshot(page,'history-summary-recopy');
});
