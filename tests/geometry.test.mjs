import assert from 'node:assert/strict';
import {test} from 'node:test';
import {measureSide,median,AlertGate} from '../geometry.mjs';
function makePoints(s,h,a,side='left') {const l=Array.from({length:33},()=>({x:0,y:0,visibility:0,presence:0}));const ids=side==='left'?[11,23,27]:[12,24,28];for(const [i,id] of ids.entries()){const p=[s,h,a][i];l[id]={x:p[0],y:p[1],visibility:.95,presence:.95};}return l;}
const straight=()=>makePoints([.1,.3],[.5,.3],[.9,.3]);
test('straight body is zero',()=>assert.ok(Math.abs(measureSide(straight(),640,480).signed)<1e-8));
test('low hip is positive regardless of orientation',()=>{assert.ok(measureSide(makePoints([.1,.3],[.5,.38],[.9,.3]),640,480).signed>0);assert.ok(measureSide(makePoints([.9,.3],[.5,.38],[.1,.3]),640,480).signed>0);});
test('raised hip is negative',()=>assert.ok(measureSide(makePoints([.1,.3],[.5,.22],[.9,.3]),640,480).signed<0));
test('low confidence is rejected',()=>{const p=straight();p[11].visibility=.1;assert.equal(measureSide(p,640,480),null);});
test('near vertical body is rejected',()=>assert.equal(measureSide(makePoints([.5,.1],[.5,.5],[.5,.9]),640,480),null));
test('median smoothing',()=>assert.equal(median([2,3,100,4,3]),3));
test('no beep before hold duration',()=>{const g=new AlertGate();assert.equal(g.update(6,0).sound,false);assert.equal(g.update(6,200).sound,false);assert.equal(g.update(6,450).sound,true);assert.equal(g.update(6,800).sound,false);});
test('rearm only after recovery interval',()=>{const g=new AlertGate();g.update(6,0);g.update(6,500);g.update(2,600);assert.equal(g.update(2,1000).active,true);assert.equal(g.update(2,1300).active,false);g.update(6,1400);assert.equal(g.update(6,1900).sound,false);});
