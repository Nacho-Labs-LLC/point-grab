import {expect,type Page,type TestInfo} from '@playwright/test';
import {createHash} from 'node:crypto';
import {actualCoreUrl} from '../../scripts/framework-api-url.mjs';
/** Observe the API of the ACTUAL host-initialized instance, without replacing modules,
 * init, resolvers, callbacks or creating a second instance. The breakpoint exists only
 * during ordinary initial showToolbar(), then is removed before any tested action. */
export async function observeActualApi(page:Page,host:string,info:TestInfo){
 const baseURL=info.project.use.baseURL;
 if(!baseURL)throw new Error('Actual host API observation requires the configured baseURL');
 const url=actualCoreUrl(host,baseURL);
 const response=await page.request.get(url);expect(response.ok()).toBe(true);
 const code=await response.text(),lines=code.split('\n');
 const matches=lines.map((line,i)=>line.trim()==='showToolbar() {'&&lines[i+1]?.includes('if (disposed)')?i+1:-1).filter(i=>i>=0);
 expect(matches,'one actual core API showToolbar body').toHaveLength(1);
 const cdp=await page.context().newCDPSession(page);await cdp.send('Debugger.enable');
 const observations:any[]=[],errors:string[]=[];
 cdp.on('Debugger.paused',async event=>{try{
  const result=await cdp.send('Debugger.evaluateOnCallFrame',{callFrameId:event.callFrames[0].callFrameId,expression:'window.__i3ActualApi = api; ({active:api.isActive(),methods:Object.keys(api)})',returnByValue:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  observations.push({location:event.callFrames[0].location,functionName:event.callFrames[0].functionName,value:result.result.value});
 }catch(e){errors.push(String(e));}finally{await cdp.send('Debugger.resume');}});
 await cdp.send('Debugger.setBreakpointByUrl',{url:response.url(),lineNumber:matches[0]});
 return async()=>{await expect.poll(()=>observations.length).toBeGreaterThan(0);expect(errors).toEqual([]);await cdp.detach();
  await info.attach('actual-host-api-observation',{body:JSON.stringify({url:response.url(),sourceSha256:createHash('sha256').update(code).digest('hex'),breakpointLine:matches[0],observations,errors,sourceUnmodified:true,detachedBeforeTest:true},null,2),contentType:'application/json'});
  expect(await page.evaluate(()=>typeof (window as any).__i3ActualApi?.dispose)).toBe('function');
 };
}
