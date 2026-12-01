import {test,expect,openApp,toolbarButton,profile,clipboard,toast,settleScroll,overlay} from './fixtures.mts';
/** CF07/08/15 P07: completion feedback must not still describe in-flight I/O.
 * This oracle does not prescribe punctuation or require successful remote delivery. */
for(const scenario of ['untouched-empty','denied-clear-retry','untouched-populated-history'])test(`empty End completion feedback: ${scenario}`,async({page,mcp})=>{
 // The MCP server is worker-scoped: prior tests may already have delivered grabs.
 // Seed that state explicitly as a permanent control, then require no history mutation.
 if(scenario==='untouched-populated-history'){
  const response=await page.request.post(mcp.inspectUrl,{data:{html:'<p>Earlier grab</p>',snippet:'Earlier grab'}});
  expect(response.ok()).toBe(true);
  expect((await mcp.history()).entries.length).toBeGreaterThan(0);
 }
 const historyBefore=(await mcp.history()).entries;
 const posts:any[]=[];page.on('request',r=>{if(r.method()==='POST')posts.push({url:r.url(),body:r.postData()});});
 await page.addInitScript(()=>{const w=window as any;w.emptyWrites=[];w.emptyEvents=[];w.emptyDeny=false;window.addEventListener('point-grab:capture-session',(e:any)=>w.emptyEvents.push(JSON.parse(JSON.stringify(e.detail,(k,v)=>k==='element'?undefined:v))));const real=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=async text=>{const row:any={text,settled:false};w.emptyWrites.push(row);try{if(w.emptyDeny){w.emptyDeny=false;throw new DOMException('retained empty clear denial','NotAllowedError');}await real(text);row.ok=true;}finally{row.settled=true;}};});
 await openApp(page);await page.evaluate(()=>navigator.clipboard.writeText('Empty End sentinel'));await toolbarButton(page,'selection').click();
 const settled=async()=>expect.poll(()=>page.evaluate(()=>(window as any).emptyWrites.every((x:any)=>x.settled))).toBe(true);
 if(scenario==='denied-clear-retry'){
  const target=profile.target(page);await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await settleScroll(page);await target.hover();await expect(overlay(page)).toBeVisible();await target.click();const editor=page.getByRole('dialog',{name:'Add comment',exact:true});await expect(editor.getByRole('textbox')).toBeFocused();await editor.getByRole('textbox').fill('Retain until real clear retry');await editor.getByRole('button',{name:'Accept',exact:true}).click();await settled();await page.locator('[data-point-grab-marker="1"]').click();await page.evaluate(()=>(window as any).emptyDeny=true);await editor.getByRole('button',{name:'Delete',exact:true}).click();await settled();await expect(toast(page)).toContainText('Failed to clear');
 }
 await toolbarButton(page,'copyPrompt').click();await settled();await expect(toolbarButton(page,'copyPrompt')).not.toBeVisible();await expect.poll(()=>page.evaluate(()=>(window as any).emptyEvents.filter((e:any)=>e.action==='ended').length)).toBe(1);await expect(toolbarButton(page,'selection')).not.toHaveClass(/point-grab-btn-active/);
 expect(await clipboard(page)).toBe(scenario==='denied-clear-retry'?'':'Empty End sentinel');expect(posts).toEqual([]);expect((await mcp.history()).entries).toEqual(historyBefore);
 // Observe a stable rendered completion frame, not an unresolved transition.
 await page.waitForTimeout(300);const state=await page.evaluate(()=>({events:(window as any).emptyEvents,writes:(window as any).emptyWrites,actual:null,toast:document.querySelector('#__point-grab-toast__')?.textContent,toastVisible:document.querySelector('#__point-grab-toast__')?.classList.contains('point-grab-toast-visible'),active:document.activeElement?.outerHTML}));state.actual=await clipboard(page) as any;await test.info().attach('complete-completion-state',{body:JSON.stringify({scenario,...state,posts,disk:await mcp.history()},null,2),contentType:'application/json'});await page.screenshot({path:test.info().outputPath('settled-completion.png')});
 expect(state.writes.every((x:any)=>x.settled)).toBe(true);expect(state.toastVisible&&/copying|please wait|in progress/i.test(state.toast||''),'completed/inactive empty End must replace or clear in-flight pending feedback').toBe(false);
});
