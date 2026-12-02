import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safeURL,escapeHTML,initialState,normalizeState} from '../dist/core.js';
test('external addresses exclude executable protocols and embedded credentials',()=>{
 for(const address of ['javascript:alert(1)','data:text/html,hi','file:///etc/passwd','https://name:secret@example.com','not a url'])assert.equal(safeURL(address),'');
 assert.equal(safeURL('https://example.com/tool'),'https://example.com/tool');
 assert.equal(safeURL('http://localhost:5678/'),'http://localhost:5678/');
});
test('user text is escaped for both HTML content and attributes',()=>{assert.equal(escapeHTML('<script>"&\''),'&lt;script&gt;&quot;&amp;&#39;');});
test('backup round trip preserves user content and starts with honest templates',()=>{
 const data=initialState();data.note='我的灵感';data.tasks=[{id:'task',text:'做一件事',done:true}];
 const restored=normalizeState(JSON.parse(JSON.stringify(data)));
 assert.deepEqual(restored,data);assert.ok(restored.workflows.every(w=>w.template&&!w.url));
});
test('malicious, duplicate, and malformed backup configuration is rejected',()=>{
 assert.throws(()=>normalizeState({version:2,apps:[],workflows:[]}));
 const malicious=initialState();malicious.apps[0].url='javascript:alert(1)';assert.throws(()=>normalizeState(malicious));
 const duplicate=initialState();duplicate.apps.push({...duplicate.apps[0]});assert.throws(()=>normalizeState(duplicate));
 const malformed=initialState();malformed.workflows[2].body='{';assert.throws(()=>normalizeState(malformed));
});
test('import strips unknown properties and unsupported modes',()=>{
 const data=initialState();data.apps[0].mode='unsafe';data.apps[0].secret='should-not-import';data.workflows[0].url='https://example.com';
 const result=normalizeState(data);assert.equal(result.apps[0].mode,'tab');assert.equal(result.apps[0].secret,undefined);assert.equal(result.workflows[0].template,false);
});
