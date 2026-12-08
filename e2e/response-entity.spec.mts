import {test,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {requireFreshScriptEntities} from './framework/execution-evidence.mts';
test('evidence requests real fresh script entity instead of reading a bodyless 304',async({page})=>{
 const entity=Buffer.from('window.__realEntity=(window.__realEntity||0)+1;');const requests:any[]=[];
 const server=createServer((req,res)=>{requests.push({url:req.url,headers:req.headers});if(req.url?.startsWith('/chunk.js')){res.setHeader('Content-Type','application/javascript');res.setHeader('ETag','"entity-v1"');if(req.headers['if-none-match']||req.headers['if-modified-since']){res.writeHead(304);res.end();}else res.end(entity);}else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body>Actual entity observer control</body>');}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const url=`http://127.0.0.1:${(server.address() as any).port}`;
 try{
  await page.goto(url);await page.setExtraHTTPHeaders({'If-None-Match':'"entity-v1"','If-Modified-Since':'Mon, 30 Nov 2026 00:00:00 GMT','X-Observer-Control':'preserve'});
  const negative=page.waitForResponse(r=>r.url().includes('chunk.js'));
  await page.evaluate(()=>{const s=document.createElement('script');s.src='/chunk.js?negative';document.body.append(s);});
  const raw=await negative;expect(raw.status()).toBe(304);await expect(raw.body()).rejects.toThrow();
  await requireFreshScriptEntities(page);
  const positive=page.waitForResponse(r=>r.url().includes('chunk.js?fresh'));
  await page.evaluate(()=>{const s=document.createElement('script');s.src='/chunk.js?fresh';document.body.append(s);});
  const fresh=await positive;expect(fresh.status()).toBe(200);expect((await fresh.body()).equals(entity)).toBe(true);await expect.poll(()=>page.evaluate(()=>(window as any).__realEntity)).toBe(1);
  const request=requests.find(r=>r.url==='/chunk.js?fresh');expect(request.headers['if-none-match']).toBeUndefined();expect(request.headers['if-modified-since']).toBeUndefined();expect(request.headers['x-observer-control']).toBe('preserve');
  await test.info().attach('actual-negative-and-fresh-entity',{body:JSON.stringify({requests,negative:raw.status(),fresh:fresh.status(),bytes:entity.toString()},null,2),contentType:'application/json'});
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
