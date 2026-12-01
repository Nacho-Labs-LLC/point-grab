import {test,expect,openApp,openScreenshot,selectDialog,reviewDialog,dragRegion,toolbarButton} from './fixtures.mts';

// D237-SELECT01: rectangular containment alone misses the unpainted rounded corners.
// Check every rendered line against the actual rounded background paint shape,
// then sample real screenshot pixels just outside each line (never hide/change UI).
for(const viewport of [{width:360,height:800},{width:390,height:844}]){
 test(`I4 selector painted backing initial and Retake ${viewport.width}`,async({page})=>{
  await page.setViewportSize(viewport);await openApp(page);await openScreenshot(page);
  const states=[];
  for(const state of ['initial','retake'] as const){
   const dialog=selectDialog(page),bar=dialog.locator('.pg-sg-bar'),cancel=dialog.getByRole('button',{name:'Cancel',exact:true});
   await expect(bar).toBeVisible();await expect(cancel).toBeFocused();
   const geometry=await bar.evaluate(element=>{
    const status=element.querySelector('[role=status]')!,range=document.createRange();range.selectNodeContents(status);
    const box=element.getBoundingClientRect(),style=getComputedStyle(element);
    const radii=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius].map(parseFloat);
    // CSS scales overlapping uniform circular corner radii to fit the border box.
    const uniform=radii.every(r=>r===radii[0]),radius=Math.min(radii[0],box.width/2,box.height/2);
    const inside=(x:number,y:number)=>{
     if(x<box.left+1||x>box.right-1||y<box.top+1||y>box.bottom-1)return false;
     const cx=Math.max(box.left+radius,Math.min(x,box.right-radius)),cy=Math.max(box.top+radius,Math.min(y,box.bottom-radius));
     return (x-cx)**2+(y-cy)**2<=(radius-1)**2;
    };
    const lines=Array.from(range.getClientRects()).filter(r=>r.width>0&&r.height>0).map(r=>({...r.toJSON(),painted:[inside(r.left,r.top),inside(r.right,r.top),inside(r.left,r.bottom),inside(r.right,r.bottom)]}));
    return {text:status.textContent,box:box.toJSON(),background:style.backgroundColor,radii,uniform,radius,lines};
   });
   expect(geometry.text).toBe('Drag directly on this page to capture a region. Esc cancels.');
   expect(geometry.uniform,'oracle expects uniform circular corners').toBe(true);
   expect(geometry.lines.length).toBeGreaterThan(0);
   expect.soft(geometry.lines.every(r=>r.painted.every(Boolean)),state+' full text lines inside rounded painted backing').toBe(true);
   const shot=await page.screenshot({scale:'css'});
   await test.info().attach(`I4-selector-${viewport.width}-${state}`,{body:shot,contentType:'image/png'});
   const pixels=await page.evaluate(async({base64,lines})=>{
    const image=new Image();image.src='data:image/png;base64,'+base64;await image.decode();
    const canvas=new OffscreenCanvas(image.naturalWidth,image.naturalHeight),ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0);
    return lines.flatMap(line=>[line.y+2,line.bottom-2].map(y=>{
     const x=Math.floor(line.x-3),py=Math.floor(y),rgba=Array.from(ctx.getImageData(x,py,1,1).data);
     return {x,y:py,rgba,backed:rgba.slice(0,3).every((v,i)=>Math.abs(v-[15,23,42][i])<=2)};
    }));
   },{base64:shot.toString('base64'),lines:geometry.lines});
   expect.soft(pixels.every(p=>p.backed),state+' real pixels alongside every line have opaque tool backing').toBe(true);
   const box=await cancel.boundingBox();expect(box).not.toBeNull();
   expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(viewport.width);
   states.push({state,geometry,pixels,cancel:box});
   if(state==='initial'){
    await dragRegion(page,{x:24,y:260,width:280,height:180});await expect(reviewDialog(page)).toBeVisible();
    await expect(page.getByAltText('Selected screenshot region')).toBeVisible();
    await test.info().attach(`I4-selector-${viewport.width}-preview`,{body:await page.screenshot({scale:'css'}),contentType:'image/png'});
    await reviewDialog(page).getByRole('button',{name:'Retake',exact:true}).click();
   }else{
    // Real keyboard activation of the focused Cancel, not forced/synthetic clicks.
    await page.keyboard.press('Enter');await expect(dialog).toHaveCount(0);await expect(toolbarButton(page,'actions')).toBeFocused();
   }
  }
  await test.info().attach('I4-selector-painted-backing',{body:JSON.stringify({viewport,states},null,2),contentType:'application/json'});
 });
}
