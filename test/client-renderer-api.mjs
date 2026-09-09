// HTTP compatibility smoke check. Start runRest on port 18091 first. No browser.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin = process.env.NORTANTIS_TEST_URL || 'http://127.0.0.1:18091';
const sessionId = `renderer-check-${randomUUID()}`;
async function post(path, body) {
 const response = await fetch(origin + path, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId,...body}) });
 const result = await response.json();
 assert.equal(response.status, 200, JSON.stringify(result));
 return result;
}
const defaults = await fetch(origin+'/api/projects/default', {method:'POST',headers:{'Content-Type':'application/json'},body:'{"size":1024,"blank":false}'});
assert.equal(defaults.status, 200);
// Preserve Java's decimal number representation and 64-bit seeds in the .nort document.
let project = await defaults.text();
for (const [key,value] of Object.entries({worldSize:100,generatedWidth:512,generatedHeight:512,randomSeed:1})) {
 project = project.replace(new RegExp(`"${key}":\\s*[-\\d.]+`), `"${key}":${value}`);
}
const projectBase64 = Buffer.from(project).toString('base64');
async function open(project, id = sessionId) {
 const response = await fetch(origin+'/api/editor/session/open-stream', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:id,projectBase64:project,previewMaxDimensionPixels:256})});
 const events = await response.text();
 assert.ok(events.includes('event: result'), events.slice(-1500));
 assert.ok(!events.includes('event: error'), events.slice(-1500));
}
await open(projectBase64);
const model = await post('/api/editor/session/render-model', {});
assert.equal(model.ok, true);
assert.equal(model.settings.frayedBorderColor.length, 4);
const center = model.topology.centers.find(center => !center.isBorder);
const x = (center.x + model.settings.borderPadding) / model.settings.resolution;
const y = (center.y + model.settings.borderPadding) / model.settings.resolution;
const mode = center.isWater ? 'land' : 'water';
const edit = await post('/api/editor/session/operations', {clientRender:true,operations:[{type:'terrain.stroke',mode,radius:0.1,points:[[x,y]],historyGroup:'stroke-1'}]});
assert.ok(edit.renderDelta);
assert.equal(edit.previewBase64, undefined);
const undo = await post('/api/editor/session/history', {action:'undo',clientRender:true});
assert.equal(undo.changed, true);
assert.equal(undo.renderDelta.topology.centers.find(c => c.index===center.index).isWater, center.isWater);
const redo = await post('/api/editor/session/history', {action:'redo',clientRender:true});
assert.equal(redo.changed, true);
assert.equal(redo.renderDelta.topology.centers.find(c => c.index===center.index).isWater, !center.isWater);
for (const operation of [{type:'text.add',text:'Renderer check',textType:'City',x,y}, {type:'road.draw',points:[{x,y},{x:x+25,y:y+25}]}]) {
 const result = await post('/api/editor/session/operations', {clientRender:true,operations:[operation]});
 assert.ok(result.renderDelta);
}
const saved = await post('/api/editor/session/project', {});
const fallbackUndo = await post('/api/editor/session/history', {action:'undo',clientRender:false});
assert.equal(fallbackUndo.changed, true);
assert.ok(fallbackUndo.previewBase64);
const afterFallback = await post('/api/editor/session/history', {action:'redo',clientRender:true});
assert.equal(afterFallback.changed, true);
const bytes = Buffer.from(saved.projectBase64, 'base64');
const document = JSON.parse(bytes.toString('utf8'));
assert.ok(document.edits);
await open(saved.projectBase64, sessionId+'-roundtrip');
for (const format of ['png','jpg']) {
 const response = await fetch(origin+'/api/projects/export', {method:'POST',headers:{'Content-Type':'application/octet-stream','X-Nortantis-Max-Dimension':'128','X-Nortantis-Export-Format':format},body:bytes});
 assert.equal(response.status, 200, await (response.ok ? Promise.resolve('') : response.text()));
 const image = Buffer.from(await response.arrayBuffer());
 assert.equal(image.subarray(0,format==='png'?8:3).toString('hex'), format==='png'?'89504e470d0a1a0a':'ffd8ff');
}
console.log('HTTP checks passed: client deltas, undo/redo, text/roads, .nort roundtrip, PNG/JPEG export');
