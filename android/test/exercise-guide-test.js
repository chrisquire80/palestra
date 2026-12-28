const assert=require('node:assert/strict');
let guide;
try { guide=require('../../assets/exercise-guide.js'); } catch(e) { console.error('Guide module not implemented:', e.message); process.exit(1); }
const samples=['Chest Press (Converging)','Pectoral Fly','Incline Press','Curl alternato manubri (per manubrio)','Curl cavo basso','Lat pulldown','Seated row (low row)','Push down (attacco a V)','High row','French press (a 2 mani)','Leg press','Leg extension','Leg curl','Lateral raise (macchina)','Converging shoulder press','Crunches su panca declinata'];
const ids=new Set();
for(const name of samples){
 const g=guide.findGuide(name); assert.ok(g,name); ids.add(g.id);
 assert.ok(g.primary.length&&g.steps.length>=3&&g.avoid.length>=1,name);
 const peak=g.id==='curl-dumbbell'?.25:.5;
 const start=guide.renderScene(g.id,0), end=guide.renderScene(g.id,peak), mid=guide.renderScene(g.id,peak/2);
 for(const svg of [start,end,mid]){assert.match(svg,/<svg/);assert.doesNotMatch(svg,/NaN|undefined|<script|https?:\/\//i);assert.match(svg,/viewBox="0 0 360 236"/);}
 assert.notEqual(start,end,name+' has a distinct movement');assert.notEqual(mid,start,name+' intermediate pose');
 const html=guide.renderGuideHtml(name);assert.match(html,/data-guide-action="play"/);assert.match(html,/data-guide-scrub/);assert.match(html,/Principali/);assert.match(html,/Secondari/);
}
assert.equal(ids.size,samples.length);
assert.equal(guide.findGuide('  CHEST press (Converging)  ').id,'chest-press');
assert.equal(guide.findGuide('Chest press inclinata').id,'incline-press');
for(const name of ['Cardio',"Circuito (3-4 giri, 1' recupero)",'Chest press with custom straps','<img src=x onerror=alert(1)>','Panca piana bilanciere','Leg curl sdraiato']) {
 assert.equal(guide.findGuide(name),null,name+' must not guess');assert.equal(guide.renderGuideHtml(name),'');
}
assert.equal(guide.renderScene('bad-id',0),'');assert.equal(guide.renderScene('chest-press',Infinity),guide.renderScene('chest-press',0));
assert.match(guide.renderPreviewHtml('Chest Press (Converging)'),/data-action="howto"/);
assert.equal(guide.renderPreviewHtml('unlisted'),'');
assert.notEqual(guide.renderScene('curl-dumbbell',.25),guide.renderScene('curl-dumbbell',.75),'alternating arms');
console.log('PASS 16 guide entries, explicit alias, safe unknowns, 3 animation phases, local HTML, alternating curl');
