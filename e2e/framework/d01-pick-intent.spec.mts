import {test,expect,framework,profile,openApp,toolbarButton,chooseAction,pick,clipboard,toast} from './fixtures.mts';
import {observeActualApi} from './actual-api.mts';
import {expandContextReferences} from './compact-context.mts';
import {observeResponses} from './response-observer.mjs';
import type {Page} from '@playwright/test';
const editor=(p:Page)=>p.getByRole('dialog',{name:'Add comment',exact:true});
const finish=(p:Page)=>toolbarButton(p,'copyPrompt');
const writes=(p:Page)=>p.evaluate(()=>structuredClone((window as any).intentWrites));
const events=(p:Page)=>p.evaluate(()=>structuredClone((window as any).intentEvents));
async function settled(p:Page){await expect.poll(async()=>(await writes(p)).every((r:any)=>r.settled)).toBe(true);}
async function release(p:Page,i:number,ok:boolean){await p.evaluate(async([index,success])=>(window as any).intentRelease(index,success),[i,ok] as [number,boolean]);}
async function accept(p:Page,text:string){await expect(editor(p).getByRole('textbox')).toBeFocused();await editor(p).getByRole('textbox').fill(text);await editor(p).getByRole('button',{name:'Accept',exact:true}).click();await expect(editor(p)).not.toBeVisible();}
const location=(c:any)=>c.filePath+(c.line==null?'':':'+c.line+(c.column==null?'':':'+c.column));
function expected(items:any[]){return items.map((a,i)=>{const c=a.context,lines=[`#${i+1} ${a.comment}`,'target: '+c.selector];if(c.filePath)lines.push('source: '+location(c));if(c.componentStack.length)lines.push('via: '+c.componentStack.slice(0,3).map((x:any)=>x.name+(x.filePath?'@'+location(x):'')).join(' > '));else if(c.componentName)lines.push('via: '+c.componentName);let html=c.html;if(framework==='react')html=html.replace(/\sdata-react(?:root|id)(?:="[^"]*")?/gi,'');if(framework==='vue')html=html.replace(/\sdata-v-[a-f0-9]+(?:="[^"]*")?/gi,'');if(framework==='angular')html=html.replace(/\s_ng(?:host|content)-[a-z0-9-]+(?:="[^"]*")?/gi,'');if(framework==='svelte')html=html.replace(/\ssvelte-[a-z0-9]+(?:="[^"]*")?/gi,'');if(framework==='solid')html=html.replace(/\sdata-point-grab-(?:source|component)(?:="[^"]*")?/gi,'').replace(/\sdata-hk(?:="[^"]*")?/gi,'');const preview=html.split('\n').slice(0,20).join('\n').slice(0,800);if(preview)lines.push(preview);if(preview.length<html.length)lines.push('[HTML omitted]');return lines.join('\n');}).join('\n\n');}
let posts:any[]=[],prior=new Set<string>();
let stopObservation:ReturnType<typeof observeResponses>;
test.beforeEach(async({page,mcp})=>{posts=[];prior=new Set((await mcp.history()).entries.map(x=>x.id));stopObservation=observeResponses(page,async r=>{posts.push({url:r.url(),status:r.status(),request:r.request().postDataJSON(),response:await r.json()});},request=>request.method()==='POST');await page.addInitScript(()=>{const w=window as any;w.intentWrites=[];w.intentEvents=[];w.intentHold=false;const gates=new Map();const real=navigator.clipboard.writeText.bind(navigator.clipboard);window.addEventListener('point-grab:capture-session',(e:any)=>w.intentEvents.push(JSON.parse(JSON.stringify({...e.detail,active:document.querySelector('[data-point-grab-btn="selection"]')?.classList.contains('point-grab-btn-active')},(k,v)=>k==='element'?undefined:v))));navigator.clipboard.writeText=async text=>{const row:any={text,settled:false,index:w.intentWrites.length};w.intentWrites.push(row);try{if(w.intentHold)await new Promise<void>((resolve,reject)=>gates.set(row.index,{resolve,reject}));await real(text);row.ok=true;}catch(e){row.ok=false;throw e;}finally{row.settled=true;}};w.intentRelease=async(i:number,ok:boolean)=>{const gate=gates.get(i);if(!gate)throw Error('No admitted gate '+i);gates.delete(i);if(ok)gate.resolve();else gate.reject(new DOMException('I3 pending-pick deliberate denial','NotAllowedError'));while(!w.intentWrites[i].settled)await new Promise(r=>setTimeout(r,5));};});const observed=test.info().title.includes('dispose')?await observeActualApi(page,framework,test.info()):null;await openApp(page);await observed?.();await toolbarButton(page,'selection').click();await pick(page,profile.target(page));await accept(page,'Original retained Ω');await settled(page);expect(posts).toHaveLength(0);});
test.afterEach(async({page,mcp})=>{await stopObservation();const disk=await mcp.history(),rows=disk.entries.filter(x=>!prior.has(x.id));for(const [name,value] of Object.entries({writes:await writes(page),events:await events(page),actual:await clipboard(page),posts,disk,newRows:rows}))await test.info().attach('complete-'+name,{body:JSON.stringify(value,null,2),contentType:'application/json'});for(const row of rows){const tool=await mcp.client.callTool({name:'point_grab_get',arguments:{id:row.id}});await test.info().attach('complete-tool-'+row.id,{body:JSON.stringify(tool,null,2),contentType:'application/json'});const value=JSON.parse((tool.content as any[]).find(x=>x.type==='text').text);expect(value.snippet).toBe(row.snippet);expect(value.context.html).toBe(row.context.html);expect(value.context.componentStack).toEqual(row.context.componentStack);}});
for(const older of ['Element','HTML','Styles','history'])for(const outcome of ['success','denial'])for(const operation of ['Accept','edit','survivor-delete','sole-delete','End','alias']){
 test(`${older} ${outcome} then ${operation} dispose before deferred dispatch`,async({page,mcp})=>{
  if(operation==='survivor-delete'){await pick(page,profile.target(page));await accept(page,'Survivor second 😀');await settled(page);}
  if(older==='history'){
   await chooseAction(page,'Copy Element');await settled(page);await expect.poll(()=>posts.length).toBe(1);
  }
  const apiState=await page.evaluate(()=>{const w=window as any;w.__i3Hooks=[];w.__i3ActualApi.registerPlugin({name:'i3-observe-disposal',hooks:{onCopySuccess:(snippet:any,context:any,comment:any)=>w.__i3Hooks.push(JSON.parse(JSON.stringify({snippet,context,comment},(k,v)=>k==='element'?undefined:v)))}});return w.__i3ActualApi.getHistory();});
  const beforePosts=posts.length,start=(await writes(page)).length,original=await clipboard(page);
  await page.evaluate(()=>(window as any).intentHold=true);
  if(older==='history'){await toolbarButton(page,'history').click();await page.getByRole('dialog',{name:'Inspection history',exact:true}).locator('.point-grab-history-item').first().click();}
  else await chooseAction(page,'Copy '+older);
  await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  if(operation==='End')await finish(page).click();
  else if(operation==='alias')await toolbarButton(page,'selection').click();
  else if(operation==='Accept'){await pick(page,profile.target(page));await accept(page,'Deferred new 😀');}
  else {await page.locator('[data-point-grab-marker="1"]').click();if(operation==='edit')await accept(page,'Deferred edited Ω');else await editor(page).getByRole('button',{name:'Delete',exact:true}).click();}
  expect((await writes(page)).length).toBe(start+1);
  const before=await events(page);
  await page.evaluate(()=>(window as any).__i3ActualApi.dispose());
  await release(page,start,outcome==='success');await settled(page);await page.waitForTimeout(150);
  const all=await writes(page);expect(all).toHaveLength(start+1);expect(all.at(-1).ok).toBe(outcome==='success');
  expect(await clipboard(page)).toBe(outcome==='success'?all[start].text:original);
  expect(await events(page)).toEqual(before);expect(before.some((e:any)=>e.action==='ended')).toBe(false);
  expect(await page.evaluate(()=>(window as any).__i3Hooks)).toEqual([]);
  expect(await page.evaluate(()=>(window as any).__i3ActualApi.getHistory())).toEqual(apiState);
  await stopObservation.drain();expect(posts).toHaveLength(beforePosts);expect((await mcp.history()).entries.filter(x=>!prior.has(x.id))).toHaveLength(beforePosts);
  await expect(page.locator('[id^="__point-grab-"]')).toHaveCount(0);
  await test.info().attach('deferred-disposal-state',{body:JSON.stringify({older,outcome,operation,before,apiState,all,actual:await clipboard(page),hooks:await page.evaluate(()=>(window as any).__i3Hooks)},null,2),contentType:'application/json'});
 });
}
for(const format of ['Element','HTML','Styles'])for(const phase of ['idle','working','wait-success','wait-denial']){
 test(`${format} stale natural pick after dispose during ${phase}: no deferred or late side effects`,async({page,mcp})=>{
  const start=(await writes(page)).length,original=await clipboard(page);
  await page.evaluate(()=>(window as any).intentHold=true);
  if(phase.startsWith('wait')){await chooseAction(page,'Copy Styles');await expect.poll(async()=>(await writes(page)).length).toBe(start+1);}
  await chooseAction(page,'Clear History');await chooseAction(page,'Copy '+format);
  if(phase!=='idle')await finish(page).click();
  if(phase==='working')await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  const locked=await writes(page),before=await events(page);
  await page.evaluate(()=>(window as any).__i3ActualApi.dispose());
  await expect(page.locator('#__point-grab-toolbar__')).toHaveCount(0);
  // A genuine ordinary target hover/click after teardown cannot invoke the stale intent.
  await profile.target(page).hover();await profile.target(page).click();
  expect(await writes(page)).toEqual(locked);
  if(phase!=='idle')await release(page,start,phase!=='wait-denial');
  await settled(page);await page.waitForTimeout(150);
  expect((await writes(page)).length).toBe(locked.length);expect(await events(page)).toEqual(before);
  expect(await clipboard(page)).toBe(phase==='wait-success'?locked[start].text:original);
  expect(await page.evaluate(()=>(window as any).__i3ActualApi.getHistory())).toEqual([]);
  await expect(page.locator('[id^="__point-grab-"]')).toHaveCount(0);
  await stopObservation.drain();expect(posts).toHaveLength(0);expect((await mcp.history()).entries.filter(x=>!prior.has(x.id))).toEqual([]);
  await page.screenshot({path:test.info().outputPath('disposed-all-settled.png')});
 });
}
for(const format of ['Element','HTML','Styles'])for(const phase of ['working','wait-success','wait-denial'])for(const mutation of ['survivor-delete','sole-delete']){
 test(`${format} natural callback during ${phase} ${mutation} lock cannot admit I/O`,async({page,mcp})=>{
  if(mutation==='survivor-delete'){await pick(page,profile.target(page));await accept(page,'Natural callback survivor 😀');await settled(page);}
  const original=(await events(page)).at(-1).annotations,start=(await writes(page)).length;
  await page.evaluate(()=>(window as any).intentHold=true);
  if(phase!=='working'){await chooseAction(page,'Copy Styles');await expect.poll(async()=>(await writes(page)).length).toBe(start+1);}
  await chooseAction(page,'Clear History');await chooseAction(page,'Copy '+format);
  expect((await writes(page)).length).toBe(start+(phase==='working'?0:1));
  await page.locator('[data-point-grab-marker="1"]').click();await expect(editor(page).getByRole('textbox')).toBeFocused();
  await expect(editor(page).getByRole('textbox')).toHaveValue('Original retained Ω');
  await editor(page).getByRole('button',{name:'Delete',exact:true}).click();
  await expect(editor(page)).not.toBeVisible();
  if(phase==='working')await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  else expect((await writes(page)).length).toBe(start+1);
  const locked=await writes(page),snapshot=original.slice(1),before=await events(page);
  expect(locked.at(-1).settled).toBe(false);expect(before.at(-1).annotations).toEqual(snapshot);
  // Delete preserves the existing explicit intent; invoke only through the real picker.
  await pick(page,profile.target(page));await expect(toast(page)).toContainText('Capture copy in progress');
  expect(await writes(page)).toEqual(locked);expect(await events(page)).toEqual(before);
  await expect(editor(page)).not.toBeVisible();
  expect(posts).toHaveLength(0);await page.screenshot({path:test.info().outputPath('delete-natural-callback-rejected.png')});
  if(phase!=='working'){await release(page,start,phase==='wait-success');await expect.poll(async()=>(await writes(page)).length).toBe(start+2);}
  await page.evaluate(()=>(window as any).intentHold=false);await release(page,phase==='working'?start:start+1,true);await settled(page);
  const want=expected(snapshot);expect(expandContextReferences(await clipboard(page))).toBe(want);
  await test.info().attach('independent-expected',{body:want,contentType:'text/plain'});
  const all=await writes(page);expect(all).toHaveLength(start+(phase==='working'?1:2));expect(all.at(-1).ok).toBe(true);
  if(phase!=='working')expect(all[start].ok).toBe(phase==='wait-success');
  const e=await events(page),initial=mutation==='survivor-delete'?['accepted','accepted']:['accepted'];
  expect(e.map((x:any)=>x.action)).toEqual([...initial,'updated']);expect(e.at(-1).annotationCount).toBe(snapshot.length);expect(e.at(-1).annotations).toEqual(snapshot);
  await expect(page.locator('[data-point-grab-marker]')).toHaveCount(snapshot.length);
  await stopObservation.drain();expect(posts).toHaveLength(0);expect((await mcp.history()).entries.filter(x=>!prior.has(x.id))).toEqual([]);
  await page.screenshot({path:test.info().outputPath('delete-natural-callback-all-settled.png')});
 });
}
for(const format of ['Element','HTML','Styles'])for(const phase of ['working','wait-success','wait-denial']){
 test(`${format} natural callback during ${phase} Finish lock cannot admit I/O`,async({page,mcp})=>{
  const original=(await events(page)).at(-1).annotations,start=(await writes(page)).length;
  await page.evaluate(()=>(window as any).intentHold=true);
  if(phase!=='working'){
   // A real earlier explicit write is admitted before capture requests its lock.
   await chooseAction(page,'Copy Styles');
   await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  }
  await chooseAction(page,'Clear History');
  await chooseAction(page,'Copy '+format);
  const admitted=start+(phase==='working'?0:1);
  expect((await writes(page)).length).toBe(admitted);
  await finish(page).click();
  if(phase==='working')await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  else expect((await writes(page)).length).toBe(start+1);
  const locked=await writes(page);
  expect(locked.at(-1).settled).toBe(false);
  // Ordinary pointer invokes the EXISTING pending action through the genuine picker.
  await pick(page,profile.target(page));
  await expect(toast(page)).toContainText('Capture copy in progress');
  expect(await writes(page)).toEqual(locked);
  await expect(editor(page)).not.toBeVisible();
  await page.screenshot({path:test.info().outputPath('natural-callback-rejected.png')});
  if(phase!=='working'){
   await release(page,start,phase==='wait-success');
   await expect.poll(async()=>(await writes(page)).length).toBe(start+2);
  }
  await page.evaluate(()=>(window as any).intentHold=false);
  await release(page,phase==='working'?start:start+1,true);
  await settled(page);
  expect(expandContextReferences(await clipboard(page))).toBe(expected(original));
  expect((await writes(page)).length).toBe(start+(phase==='working'?1:2));
  const e=await events(page);expect(e.map((x:any)=>x.action)).toEqual(['accepted','ended']);expect(e.map((x:any)=>x.annotationCount)).toEqual([1,1]);expect(e.at(-1).active).toBe(false);
  await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(1);
  await stopObservation.drain();expect(posts).toHaveLength(1);
  await page.screenshot({path:test.info().outputPath('natural-callback-final.png')});
 });
}
for(const format of ['Element','HTML','Styles']){
 test(`${format} pending pick intent without I/O cannot stall retained End`,async({page,mcp})=>{const original=(await events(page)).at(-1).annotations;const count=(await writes(page)).length;await chooseAction(page,'Clear History');await chooseAction(page,'Copy '+format);expect((await writes(page)).length).toBe(count);await finish(page).click();await expect(finish(page)).not.toBeVisible();await settled(page);expect((await writes(page)).length).toBe(count+1);expect(expandContextReferences(await clipboard(page))).toBe(expected(original));const e=await events(page);expect(e.map((x:any)=>x.action)).toEqual(['accepted','ended']);expect(e.at(-1).active).toBe(false);await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(1);await page.screenshot({path:test.info().outputPath('intent-not-IO-complete.png')});});
 for(const older of ['success','denial'])for(const operation of ['End','Accept','sole-delete','edit','survivor-delete','alias'])test(`${format} actual pending-pick callback admitted ${older} before ${operation}: all-settled native clipboard and no-target reverse guards`,async({page,mcp})=>{
 // Persist upstream before exposing the browser response: disk and response observers
 // are independent clocks. Keep this real delayed-response control on the CI-failing row.
 let deliverResponse:(()=>void)|undefined;
 if(format==='Styles'&&older==='success'&&operation==='alias'){
  const delivery=new Promise<void>(resolve=>{deliverResponse=resolve;});
  await page.route('http://localhost:3456/inspect',async route=>{
   const response=await route.fetch({url:mcp.inspectUrl});
   await delivery;
   await route.fulfill({response});
  });
 }
 if(operation==='survivor-delete'){await pick(page,profile.target(page));await accept(page,'Second callback survivor 😀');await settled(page);}
 const original=(await events(page)).at(-1).annotations,start=(await writes(page)).length,ending=operation==='End'||operation==='alias';await chooseAction(page,'Clear History');await chooseAction(page,'Copy '+format);expect((await writes(page)).length).toBe(start);await page.evaluate(()=>(window as any).intentHold=true);await pick(page,profile.target(page));await expect.poll(async()=>(await writes(page)).length).toBe(start+1);expect((await writes(page))[start].settled).toBe(false);
 if(operation==='End')await finish(page).click();else if(operation==='alias')await toolbarButton(page,'selection').click();else if(operation==='Accept'){await chooseAction(page,'Add Comment');await accept(page,'New callback context 😀');}else{await page.locator('[data-point-grab-marker="1"]').click();if(operation==='edit')await accept(page,'Edited callback Ω');else await editor(page).getByRole('button',{name:'Delete',exact:true}).click();}
 expect((await writes(page)).length).toBe(start+1);await chooseAction(page,'Clear History');for(const f of ['Element','HTML','Styles']){await chooseAction(page,'Copy '+f);await expect(toast(page)).toContainText(/wait|progress|copying|finishing/i);expect((await writes(page)).length).toBe(start+1);}
 await release(page,start,older==='success');await expect.poll(async()=>(await writes(page)).length).toBe(start+2);await page.screenshot({path:test.info().outputPath('capture-after-callback-pending.png')});await page.evaluate(()=>(window as any).intentHold=false);await release(page,start+1,true);await settled(page);const annotations=ending?original:operation==='edit'?[{...original[0],comment:'Edited callback Ω'}]:operation==='survivor-delete'?original.slice(1):operation==='sole-delete'?[]:[...original,{...original[0],comment:'New callback context 😀'}];expect((await events(page)).at(-1).annotations).toEqual(annotations);const want=expected(annotations);expect(expandContextReferences(await clipboard(page))).toBe(want);await test.info().attach('independent-expected',{body:want,contentType:'text/plain'});const expectedPosts=(older==='success'&&format!=='Styles'?1:0)+(ending?1:0);await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(expectedPosts);deliverResponse?.();await expect.poll(()=>posts.length).toBe(expectedPosts);await stopObservation.drain();expect(posts).toHaveLength(expectedPosts);const all=await writes(page);expect(all).toHaveLength(start+2);expect(all.every((r:any)=>r.settled)).toBe(true);expect(all[start].ok).toBe(older==='success');const e=await events(page),initialActions=original.length===2?['accepted','accepted']:['accepted'],initialCounts=original.length===2?[1,2]:[1];expect(e.map((x:any)=>x.action)).toEqual([...initialActions,ending?'ended':operation==='Accept'?'accepted':'updated']);expect(e.map((x:any)=>x.annotationCount)).toEqual([...initialCounts,annotations.length]);if(ending)expect(e.at(-1).active).toBe(false);await page.screenshot({path:test.info().outputPath('callback-all-settled.png')});
 });
}
for(const older of ['Element','HTML','Styles','history'])for(const outcome of ['success','denial'])for(const entry of ['End','alias']){
 test(`${older} ${outcome} rapid ${entry} duplicate controls and event reentry dispose-safe`,async({page,mcp})=>{
  if(older==='history'){await chooseAction(page,'Copy Element');await settled(page);await expect.poll(()=>posts.length).toBe(1);}
  const original=(await events(page)).at(-1).annotations,beforePosts=posts.length,start=(await writes(page)).length;
  await page.evaluate(()=>{const w=window as any;w.__rapidHooks=[];w.__i3ActualApi.registerPlugin({name:'i3-rapid-reentry',hooks:{onCopySuccess:(text:any,context:any,comment:any)=>{w.__rapidHooks.push(JSON.parse(JSON.stringify({text,context,comment},(k,v)=>k==='element'?undefined:v)));w.__i3ActualApi.deactivate();w.__i3ActualApi.activate();}}});w.intentHold=true;});
  if(older==='history'){await toolbarButton(page,'history').click();await page.getByRole('dialog',{name:'Inspection history',exact:true}).locator('.point-grab-history-item').first().click();}else await chooseAction(page,'Copy '+older);
  await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  await (entry==='End'?finish(page):toolbarButton(page,'selection')).click();
  await toolbarButton(page,'selection').click();await toolbarButton(page,'selection').press('Enter');
  await finish(page).press('Enter');expect((await writes(page)).length).toBe(start+1);
  expect((await events(page)).some((e:any)=>e.action==='ended')).toBe(false);
  await release(page,start,outcome==='success');await expect.poll(async()=>(await writes(page)).length).toBe(start+2);
  await toolbarButton(page,'selection').click();await toolbarButton(page,'selection').press('Space');
  expect((await writes(page)).length).toBe(start+2);await page.screenshot({path:test.info().outputPath('rapid-pending.png')});
  await page.evaluate(()=>(window as any).intentHold=false);await release(page,start+1,true);await settled(page);
  await expect.poll(async()=>(await events(page)).filter((e:any)=>e.action==='ended').length).toBe(1);
  expect(expandContextReferences(await clipboard(page))).toBe(expected(original));
  expect((await events(page)).at(-1).active).toBe(false);expect(await page.evaluate(()=>(window as any).__i3ActualApi.isActive())).toBe(false);
  const expectedPosts=beforePosts+1+(outcome==='success'&&['Element','HTML'].includes(older)?1:0);
  await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(expectedPosts);await expect.poll(()=>posts.length).toBe(expectedPosts);await stopObservation.drain();expect(posts).toHaveLength(expectedPosts);
  const hooks=await page.evaluate(()=>(window as any).__rapidHooks);expect(hooks.filter((h:any)=>h.comment==='Original retained Ω')).toHaveLength(1);
  expect((await writes(page)).length).toBe(start+2);await expect(page.locator('[data-point-grab-marker]')).toHaveCount(0);
  await test.info().attach('rapid-reentry-hooks',{body:JSON.stringify(hooks,null,2),contentType:'application/json'});
 });
}
for(const entry of ['End','alias'])for(const finalOutcome of ['success','denial-retry']){
 test(`multiple mixed admitted writes preceding Accept rapid ${entry} ${finalOutcome} actual event hook reentry dispose-safe`,async({page,mcp})=>{
  await chooseAction(page,'Copy Element');await settled(page);await expect.poll(()=>posts.length).toBe(1);
  const original=(await events(page)).at(-1).annotations,start=(await writes(page)).length;
  await page.evaluate(()=>{const w=window as any;w.__mixedHooks=[];w.__mixedReentry=[];w.__i3ActualApi.registerPlugin({name:'i3-mixed-reentry',hooks:{onCopySuccess:(text:any,context:any,comment:any)=>{w.__mixedHooks.push(JSON.parse(JSON.stringify({text,context,comment},(k,v)=>k==='element'?undefined:v)));w.__i3ActualApi.deactivate();w.__i3ActualApi.activate();}}});window.addEventListener('point-grab:capture-session',(e:any)=>{if(e.detail.action==='accepted'&&e.detail.annotationCount===2){w.__mixedReentry.push({action:e.detail.action,count:e.detail.annotationCount,writes:w.intentWrites.length});w.__i3ActualApi.deactivate();w.__i3ActualApi.activate();}});w.intentHold=true;});
  await chooseAction(page,'Copy HTML');await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
  await toolbarButton(page,'history').click();await page.getByRole('dialog',{name:'Inspection history',exact:true}).locator('.point-grab-history-item').first().click();await expect.poll(async()=>(await writes(page)).length).toBe(start+2);
  await chooseAction(page,'Copy Styles');await expect.poll(async()=>(await writes(page)).length).toBe(start+3);
  await chooseAction(page,'Add Comment');await accept(page,'Mixed queued second 😀\nComplete second line Ω');
  expect((await writes(page)).length).toBe(start+3);expect(await page.evaluate(()=>(window as any).__mixedReentry)).toEqual([{action:'accepted',count:2,writes:start+3}]);
  const snapshot=(await events(page)).at(-1).annotations;expect(snapshot).toEqual([...original,{...original[0],comment:'Mixed queued second 😀\nComplete second line Ω'}]);
  await (entry==='End'?finish(page):toolbarButton(page,'selection')).click();
  await toolbarButton(page,'selection').click();await toolbarButton(page,'selection').press('Enter');await finish(page).press('Enter');
  expect((await writes(page)).length).toBe(start+3);expect((await events(page)).some((e:any)=>e.action==='ended')).toBe(false);
  for(const f of ['Element','HTML','Styles']){await chooseAction(page,'Copy '+f);await expect(toast(page)).toContainText('Capture copy in progress');expect((await writes(page)).length).toBe(start+3);}
  // Latest success is insufficient; an older denial and an older history success must both settle.
  await release(page,start+2,true);expect((await writes(page)).length).toBe(start+3);
  await release(page,start,false);expect((await writes(page)).length).toBe(start+3);
  await release(page,start+1,true);await expect.poll(async()=>(await writes(page)).length).toBe(start+4);
  expect(expandContextReferences((await writes(page))[start+3].text)).toBe(expected(snapshot));
  await toolbarButton(page,'selection').click();expect((await writes(page)).length).toBe(start+4);
  await release(page,start+3,true);await expect.poll(async()=>(await writes(page)).length).toBe(start+5);
  // Prior capture success cannot end Finish or emit its survivor hooks.
  expect(await page.evaluate(()=>(window as any).__mixedHooks)).toEqual([]);expect((await events(page)).some((e:any)=>e.action==='ended')).toBe(false);
  await page.screenshot({path:test.info().outputPath('mixed-rapid-final-pending.png')});
  if(finalOutcome==='denial-retry'){
   await release(page,start+4,false);await settled(page);await expect(toast(page)).toContainText(/failed|denied/i);
   expect((await events(page)).some((e:any)=>e.action==='ended')).toBe(false);await expect(page.locator('[data-point-grab-marker]')).toHaveCount(2);
   expect(await page.evaluate(()=>(window as any).__mixedHooks)).toEqual([]);expect(expandContextReferences(await clipboard(page))).toBe(expected(snapshot));
   await page.screenshot({path:test.info().outputPath('mixed-rapid-denied.png')});
   await finish(page).click();await expect.poll(async()=>(await writes(page)).length).toBe(start+6);
  }
  await page.evaluate(()=>(window as any).intentHold=false);await release(page,start+(finalOutcome==='success'?4:5),true);await settled(page);
  expect(expandContextReferences(await clipboard(page))).toBe(expected(snapshot));await test.info().attach('independent-expected',{body:expected(snapshot),contentType:'text/plain'});
  const all=await writes(page);expect(all).toHaveLength(start+(finalOutcome==='success'?5:6));expect(all[start].ok).toBe(false);expect(all[start+1].ok).toBe(true);expect(all[start+2].ok).toBe(true);
  const e=await events(page);expect(e.map((x:any)=>x.action)).toEqual(['accepted','accepted','ended']);expect(e.map((x:any)=>x.annotationCount)).toEqual([1,2,2]);expect(e.at(-1).annotations).toEqual(snapshot);expect(e.at(-1).active).toBe(false);
  const hooks=await page.evaluate(()=>(window as any).__mixedHooks);expect(hooks).toHaveLength(2);expect(hooks.map((h:any)=>h.comment)).toEqual(snapshot.map((a:any)=>a.comment));expect(hooks.map((h:any)=>h.context)).toEqual(snapshot.map((a:any)=>a.context));
  expect(await page.evaluate(()=>(window as any).__i3ActualApi.isActive())).toBe(false);await expect(page.locator('[data-point-grab-marker]')).toHaveCount(0);
  await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(3);await stopObservation.drain();expect(posts).toHaveLength(3);
  await test.info().attach('mixed-reentry-hooks',{body:JSON.stringify(hooks,null,2),contentType:'application/json'});await test.info().attach('mixed-reentry-event',{body:JSON.stringify(await page.evaluate(()=>(window as any).__mixedReentry),null,2),contentType:'application/json'});
  await page.screenshot({path:test.info().outputPath('mixed-rapid-complete.png')});
 });
}
for(const size of [{width:1000,height:700},{width:360,height:800},{width:390,height:844}])for(const draft of ['new','edit']){
 test(`original draft interruption ${size.width} ${draft}: Actions History Freeze End retain exact originals dispose-safe`,async({page,mcp})=>{
  await page.setViewportSize(size);const initial=(await events(page)).at(-1).annotations;let snapshot=initial;
  for(const [i,interrupt] of ['actions','history','freeze'].entries()){
   if(draft==='edit'){await profile.target(page).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.locator('[data-point-grab-marker="1"]').click();}
   else await chooseAction(page,'Add Comment');
   const field=editor(page).getByRole('textbox');await expect(field).toBeFocused();await expect(field).toHaveValue(draft==='edit'?'Original retained Ω':'');
   await field.fill('UNACCEPTED '+interrupt+' '+draft);const before=await writes(page),actual=await clipboard(page),beforeEvents=await events(page);
   await toolbarButton(page,interrupt).click();await expect(editor(page)).not.toBeVisible();expect(await writes(page)).toEqual(before);expect(await clipboard(page)).toBe(actual);expect(await events(page)).toEqual(beforeEvents);expect(posts).toHaveLength(0);
   await page.screenshot({path:test.info().outputPath('interrupted-'+interrupt+'.png')});
   if(interrupt==='freeze')await toolbarButton(page,'freeze').click();else await page.keyboard.press('Escape');
   // Cleared edit identity: Add Comment must append a blank draft, never replace marker1.
   await chooseAction(page,'Add Comment');await expect(editor(page).getByRole('textbox')).toBeFocused();await expect(editor(page).getByRole('textbox')).toHaveValue('');
   const text=`After ${interrupt} ${draft} Ω\nComplete preserved instruction ${i}`;await accept(page,text);await settled(page);
   snapshot=[...snapshot,{...initial[0],comment:text}];expect((await events(page)).at(-1).annotations).toEqual(snapshot);expect(expandContextReferences(await clipboard(page))).toBe(expected(snapshot));
  }
  if(draft==='edit')await page.locator('[data-point-grab-marker="1"]').click();else await chooseAction(page,'Add Comment');
  await expect(editor(page).getByRole('textbox')).toBeFocused();await editor(page).getByRole('textbox').fill('UNACCEPTED End '+draft);
  await finish(page).click();await settled(page);await expect(editor(page)).not.toBeVisible();expect(expandContextReferences(await clipboard(page))).toBe(expected(snapshot));await test.info().attach('independent-expected',{body:expected(snapshot),contentType:'text/plain'});
  const e=await events(page);expect(e.map((x:any)=>x.action)).toEqual(['accepted','accepted','accepted','accepted','ended']);expect(e.at(-1).annotations).toEqual(snapshot);expect(e.at(-1).active).toBe(false);await expect(page.locator('[data-point-grab-marker]')).toHaveCount(0);
  await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(4);await stopObservation.drain();expect(posts).toHaveLength(4);await page.screenshot({path:test.info().outputPath('interruptions-final-complete.png')});
 });
}
for(const state of ['pending-rejection','history-denial']){
 test(`truthful feedback ${state}: no success receipt before real recovery`,async({page,mcp})=>{
  const original=(await events(page)).at(-1).annotations;
  if(state==='history-denial'){await chooseAction(page,'Copy Element');await settled(page);await expect.poll(()=>posts.length).toBe(1);}
  const start=(await writes(page)).length,previous=await clipboard(page);
  await page.evaluate(()=>(window as any).intentHold=true);
  if(state==='pending-rejection'){
   await chooseAction(page,'Clear History');await chooseAction(page,'Copy Element');
   await page.locator('[data-point-grab-marker="1"]').click();await expect(editor(page).getByRole('textbox')).toBeFocused();
   await editor(page).getByRole('button',{name:'Delete',exact:true}).click();
   await expect.poll(async()=>(await writes(page)).length).toBe(start+1);
   await pick(page,profile.target(page));await expect(toast(page)).toContainText('Capture copy in progress');
  }else{
   await toolbarButton(page,'history').click();await page.getByRole('dialog',{name:'Inspection history',exact:true}).locator('.point-grab-history-item').first().click();
   await expect.poll(async()=>(await writes(page)).length).toBe(start+1);await release(page,start,false);
   await expect(toast(page)).toContainText('Failed to copy to clipboard');
  }
  expect(await clipboard(page)).toBe(previous);expect((await writes(page)).length).toBe(start+1);
  await page.waitForTimeout(300);await page.screenshot({path:test.info().outputPath('factual-feedback-before-recovery.png')});
  await test.info().attach('factual-feedback-state',{body:JSON.stringify({state,start,previous,actual:await clipboard(page),writes:await writes(page),events:await events(page),toast:await page.locator('#__point-grab-toast__').evaluate(e=>({html:e.outerHTML,text:e.textContent,opacity:getComputedStyle(e).opacity,icons:e.querySelectorAll('.point-grab-toast-icon').length}))},null,2),contentType:'application/json'});
  // The success-check is a clipboard receipt, not neutral pending/failure feedback.
  await expect.soft(page.locator('#__point-grab-toast__ .point-grab-toast-icon')).toHaveCount(0,{timeout:500});
  await page.evaluate(()=>(window as any).intentHold=false);
  if(state==='pending-rejection'){await release(page,start,true);await settled(page);expect(await clipboard(page)).toBe('');expect(posts).toHaveLength(0);}
  else {
   await toolbarButton(page,'history').click();await page.getByRole('dialog',{name:'Inspection history',exact:true}).locator('.point-grab-history-item').first().click();
   await settled(page);expect(await clipboard(page)).toBe(previous);expect((await writes(page)).length).toBe(start+2);expect(posts).toHaveLength(1);
   await finish(page).click();await settled(page);expect(expandContextReferences(await clipboard(page))).toBe(expected(original));
   await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(2);
  }
  await page.screenshot({path:test.info().outputPath('factual-feedback-real-recovery.png')});
 });
}
for(const mode of ['deactivate','toggle','hideToolbar','setOptions','pluginOptions','toggleShortcut']){
 test(`public API ${mode} suspends original draft, exact resume and dispose invariant`,async({page,mcp})=>{
  const original=(await events(page)).at(-1).annotations,start=(await writes(page)).length,before=await events(page),actual=await clipboard(page);
  await page.locator('[data-point-grab-marker="1"]').click();await expect(editor(page).getByRole('textbox')).toBeFocused();await editor(page).getByRole('textbox').fill('Discard API draft');
  if(mode==='toggleShortcut'){
   await editor(page).getByRole('button',{name:'Cancel',exact:true}).click();
   await page.evaluate(()=>(window as any).__i3ActualApi.setOptions({activationMode:'toggle',activationKey:'Ctrl+Shift+g'}));await page.keyboard.press('Control+Shift+g');
  }else await page.evaluate(mode=>{const api=(window as any).__i3ActualApi;if(mode==='setOptions')api.setOptions({enabled:false});else if(mode==='pluginOptions')api.registerPlugin({name:'i3-disable',options:{enabled:false}});else api[mode]();},mode);
  expect(await page.evaluate(()=>(window as any).__i3ActualApi.isActive())).toBe(false);await expect(editor(page)).not.toBeVisible();await expect(page.locator('[data-point-grab-marker="1"]')).not.toBeVisible();
  expect(await clipboard(page)).toBe(actual);expect(await events(page)).toEqual(before);expect((await writes(page)).length).toBe(start);expect(posts).toHaveLength(0);
  await page.evaluate(()=>{const api=(window as any).__i3ActualApi;api.setOptions({enabled:true});api.showToolbar();api.activate();});
  await page.locator('[data-point-grab-marker="1"]').click();await expect(editor(page).getByRole('textbox')).toBeFocused();await expect(editor(page).getByRole('textbox')).toHaveValue('Original retained Ω');await editor(page).getByRole('button',{name:'Cancel',exact:true}).click();
  await finish(page).click();await settled(page);await expect.poll(async()=>(await events(page)).filter((e:any)=>e.action==='ended').length).toBe(1);expect(expandContextReferences(await clipboard(page))).toBe(expected(original));await expect.poll(async()=>(await mcp.history()).entries.filter(x=>!prior.has(x.id)).length).toBe(1);
  await page.evaluate(()=>{const api=(window as any).__i3ActualApi;api.dispose();api.activate();api.showToolbar();api.setOptions({enabled:true});api.toggle();api.setThemeMode('light');api.registerPlugin({name:'i3-after-dispose'});api.unregisterPlugin('i3-after-dispose');api.clearHistory();api.hideToolbar();api.deactivate();api.dispose();});
  await expect(page.locator('[id^="__point-grab-"]')).toHaveCount(0);expect(await clipboard(page)).toBe(actual);expect((await writes(page)).length).toBe(start+1);
 });
}
