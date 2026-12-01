// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it.each(['component', 'source', 'filter', 'hit-test'] as const)('real hover %s disposal stops all subsequent user callbacks and UI', boundary => {
 const target = document.createElement('button'); target.className = 'one two'; target.textContent = 'Target'; document.body.append(target);
 api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar();
 const calls: string[] = []; let terminal: string;
 const stop = () => { calls.push(boundary); api.dispose(); terminal = document.documentElement.outerHTML; };
 api.setComponentResolver(() => { if (boundary === 'component') stop(); else calls.push('component'); return null; });
 api.setSourceResolver(() => { if (boundary === 'source') stop(); else calls.push('source'); return null; });
 api.setOptions({ classFilters: [() => { if (boundary === 'filter') stop(); else calls.push('filter'); return true; }, () => { calls.push('next-filter'); return true; }] });
 api.setElementFromPoint(() => { if (boundary === 'hit-test') stop(); return target; });
 api.registerPlugin({ name: 'hover', hooks: { onElementHover: () => calls.push('hover') } }); api.activate();
 target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
 expect(document.documentElement.outerHTML).toBe(terminal!); expect(api.isActive()).toBe(false);
 expect(calls.slice(calls.indexOf(boundary) + 1)).toEqual([]); api.dispose(); expect(document.documentElement.outerHTML).toBe(terminal!);
});
it('ordinary hover and pick, deactivation and explicit resume still work', () => {
 const target = document.createElement('button'); target.textContent = 'Target'; document.body.append(target);
 api = init({devOnly:false,mcpWebhook:false}); api.setElementFromPoint(() => target); const hover = vi.fn(); api.registerPlugin({name:'hover',hooks:{onElementHover:hover}});
 api.activate(); target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})); expect(hover).toHaveBeenCalledWith(target); expect(document.querySelector('#__point-grab-overlay__')).not.toBeNull();
 api.deactivate(); api.activate(); target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})); target.click(); expect(document.querySelector('textarea')).not.toBeNull();
});
it.each(['component','source','filter','hit-test'] as const)('%s deactivation stops this hover but permits a later explicit resume', boundary => {
 const target=document.createElement('button');target.className='one two';document.body.append(target);api=init({devOnly:false,mcpWebhook:false});let armed=true;const hover=vi.fn();
 const stop=()=>{if(armed){armed=false;api.deactivate();}};
 api.setComponentResolver(()=>{if(boundary==='component')stop();return null;});api.setSourceResolver(()=>{if(boundary==='source')stop();return null;});api.setOptions({classFilters:[()=>{if(boundary==='filter')stop();return true;}]});api.setElementFromPoint(()=>{if(boundary==='hit-test')stop();return target;});api.registerPlugin({name:'hover',hooks:{onElementHover:hover}});
 api.activate();target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));expect(hover).not.toHaveBeenCalled();expect(api.isActive()).toBe(false);expect(document.querySelector('#__point-grab-overlay__')?.getAttribute('style') ?? '').not.toContain('display: block');
 api.activate();target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));expect(hover).toHaveBeenCalledOnce();target.click();expect(document.querySelector('textarea')).not.toBeNull();
});
