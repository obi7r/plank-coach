import {test} from 'node:test';import assert from 'node:assert/strict';
import {ValidationSession} from '../validation.mjs';
test('video evaluation counts confusion matrix correctly',()=>{
 const s=new ValidationSession();
 for(const [t,state] of [[0,'ok'],[1,'warn'],[2,'warn'],[3,'ok']])s.record(t,{state});
 for(const [t,label] of [[0,'ok'],[1,'warn'],[2,'ok'],[3,'warn']])s.label(t,label);
 const st=s.stats();assert.equal(st.matched,4);assert.equal(st.tp,1);assert.equal(st.tn,1);assert.equal(st.fp,1);assert.equal(st.fn,1);assert.equal(st.accuracy,.5);
});
test('no labels must not produce fabricated accuracy',()=>{
 const s=new ValidationSession();s.record(0,{state:'ok'});assert.equal(s.stats().accuracy,null);
});
test('CSV import parses time_s,label and ignores invalid labels',()=>{
 const s=new ValidationSession();assert.equal(s.importCSV('time_s,label\n0.20,ok\n1.1,warn\n2.1,INVALID\n'),2);
 assert.match(s.labelsCSV(),/1.1,warn/);
});
test('unknown predictions are not treated as false negatives',()=>{
 const s=new ValidationSession();s.label(2,'warn');s.record(2,{state:'waiting'});
 assert.equal(s.stats().unscored,1);assert.equal(s.stats().matched,0);
});
