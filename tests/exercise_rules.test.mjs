import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES,evaluateExercise,jointAngle,deviationFromHorizontal,deviationFromVertical} from '../exercise_rules.mjs';
const make=()=>Array.from({length:33},()=>({x:0,y:0,visibility:0,presence:0}));
const put=(a,id,x,y)=>a[id]={x,y,visibility:.99,presence:.99};
const run=(id,a)=>evaluateExercise(id,a,640,480);
test('existing plank plus four requested menus',()=>assert.deepEqual(Object.keys(EXERCISES),['plank','backarm','bridge','doubleKnee','thighCrunch']));
test('not detected returns unknown',()=>assert.equal(run('doubleKnee',make()).state,'unknown'));
test('geometry helpers normalize angles correctly',()=>{
 assert.equal(jointAngle({x:0,y:0},{x:10,y:0},{x:20,y:0}),180);
 assert.equal(deviationFromHorizontal({x:0,y:3},{x:10,y:3}),0);
 assert.equal(deviationFromVertical({x:4,y:0},{x:4,y:10}),0);
});
function backarm({elbowY=.15,wristY=.08,elbowX=.38,wristX=.34}={}){
 const a=make();put(a,7,.46,.20);put(a,11,.5,.36);put(a,13,elbowX,elbowY);put(a,15,wristX,wristY);return a;
}
test('backarm accepts a straight arm with elbow and wrist above ear',()=>assert.equal(run('backarm',backarm()).state,'ok'));
test('backarm warns when elbow drops below ear',()=>assert.equal(run('backarm',backarm({elbowY:.40,wristY:.1})).state,'warn'));
test('backarm warns when wrist drops below ear',()=>assert.equal(run('backarm',backarm({wristY:.40})).state,'warn'));
test('backarm warns on bent elbow even with high wrist',()=>assert.equal(run('backarm',backarm({wristX:.55,wristY:.13})).state,'warn'));
function bridge(hipY){const a=make();put(a,11,.20,.50);put(a,23,.45,hipY);put(a,25,.70,.50);return a;}
test('bridge shoulder hip knee collinear',()=>assert.equal(run('bridge',bridge(.50)).state,'ok'));
test('bridge noncollinear is flagged',()=>assert.equal(run('bridge',bridge(.34)).state,'warn'));
function leg(hip,knee,heel){const a=make();put(a,23,...hip);put(a,25,...knee);put(a,29,...heel);return a;}
function kneeChest({shoulder=[.32,.30],elbow=[.32,.65],knee=[.52,.40],heel=[.72,.40]}={}){
 const a=make();put(a,11,...shoulder);put(a,13,...elbow);put(a,25,...knee);put(a,29,...heel);return a;
}
test('double knee-to-chest requires BOTH vertical elbow-shoulder and horizontal knee-heel',()=>{
 const r=run('doubleKnee',kneeChest());assert.equal(r.state,'ok');assert.equal(r.components.length,1);
 assert.equal(run('doubleKnee',kneeChest({elbow:[.43,.65]})).state,'warn');
 assert.equal(run('doubleKnee',kneeChest({heel:[.72,.55]})).state,'warn');
 const both=run('doubleKnee',kneeChest({elbow:[.43,.65],heel:[.72,.55]}));
 assert.equal(both.state,'warn');assert.match(both.label,/垂直/);assert.match(both.label,/水平/);
});
test('missing heel must not use ankle as substitute',()=>{const a=make();put(a,25,.5,.4);put(a,27,.7,.4);assert.equal(run('doubleKnee',a).state,'unknown');});
test('thigh crunch: hip->knee vertical and knee->heel horizontal',()=>{
 assert.equal(run('thighCrunch',leg([.3,.7],[.3,.35],[.53,.35])).state,'ok');
 assert.equal(run('thighCrunch',leg([.3,.7],[.50,.35],[.73,.35])).state,'warn');
 assert.equal(run('thighCrunch',leg([.3,.7],[.3,.35],[.53,.5])).state,'warn');
});
test('both visible side groups must pass',()=>{
 const a=kneeChest();
 put(a,12,.65,.30);put(a,14,.65,.65);put(a,26,.70,.40);put(a,30,.9,.55);
 assert.equal(run('doubleKnee',a).state,'warn');
});
test('missing elbow or shoulder produces unknown rather than false pass',()=>{
 const a=kneeChest();a[13].visibility=.1;assert.equal(run('doubleKnee',a).state,'unknown');
});
test('visible single side is provisionally evaluated',()=>{
 assert.equal(run('doubleKnee',kneeChest()).components.length,1);
});
function supportedArm(a,{side='right',earY=.21,shoulderY=.36,elbowY=.54,wristY=.69}={}){
 const ids=side==='right'?[8,12,14,16]:[7,11,13,15];
 [[.62,earY],[.65,shoulderY],[.65,elbowY],[.65,wristY]].forEach(([x,y],i)=>put(a,ids[i],x,y));
 return a;
}
test('backarm: raised left is OK even if right support arm is below ear',()=>{
 const r=run('backarm',supportedArm(backarm()));
 assert.equal(r.state,'ok');assert.equal(r.components.length,1);assert.equal(r.components[0].side,'left');
});
test('backarm: lifted right is OK even if left support arm is below ear',()=>{
 const a=make();put(a,8,.46,.20);put(a,12,.5,.36);put(a,14,.38,.15);put(a,16,.34,.08);
 supportedArm(a,{side:'left'});
 const r=run('backarm',a);assert.equal(r.state,'ok');assert.equal(r.components[0].side,'right');
});
test('backarm: only support arm in view returns waiting instead of warning',()=>{
 const a=supportedArm(make());assert.equal(run('backarm',a).state,'waiting');
});
test('backarm: raised arm dropping below ear still warns; supporting arm is excluded',()=>{
 const r=run('backarm',supportedArm(backarm({elbowY:.29,wristY:.08})));
 assert.equal(r.state,'warn');assert.equal(r.components.length,1);
});
test('backarm: elbow bent in raised arm warns despite good support arm',()=>{
 const r=run('backarm',supportedArm(backarm({wristX:.55,wristY:.13})));
 assert.equal(r.state,'warn');
});

test('backarm: keep tracking the raised arm after it drops below shoulder',()=>{
 const a=supportedArm(backarm({elbowY:.47,wristY:.51}));
 assert.equal(run('backarm',a).state,'waiting'); // No active arm inferred from one frame.
 const r=evaluateExercise('backarm',a,640,480,{trackedSide:'left'});
 assert.equal(r.state,'warn');
 assert.equal(r.components.length,1);
 assert.equal(r.components[0].side,'left');
});
test('backarm: tracked left arm ignores right supporting arm',()=>{
 const r=evaluateExercise('backarm',supportedArm(backarm()),640,480,{trackedSide:'left'});
 assert.equal(r.state,'ok');
 assert.equal(r.components.length,1);
});
test('backarm: elbow and wrist must both clear ear line',()=>{
 const a=backarm({elbowY:.24,wristY:.08});
 const r=run('backarm',a);
 assert.equal(r.state,'warn');
});
