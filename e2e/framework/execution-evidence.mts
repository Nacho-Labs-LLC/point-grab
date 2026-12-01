import {expect, type Page, type TestInfo} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const S=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
/** Ask the real server for fresh script entities, including Angular lazy chunks.
 * A conditional 304 carries no new entity body; it cannot be passed to body().
 * Do not fulfill from dist or invent a cached entity. Strip only validators on
 * actual script requests so the observer still compares genuinely served bytes. */
export async function requireFreshScriptEntities(page:Page){
 await page.route('**/*',async route=>{
  if(route.request().resourceType()!=='script')return route.fallback();
  const headers={...route.request().headers()};
  delete headers['if-none-match'];delete headers['if-modified-since'];
  await route.fallback({headers});
 });
}
/** Observation only. Binds actual consumed package buffers to this Vite session's
 * transforms, and their original source-map inputs to staged source bytes. */
export function observeExecution(page:Page,info:TestInfo){
 const records:any[]=[],pending:Promise<void>[]=[];
 const listener=(r:any)=>{if(r.request().resourceType()!=='script')return;const row:any={url:r.url(),status:r.status(),name:'consumed-script-'+records.length};records.push(row);pending.push((async()=>{try{const bytes=await r.body();row.sha256=sha(bytes);await info.attach(row.name,{body:bytes,contentType:'application/javascript'});if(process.env.POINT_GRAB_FRAMEWORK==='angular'){
 const match=bytes.toString().match(/\/\/# sourceMappingURL=data:application\/json;base64,([^\s]+)/);
 if(!match)return;
 const map=JSON.parse(Buffer.from(match[1],'base64').toString()),inputs=[];
 for(let i=0;i<(map.sources??[]).length;i++){
  const name=map.sources[i],content=map.sourcesContent?.[i];
  if(!name.endsWith('@point-grab/core/dist/index.js')&&!name.endsWith('@point-grab/angular/dist/index.js'))continue;
  const actualPath=path.resolve(S,'examples/angular',name),actual=await readFile(actualPath,'utf8');
  const suffix='//# sourceMappingURL=index.js.map';
  expect(content+suffix,'Angular exact reconstruction of only compiler-removed terminal map comment').toBe(actual);
  const distMap=JSON.parse(await readFile(actualPath+'.map','utf8'));
  for(let j=0;j<distMap.sources.length;j++){
   const source=path.resolve(path.dirname(actualPath),distMap.sources[j]),original=await readFile(source,'utf8');
   expect(distMap.sourcesContent[j],'Angular nested dist-map original input '+source).toBe(original);
   inputs.push({source,sha256:sha(original)});
  }
  inputs.push({source:actualPath,sha256:sha(actual),reconstructionSuffix:suffix});
 }
 if(inputs.length){row.exactNestedDist=true;row.sourceInputs=inputs;await info.attach(row.name+'-angular-map',{body:JSON.stringify(map),contentType:'application/json'});}
 return;
}if(!r.url().includes('/packages/')||!r.url().includes('/dist/'))return;const u=new URL(r.url());const response=await page.request.get('/__i3_transform?id='+encodeURIComponent(u.pathname+u.search));expect(response.headers()['content-type']).toContain('application/json');const transformed=await response.json();expect(transformed.error).toBeUndefined();expect(Buffer.from(transformed.code).equals(bytes),'complete consumed response equals same-session transform + map suffix').toBe(true);await info.attach(row.name+'-transform',{body:JSON.stringify(transformed,null,2),contentType:'application/json'});row.exactTransform=true;const dist=u.pathname.slice(u.pathname.indexOf('/workspace/'));const inputs=[];for(let i=0;i<transformed.map.sources.length;i++){const name=transformed.map.sources[i],content=transformed.map.sourcesContent[i];if(content==null)continue;const source=path.resolve(path.dirname(dist),transformed.map.sourceRoot||'',name);expect(source.startsWith(S+'/')).toBe(true);const actual=await readFile(source,'utf8');expect(content,'full original source '+source).toBe(actual);inputs.push({source,sha256:sha(actual)});}row.sourceInputs=inputs;}catch(error){row.error=String(error);}})());};
 page.on('response',listener);
 return async()=>{page.off('response',listener);await Promise.all(pending);await info.attach('consumed-responses',{body:JSON.stringify(records,null,2),contentType:'application/json'});expect(records.filter(r=>r.error)).toEqual([]);expect(records.filter(r=>r.exactTransform||r.exactNestedDist).length).toBeGreaterThanOrEqual(1);};
}
