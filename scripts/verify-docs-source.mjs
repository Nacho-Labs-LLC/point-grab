// Run from the repository root: node scripts/verify-docs-source.mjs
// No source writes or installs. Uses the current source, not generated declarations.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(resolve(root, 'site/package.json'));
const ts = req('typescript');
const read = name => readFileSync(resolve(root, name), 'utf8');
const api = await import(new URL('../site/src/data/api-code.ts', import.meta.url));
const options = { noEmit:true, strict:true, skipLibCheck:true, target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext, moduleResolution:ts.ModuleResolutionKind.Bundler, jsx:ts.JsxEmit.ReactJSX, baseUrl:root, paths:{'@point-grab/core':['packages/core/src/index.ts'],'@point-grab/*':['packages/*/src/index.ts']} };
function compile(name, text) {
 const file = resolve(root, `scripts/__docs_check_${name}.tsx`);
 const host = ts.createCompilerHost(options); const originalGet = host.getSourceFile;
 host.getSourceFile = (path, version, ...rest) => path === file ? ts.createSourceFile(path, text, version, true, ts.ScriptKind.TSX) : originalGet.call(host, path, version, ...rest);
 const program=ts.createProgram([file], options, host);
 const errors=ts.getPreEmitDiagnostics(program).filter(d=>d.category===ts.DiagnosticCategory.Error);
 assert.equal(errors.length,0,ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getCanonicalFileName:p=>p,getNewLine:()=> '\n'}));
}
const typeBlocks=['codePointGrabOptions','codeElementContext','codeStackEntry','codeHistoryEntry','codePlugin','codeTheme','codeResolvers','codeFilterTypes','codePluginHooks'];
const names=['PointGrabOptions','ElementContext','ComponentStackEntry','HistoryEntry','HistoryContext','ScreenGrab','ScreenGrabSummary','Plugin','Theme','ComponentResolver','SourceResolver','ClassFilter','HtmlCleaner','PluginHooks'];
const definitions=typeBlocks.map(k=>api[k]).join('\n');
compile('reference',`import type { PointGrabAPI, ThemeMode, ${names.map(n=>`${n} as Actual${n}`).join(',')} } from '@point-grab/core';\n${definitions}\n${names.map(n=>`declare let doc${n}: ${n}; declare let actual${n}: Actual${n}; doc${n}=actual${n}; actual${n}=doc${n};`).join('\n')}`);
const declarations = ts.createSourceFile('types.ts', read('packages/core/src/types.ts'), ts.ScriptTarget.Latest, true);
const sample = ts.createSourceFile('docs.ts', definitions, ts.ScriptTarget.Latest, true);
function members(tree, name) { const node=tree.statements.find(n=>ts.isInterfaceDeclaration(n)&&n.name.text===name); assert(node,name); return node.members.map(n=>n.name.getText(tree)).sort(); }
for (const n of ['ElementContext','ComponentStackEntry','HistoryEntry','HistoryContext','ScreenGrab','Plugin','Theme','PluginHooks']) assert.deepEqual(members(sample,n),members(declarations,n),`${n} members drifted`);
assert.deepEqual(members(sample,'PointGrabOptions'), [...members(declarations,'PointGrabOptions'),...members(declarations,'ContextFormatOptions')].sort());
console.log('PASS public reference types: bidirectional assignability and complete member sets');
compile('custom',`import type { ComponentResolver, SourceResolver, PointGrabAPI } from '@point-grab/core';\n${api.codeComponentResolver}\n${api.codeSourceResolver}\n${api.codeRegistration}\n${api.codeSetOptions}\n${api.codeRegisterPlugin}\n${api.codeActivate}\ninspector.dispose();`);
compile('logger',api.codeLoggerPlugin);
for(const [name,path,indexes] of [['readme','README.md',[0]],['adapter','docs/adapters.md',[0,1]],['plugins','docs/plugins.md',[0,1]],['core','packages/core/README.md',[0,1]]]) {
 const blocks=[...read(path).matchAll(/```(?:typescript|ts)\n([\s\S]*?)```/g)].map(m=>m[1]);
 // Each code block has its own module scope except the documented continuation excerpts.
 if(name==='adapter')compile(name,blocks.join('\n'));
 else if(name==='plugins')compile(name,blocks[0]+'\n'+blocks[1]);
 else for(const i of indexes)if(blocks[i])compile(name+i,blocks[i]);
}
console.log('PASS representative README, adapter, logger, plugin and API examples typecheck against source');
const docs=['README.md','docs/adapters.md','docs/architecture.md','docs/mcp.md','docs/plugins.md','docs/solid-support.md',...['core','angular','react','vue','svelte','web-components','mcp-server'].map(n=>`packages/${n}/README.md`)];
let links=0,json=0;
for(const file of docs) {
 const text=read(file);
 for(const [,code] of text.matchAll(/```json\n([\s\S]*?)```/g)){JSON.parse(code);json++;}
 for(const [,url] of text.matchAll(/\]\(([^)\s]+)\)/g)){
  if(/^(https?:|#)/.test(url))continue;
  assert(existsSync(resolve(root,dirname(file),url.split('#')[0])),`${file}: missing ${url}`);links++;
 }
}
// Assertions retain the source-backed corrections, not just editorial wording/word counts.
const init=read('packages/core/src/grab.ts'), hook=read('packages/core/src/plugins/mcp-webhook-plugin.ts'), server=read('packages/mcp-server/src/server.ts');
assert(init.includes("typeof flag === 'undefined' || !!flag"));
assert(init.includes('if (merged.mcpWebhook)'));
assert(hook.includes("const MCP_WEBHOOK_URL = 'http://localhost:3456/inspect'"));
assert(server.includes("throw new Error('Missing required field: html')"));
assert(!server.includes("Missing required field: componentName"));
assert(read('site/src/pages/docs/install.astro').includes('pointGrabSolid(), solid()'));
assert(read('site/src/pages/docs/install.astro').includes('npm install @point-grab/core'));
assert(read('site/src/pages/docs/api.astro').includes('not every clipboard path'));
console.log(`PASS ${json} Markdown JSON examples and ${links} relative path targets; production guard, MCP null metadata/fixed URL, Solid ordering and action-specific hooks`);
