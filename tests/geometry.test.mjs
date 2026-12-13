import assert from 'node:assert/strict';
import {test} from 'node:test';
import {measureSide,median,AlertGate} from '../geometry.mjs';
function landmarks({side='left',raised=0,headVisible=true,kneeY=.40,ankleY=.40,hipX=.48,hipY=.40}={}){
  const v=Array.from({length:33},()=>({x:0,y:0,visibility:0,presence:0}));
  const mirror=side==='right';
  const x=u=>mirror?1-u:u;
  const set=(i,a,b,conf=.98)=>v[i]={x:x(a),y:b,visibility:conf,presence:conf};
  const ids=side==='left'?[7,11,23,25,27]:[8,12,24,26,28];
  [[.07,.35],[.22,.4],[hipX,hipY+raised],[.75,kneeY],[.9,ankleY]].forEach((p,i)=>set(ids[i],...p));
  if(!headVisible) v[ids[0]].visibility=.1;
  return v;
}
const calc=o=>measureSide(landmarks(o),640,480);
test('straight body gives near-zero deviation',()=>assert.ok(Math.abs(calc({}).signed)<.01));
test('low hip is positive on both left and right',()=>{for(const side of ['left','right']){const r=calc({side,raised:.08}); assert.ok(r.signed>4); assert.equal(r.agreement,true);}});
test('raised hip is negative on both left and right',()=>{for(const side of ['left','right']){const r=calc({side,raised:-.08});assert.ok(r.signed< -4);assert.equal(r.agreement,true);}});
test('all five points are returned',()=>{assert.deepEqual(Object.keys(calc({}).points),['head','shoulder','hip','knee','ankle']);});
test('missing head fallback to nose',()=>{const l=landmarks({headVisible:false});l[0]={x:.07,y:.35,visibility:.98,presence:.98};assert.ok(measureSide(l,640,480));});
test('invisible head without nose is rejected',()=>assert.equal(calc({headVisible:false}),null));
test('low-confidence knee rejected',()=>{const l=landmarks();l[25].visibility=.2;assert.equal(measureSide(l,640,480),null);});
test('inconsistent baselines cannot produce an alarm',()=>{const r=calc({kneeY:.22,ankleY:.5,hipY:.40});assert.ok(r===null || !r.agreement);});
test('median smoothing',()=>assert.equal(median([1,2,100,3,2]),2));
test('audio gate requires sustained low hip',()=>{const g=new AlertGate();assert.equal(g.update(7,0).sound,false);assert.equal(g.update(7,399).sound,false);assert.equal(g.update(7,401).sound,true);});
test('missing measurement cancels an active alarm',()=>{const g=new AlertGate();g.update(7,0);g.update(7,450);assert.equal(g.update(null,500).active,false);});
