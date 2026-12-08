import {test,expect,openApp,framework,toolbar,settleScroll} from './fixtures.mts';
import {checkpoint} from '../checkpoint';
test('I4 factual guide actually visible and complete without fixed annotation cap',async({page})=>{
 await openApp(page);const guide=page.getByTestId('playground-guide');await guide.scrollIntoViewIfNeeded();await expect(guide).toBeVisible();
 const text=await guide.innerText();expect(text).toContain('Accept');expect(text).toContain('Skip');expect(text).toContain('End Capture');expect(text).toContain('50');expect(text).toContain('best-effort');expect(text).toContain('acknowledgement');expect(text).toContain('duplicate');expect(text).not.toContain('Confirm & Copy');
 await test.info().attach('I4-actual-visible-guide-full-text',{body:text,contentType:'text/plain'});await checkpoint(page,'I4-visible-guide-desktop');
 // Read the actual bottom of the guide as well, including text vs image semantics.
 await guide.locator('li').last().scrollIntoViewIfNeeded();await checkpoint(page,'I4-visible-guide-delivery-history');
});

// D225-GUIDE01: exercise the ordinary original layout, not hidden-toolbar pixels.
test.describe('React guide-specific original desktop regression',()=>{
 // Declare inapplicability before auto/page fixtures acquire consumed-response seals.
 test.skip(framework!=='react','React guide-specific original desktop regression');
 test('I4 React guide History remains readable with shown and Ctrl+B restored toolbar',async({page})=>{
 await page.setViewportSize({width:1000,height:700});
 await openApp(page);
 const tool=toolbar(page),history=page.getByTestId('playground-guide').locator('li').last();
 const originalText=await history.innerText();
 expect(originalText).toContain('retry can duplicate it.');
 const states=[];
 for(const state of ['shown','dismissed','restored'] as const){
  if(state==='dismissed')await page.getByRole('button',{name:'Dismiss toolbar',exact:true}).click();
  if(state==='restored')await page.keyboard.press('Control+b');
  await expect(tool).toHaveCSS('opacity',state==='dismissed'?'0':'1');
  await expect(tool).toHaveCSS('pointer-events',state==='dismissed'?'none':'auto');
  // Real document wheel input, with the pointer outside the fixed toolbar.
  await page.mouse.move(900,350);await page.mouse.wheel(0,10000);await settleScroll(page);
  await expect.poll(()=>page.evaluate(()=>Math.abs(scrollY+innerHeight-document.documentElement.scrollHeight))).toBeLessThanOrEqual(1);
  // Wait for the actual tool transition; never mutate style or hide overlays.
  await checkpoint(page,'I4-React-History-'+state,{pauseMs:0});
  const geometry=await history.evaluate((element,state)=>{
   const range=document.createRange();range.selectNodeContents(element);
   const lines=Array.from(range.getClientRects()).filter(r=>r.width>0&&r.height>0).map(r=>({x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}));
   const tool=document.getElementById('__point-grab-toolbar__')!;
   const box=tool.getBoundingClientRect(),style=getComputedStyle(tool);
   const shown=style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)>0&&box.width>0&&box.height>0;
   const overlap=shown?lines.filter(r=>r.x<box.right&&r.right>box.left&&r.y<box.bottom&&r.bottom>box.top):[];
   return {state,text:(element as HTMLElement).innerText,lines,toolbar:{shown,opacity:style.opacity,...box.toJSON()},overlap,scrollY,scrollHeight:document.documentElement.scrollHeight,viewport:{width:innerWidth,height:innerHeight}};
  },state);
  states.push(geometry);
  expect.soft(geometry.text,state+' preserves guide copy').toBe(originalText);
  expect.soft(geometry.lines.length,state+' has rendered text lines').toBeGreaterThan(0);
  expect.soft(geometry.lines.every(r=>r.y>=0&&r.bottom<=700),state+' entire History text is in viewport').toBe(true);
  expect.soft(geometry.toolbar.shown,state+' expected toolbar state').toBe(state!=='dismissed');
  expect.soft(geometry.overlap,state+' no toolbar over any History text line').toEqual([]);
 }
 await test.info().attach('I4-React-History-ordinary-layout',{body:JSON.stringify(states,null,2),contentType:'application/json'});
 });
});
