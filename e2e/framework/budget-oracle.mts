import { expect } from '@playwright/test';
import { expandContextReferences } from './compact-context.mts';

/** Independent grammar/retention oracle. No production formatter is imported.
 * Bounded contexts may be an exact prefix plus an explicit omission declaration;
 * instructions must always survive in full and in order. Check the UTF-16 budget
 * on the compact actual bytes, not the larger alias-expanded representation.
 */
export function assertBoundedBatch(actual:string, notes:any[], fullBodies:string[], budget=12000) {
 const expanded=expandContextReferences(actual);
 const parts=expanded.split(/\n\n(?=#\d+ )/);
 expect(parts).toHaveLength(notes.length);
 for(let i=0;i<notes.length;i++){
  const header=`#${i+1} ${notes[i].comment}\n`;
  expect(parts[i].startsWith(header),`complete instruction ${i+1}`).toBe(true);
  const context=parts[i].slice(header.length),full=fullBodies[i];
  if(context.endsWith('\n[context omitted]')){
   const prefix=context.slice(0,-'\n[context omitted]'.length);
   expect(full.startsWith(prefix),`literal complete-context prefix ${i+1}`).toBe(true);
   expect(prefix.length).toBeLessThan(full.length);
   expect(prefix).not.toMatch(/\$(?:f|c)\d*$/);
   for(const line of prefix.split('\n'))if(/^(source: |via: )/.test(line))expect(full.split('\n')).toContain(line);
  }else expect(context,`complete context ${i+1}`).toBe(full);
 }
 const instructionUnits=notes.reduce((n,a)=>n+a.comment.length,0);
 const scaffolding=notes.reduce((n,_,i)=>n+`#${i+1} \n`.length,0)+Math.max(0,notes.length-1)*2;
 const normalized=Math.max(budget,scaffolding+notes.length*('[context omitted]'.length+1));
 expect(actual.length-instructionUnits,'generated UTF-16 budget excluding full instructions').toBeLessThanOrEqual(normalized);
 return expanded;
}
