import {test,expect,framework,openApp,freezeLayer,toolbarButton,settleScroll} from './fixtures.mts';
import {checkpoint} from '../checkpoint';

// D241-NATIVE01 is React demo presentation, not library-wide Freeze acceptance.
test.describe('React demo native tooltip responsive regression',()=>{
 test.skip(framework!=='react','React host tooltip only; skip before bound fixtures');
 for(const width of [360,390,1000])test(`D241 React demo tooltip ordinary and frozen ${width}`,async({page,errors})=>{
  void errors;
  await page.setViewportSize({width,height:width===390?844:800});
  await openApp(page);
  const trigger=page.getByTestId('freeze-trigger'),detail=page.getByTestId('freeze-popover');
  const copy='Every post here started as a half-formed idea. The sparkle is for the ones that made it.';
  const states:Array<Record<string,unknown>>=[];
  async function record(state:string){
   await expect(detail).toBeVisible();await expect(detail).toHaveText(copy);
   const geometry=await detail.evaluate(el=>{
    const box=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);
    const lines=Array.from(range.getClientRects()).filter(r=>r.width&&r.height).map(r=>r.toJSON());
    const style=getComputedStyle(el);
    return {box:box.toJSON(),lines,text:el.textContent,viewport:{width:innerWidth,height:innerHeight},display:style.display,visibility:style.visibility,opacity:style.opacity,background:style.backgroundColor};
   });
   states.push({state,...geometry});
   await checkpoint(page,`D241-${width}-${state}`,{pauseMs:0});
   expect.soft(geometry.box.x,state+' entire tooltip is inside viewport').toBeGreaterThanOrEqual(0);
   expect.soft(geometry.box.right,state+' tooltip right edge').toBeLessThanOrEqual(width);
   expect.soft(geometry.box.y,state+' tooltip top').toBeGreaterThanOrEqual(0);
   expect.soft(geometry.box.bottom,state+' tooltip bottom').toBeLessThanOrEqual(page.viewportSize()!.height);
   expect.soft(geometry.lines.length,state+' actual rendered text lines').toBeGreaterThan(0);
   expect.soft(geometry.lines.every(r=>r.x>=0&&r.right<=width&&r.y>=0&&r.bottom<=page.viewportSize()!.height),state+' complete text lines inside viewport').toBe(true);
   expect.soft(geometry.lines.every(r=>r.x>=geometry.box.x&&r.right<=geometry.box.right&&r.y>=geometry.box.y&&r.bottom<=geometry.box.bottom),state+' text within unchanged painted panel').toBe(true);
   expect(geometry.background).toBe('rgb(41, 40, 63)');expect(geometry.opacity).toBe('1');
   return geometry;
  }
  await trigger.scrollIntoViewIfNeeded();await settleScroll(page);
  await trigger.hover();const ordinary=await record('hover-ordinary');
  await page.keyboard.press('f');await expect(freezeLayer(page)).toBeVisible();
  await page.mouse.move(width-5,5);await page.waitForTimeout(100);
  const frozen=await record('hover-frozen-pointer-away');
  expect(frozen.box,'Freeze preserves the SAME ordinary tooltip rectangle').toEqual(ordinary.box);
  expect(frozen.lines).toEqual(ordinary.lines);
  await page.keyboard.press('Escape');await expect(freezeLayer(page)).not.toBeVisible();
  await expect(toolbarButton(page,'selection')).not.toHaveClass(/point-grab-btn-active/);
  await expect(detail).toBeHidden();
  await trigger.hover();const restored=await record('hover-native-restored');expect(restored.box).toEqual(ordinary.box);
  await page.mouse.move(width-5,5);await expect(detail).toBeHidden();
  if(width===360){
   // Genuine keyboard traversal; never force focus or add a tabindex.
   for(let n=0;n<12&&!await trigger.evaluate(el=>el===document.activeElement);n++)await page.keyboard.press('Tab');
   await expect(trigger).toBeFocused();const focused=await record('focus-ordinary');
   await page.keyboard.press('f');await expect(freezeLayer(page)).toBeVisible();
   await page.mouse.move(width-5,5);const held=await record('focus-frozen-pointer-away');
   expect(held.box).toEqual(focused.box);expect(held.lines).toEqual(focused.lines);
   await page.keyboard.press('Escape');await expect(freezeLayer(page)).not.toBeVisible();
   await expect(trigger).toBeFocused();const native=await record('focus-native-restored');expect(native.box).toEqual(focused.box);
   await page.keyboard.press('Tab');await expect(trigger).not.toBeFocused();await expect(detail).toBeHidden();
  }
  // Ordinary host input after Escape; no synthetic click or product API replacement.
  const tab=page.getByRole('button',{name:'Saved only',exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'For you',exact:true}).click();await expect(tab).toHaveAttribute('aria-pressed','false');
  await test.info().attach('D241-ordinary-frozen-native-geometry',{body:JSON.stringify(states,null,2),contentType:'application/json'});
 });
});
