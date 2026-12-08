// Genuine Solid marker/control smoke. Requires the staged Solid Vite host and
// optional same-session /__marker-bind instrumentation for exact served binding.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const S=path.resolve(__dirname,'../..'),{chromium}=require(path.join(S,'node_modules/playwright'));
const OUT=process.env.OUT,URL=process.env.URL;assert(OUT&&URL);fs.mkdirSync(OUT,{recursive:true});
const report={cases:[],errors:[],bindings:[]};let browser,context,page;
const btn=n=>page.locator(`[data-point-grab-btn="${n}"]`),dialog=()=>page.getByRole('dialog',{name:'Add comment',exact:true});
const snap=()=>page.evaluate(()=>window.markerEvents.at(-1).annotations);
const settled=()=>page.waitForFunction(()=>window.markerWrites.every(w=>w.settled));
function expand(text){const defs=new Map(),lines=text.split('\n');while(/^(file|chain) \$[fc]\d+ = /.test(lines[0]||'')){const [,key,value]=/^(?:file|chain) (\$[fc]\d+) = (.*)$/.exec(lines.shift());assert(!defs.has(key));defs.set(key,value);}while(lines[0]==='')lines.shift();const f=(s,seen=new Set())=>s.replace(/\$[fc]\d+/g,key=>{assert(defs.has(key)&&!seen.has(key));return f(defs.get(key),new Set([...seen,key]));});return lines.map(s=>/^(source: |via: )/.test(s)?f(s):s).join('\n');}
const location=c=>c.filePath+(c.line!=null?':'+c.line+(c.column!=null?':'+c.column:''):'');
function expected(notes){return notes.map((a,i)=>{const c=a.context,lines=[`#${i+1} ${a.comment}`,'target: '+c.selector];if(c.filePath)lines.push('source: '+location(c));if(c.componentStack.length)lines.push('via: '+c.componentStack.slice(0,3).map(x=>x.name+(x.filePath?'@'+location(x):'')).join(' > '));else if(c.componentName)lines.push('via: '+c.componentName);lines.push(c.html.replace(/\sdata-point-grab-(?:source|component)(?:="[^"]*")?/gi,'').replace(/\sdata-hk(?:="[^"]*")?/gi,''));return lines.join('\n');}).join('\n\n');}
async function pick(index){const target=page.locator('.product-card h3').nth(index);await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.waitForTimeout(150);const p=await target.evaluate(el=>{const r=el.getBoundingClientRect();for(const y of [.5,.2,.8])for(const x of [.5,.1,.9]){const px=r.x+r.width*x,py=r.y+r.height*y,hit=document.elementFromPoint(px,py);if(hit===el||el.contains(hit))return{x:px,y:py};}return null;});assert(p,'uncovered real target');await page.mouse.move(p.x,p.y);await page.mouse.click(p.x,p.y);await page.waitForFunction(()=>document.activeElement===document.querySelector('#__point-grab-comment-field__'));}
async function accept(value){await dialog().getByRole('textbox').fill(value);assert.equal(await dialog().getByRole('textbox').inputValue(),value);await dialog().getByRole('button',{name:'Accept',exact:true}).click();await settled();}
async function marker(n){const notes=await snap();const index=notes[n-1].comment.startsWith('B ')?1:0;await page.locator('.product-card h3').nth(index).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.waitForTimeout(150);const m=page.locator(`[data-point-grab-marker="${n}"]`);await m.click();await page.waitForFunction(()=>document.activeElement===document.querySelector('#__point-grab-comment-field__'));return m;}
async function frame(label){await page.screenshot({path:path.join(OUT,label+'.png')});}
(async()=>{try{
 browser=await chromium.launch({headless:true,executablePath:'/opt/data/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',args:['--no-sandbox']});
 for(const variant of [{name:'desktop',width:1000,height:700},{name:'narrow360',width:360,height:800},{name:'narrow390',width:390,height:844},{name:'realzoom200',width:1000,height:700,zoom:true}]){
 const record={variant:variant.name};report.cases.push(record);const pending=[],scripts=[];
 try{
 if(variant.zoom){context=await chromium.launchPersistentContext(path.join(OUT,'zoom-profile'),{headless:true,executablePath:'/opt/data/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',viewport:variant,permissions:['clipboard-read','clipboard-write']});const settings=await context.newPage();await settings.goto('chrome://settings/');await settings.evaluate(()=>chrome.settingsPrivate.setDefaultZoom(2));await settings.close();}
 else context=await browser.newContext({viewport:variant,permissions:['clipboard-read','clipboard-write']});
 await context.route('http://localhost:3456/**',route=>route.abort('connectionrefused'));
 page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>report.errors.push(String(e)));
 page.on('response',r=>{if(r.request().resourceType()==='script'&&r.url().includes('/packages/')&&r.url().includes('/dist/'))pending.push((async()=>scripts.push({url:r.url(),body:await r.body()}))());});
 await page.addInitScript(()=>{window.markerEvents=[];window.markerWrites=[];window.markerDeny=false;window.addEventListener('point-grab:capture-session',e=>window.markerEvents.push(JSON.parse(JSON.stringify(e.detail,(k,v)=>k==='element'?undefined:v))));const real=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=async text=>{const r={text,settled:false};window.markerWrites.push(r);try{if(window.markerDeny){window.markerDeny=false;throw new DOMException('Marker smoke denial','NotAllowedError');}await real(text);r.ok=true;}finally{r.settled=true;}};});
 await page.goto(URL);await page.waitForFunction(()=>!!window.markerApi?.());
 record.metrics=await page.evaluate(()=>({width:innerWidth,dpr:devicePixelRatio,scale:visualViewport.scale,cssZoom:getComputedStyle(document.documentElement).zoom}));if(variant.zoom)assert.deepEqual(record.metrics,{width:500,dpr:2,scale:1,cssZoom:'1'});
 await btn('selection').click();await pick(0);await accept('A original Ω');await pick(1);await accept('B delete Ω');await pick(0);await accept('C retained Ω');
 assert.deepEqual((await snap()).map(x=>x.comment),['A original Ω','B delete Ω','C retained Ω']);
 await marker(1);assert.equal(await dialog().getByRole('textbox').inputValue(),'A original Ω');await accept('A updated Ω');
 await marker(3);assert.equal(await dialog().getByRole('textbox').inputValue(),'C retained Ω');await dialog().getByRole('textbox').fill('Cancel this');await dialog().getByRole('button',{name:'Cancel',exact:true}).click();
 await marker(2);assert.equal(await dialog().getByRole('textbox').inputValue(),'B delete Ω');await dialog().getByRole('button',{name:'Delete',exact:true}).click();await settled();
 const notes=await snap();assert.deepEqual(notes.map(x=>x.comment),['A updated Ω','C retained Ω']);
 await marker(2);assert.equal(await dialog().getByRole('textbox').inputValue(),'C retained Ω');await page.keyboard.press('Escape');
 await btn('actions').click();await page.getByRole('menuitem',{name:'Copy HTML',exact:true}).waitFor({state:'visible'});await frame(variant.name+'-menu');await page.keyboard.press('Escape');await btn('selection').click();
 // Prove independent marker keyboard activation/focus, not a substituted End path.
 const m=page.locator('[data-point-grab-marker="1"]');await m.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.activeElement===document.querySelector('#__point-grab-comment-field__'));await page.keyboard.press('Escape');assert(await m.evaluate(el=>el===document.activeElement));
 record.geometry=await page.evaluate(()=>{const t=document.querySelector('#__point-grab-toolbar__').getBoundingClientRect();return [...document.querySelectorAll('[data-point-grab-marker]')].map(el=>{const r=el.getBoundingClientRect();return{id:el.dataset.pointGrabMarker,z:+getComputedStyle(el).zIndex,clear:r.right<=t.left||r.left>=t.right||r.bottom<=t.top||r.top>=t.bottom};});});assert(record.geometry.every(x=>x.clear));
 await frame(variant.name+'-active');const exact=expected(notes);assert.equal(expand(await page.evaluate(()=>navigator.clipboard.readText())),exact);
 await page.evaluate(()=>window.markerDeny=true);await btn('copyPrompt').click();await settled();await btn('copyPrompt').waitFor({state:'visible'});await frame(variant.name+'-denial');await btn('copyPrompt').click();await page.waitForFunction(()=>window.markerEvents.some(e=>e.action==='ended')&&window.markerWrites.every(w=>w.settled));
 record.clipboard=await page.evaluate(()=>navigator.clipboard.readText());record.expected=exact;assert.equal(expand(record.clipboard),exact);record.events=await page.evaluate(()=>window.markerEvents);record.writes=await page.evaluate(()=>window.markerWrites);assert(record.writes.every(w=>w.settled));await frame(variant.name+'-success');
 await Promise.all(pending);
 if(process.env.BIND==='1')for(const [i,s] of scripts.entries()){const url=new globalThis.URL(s.url);const response=await page.request.get(URL+'/__marker-bind?url='+encodeURIComponent(url.pathname+url.search));const data=await response.json();assert.equal(s.body.toString(),data.code);const file=variant.name+'-served-'+i+'.js';fs.writeFileSync(path.join(OUT,file),s.body);fs.writeFileSync(path.join(OUT,file+'.map.json'),JSON.stringify(data.map));report.bindings.push({variant:variant.name,url:s.url,file,exact:true});}
 record.pass=true;
 }catch(e){record.pass=false;record.error=String(e.stack);await frame(variant.name+'-failure').catch(()=>{});}finally{await context?.close();context=null;fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));}
 }
 }finally{await browser?.close();report.counts={total:report.cases.length,pass:report.cases.filter(x=>x.pass).length,fail:report.cases.filter(x=>!x.pass).length};fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({counts:report.counts,errors:report.errors,bindings:report.bindings.length,failures:report.cases.filter(x=>!x.pass).map(x=>({variant:x.variant,error:x.error}))},null,2));if(report.counts.fail||report.errors.length)process.exitCode=1;}
})();
