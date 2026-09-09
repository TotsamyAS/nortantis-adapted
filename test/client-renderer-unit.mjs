// Pure computation checks; no browser or canvas emulation.
// node services/nortantis-adapted/test/client-renderer-unit.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const context = vm.createContext({ window: {}, document: { currentScript: null }, structuredClone });
vm.runInContext(readFileSync(new URL('../src/nortantis/rest/editor/nortantis-client-renderer.js', import.meta.url), 'utf8'), context);
const N = context.NortantisClient;
assert.equal(N.ImageHelperPort.gray(new Uint8ClampedArray([255,255,255,0]), 0), 0);
assert.equal(N.ImageHelperPort.gray(new Uint8ClampedArray([255,255,255,128]), 0), 128);
assert.deepEqual([...N.ImageHelperPort.sourceOver([20,40,60,255], [0,0,0,0])], [20,40,60,255]);
for (const size of [1,2,5,10]) {
 const kernel = N.ImageHelperPort.createGaussianKernel(size);
 assert.ok(Math.abs(kernel.flat().reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
}
const doc = new N.RendererDocument();
doc.settings = { resolution: 0.5, borderPadding: 10 };
doc.regions.set(7, { id: 7, color: [200,180,140,255] });
for (const [index,x] of [[0,10],[1,100]]) doc.centers.set(index, { index,x,y:10,isWater:true,isLake:false,regionId:null,neighbors:[],pieces:[] });
// Empty client hit-test results must not make the brush a no-op. Each tiny sample selects its nearest cell.
doc.applyLocalOperation({ type:'terrain.stroke',mode:'land',radius:0,points:[[40,40],[220,40]],clientCenterIds:[] });
assert.equal(doc.centers.get(0).isWater, false);
assert.equal(doc.centers.get(1).isWater, false);
assert.equal(doc.centers.get(0).regionId, 7);
doc.applyLocalOperation({ type:'text.add',x:40,y:60,text:'Town',textType:'City' });
assert.equal(doc.texts[0].x, 10);
assert.equal(doc.texts[0].y, 20);
doc.applyLocalOperation({ type:'text.update',index:0,text:'Moved',x:60,y:80 });
assert.equal(doc.texts[0].x, 20);
assert.equal(doc.texts[0].y, 30);
doc.applyLocalOperation({ type:'text.delete',index:0 });
assert.equal(doc.texts.length, 0);
doc.applyLocalOperation({ type:'road.draw',points:[[40,40],[60,60]] });
assert.deepEqual(JSON.parse(JSON.stringify(doc.roads[0].points)), [[10,10],[20,20]]);
const terrainVersion = doc.terrainVersion;
doc.mergeDelta({ revision:2,commandTypes:['text.update'],topology:{centers:[],edges:[]},texts:[] });
assert.equal(doc.terrainVersion, terrainVersion, 'text edits reuse terrain cache');
doc.mergeDelta({ revision:3,commandTypes:['terrain.stroke'],topology:{centers:[],edges:[]} });
assert.equal(doc.terrainVersion, terrainVersion + 1);
console.log('Client renderer computation checks passed');
