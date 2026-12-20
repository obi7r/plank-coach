import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BackArmTracker,backArmMath} from '../backarm_tracker.mjs';
const blank=()=>Array.from({length:33},()=>({x:0,y:0,visibility:0,presence:0}));
const put=(a,i,x,y)=>{a[i]={x,y,visibility:.99,presence:.99};};
// shoulder=(.35,.40), hip=(.66,.40), knee=(.72,.70); support right hand under its shoulder.
function frame({side='left',wrist=[.04,.40],elbow=[.17,.40],support=true}={}){
 const a=blank(),left=side==='left',ids=left?[11,13,15,23,25]:[12,14,16,24,26];
 const mirror=x=>left?x:1-x;
 [[.35,.4],elbow,wrist,[.66,.4],[.72,.70]].forEach(([x,y],i)=>put(a,ids[i],mirror(x),y));
 put(a,left?7:8,mirror(.20),.40);
 if(support){const other=left?[12,16]:[11,15];put(a,other[0],mirror(.39),.42);put(a,other[1],mirror(.39),.72);}
 return a;
}
function lock(t,a){let r;for(let i=0;i<3;i++)r=t.update(a,640,480,i*100);return r;}
test('one arm held forward and opposite support arm: locks after 3 frames',()=>{
 const t=new BackArmTracker();const a=frame();
 assert.equal(t.update(a,640,480,0).state,'waiting');
 assert.equal(t.update(a,640,480,100).state,'waiting');
 const r=t.update(a,640,480,200);
 assert.equal(r.state,'ok');assert.equal(r.side,'left');assert.equal(r.phase,'前方伸展');
});
test('same tracked arm dropping below body line during motion is warned',()=>{
 const t=new BackArmTracker();lock(t,frame());
 const r=t.update(frame({wrist:[.04,.58],elbow:[.17,.49]}),640,480,300);
 assert.equal(r.side,'left');assert.equal(r.state,'warn');assert.equal(r.downward,true);
});
test('same tracked arm follows backwards motion without switching sides',()=>{
 const t=new BackArmTracker();lock(t,frame());
 const r=t.update(frame({wrist:[.71,.43],elbow:[.53,.41]}),640,480,300);
 assert.equal(r.side,'left');assert.ok(['ok','warn'].includes(r.state));assert.equal(t.activeSide,'left');
});
test('right-side mirror yields identical floor-side warning',()=>{
 const t=new BackArmTracker();lock(t,frame({side:'right'}));
 const r=t.update(frame({side:'right',wrist:[.04,.58],elbow:[.17,.49]}),640,480,300);
 assert.equal(r.side,'right');assert.equal(r.state,'warn');
});
test('both arms supported is not falsely classified as an active arm',()=>{
 const t=new BackArmTracker();const a=frame({wrist:[.35,.72],elbow:[.35,.56]});
 assert.equal(t.update(a,640,480,0).state,'waiting');
});
test('brief tracking loss returns unknown then resets after timeout',()=>{
 const t=new BackArmTracker();lock(t,frame());
 assert.equal(t.update(blank(),640,480,350).state,'unknown');
 assert.equal(t.update(blank(),640,480,1900).state,'waiting');
 assert.equal(t.activeSide,null);
});
test('tracker requires support-arm evidence before initial lock',()=>{
 const t=new BackArmTracker();assert.equal(t.update(frame({support:false}),640,480,0).state,'waiting');
});
test('foot-side normalization stays signed and not tied to absolute y',()=>{
 const a=frame();const m=backArmMath.measureTracked(a,'left',640,480);
 assert.equal(m.state,'ok');assert.ok(m.metric<=5);
});

test('head-to-hip baseline changes the result when the head is tilted',()=>{
 const a=frame();
 const normal=backArmMath.measureTracked(a,'left',640,480);
 put(a,7,.20,.20);
 const tilted=backArmMath.measureTracked(a,'left',640,480);
 assert.ok(normal&&tilted&&Number.isFinite(tilted.metric));
 assert.notEqual(normal.metric,tilted.metric);
});
test('head cannot be measured: unknown rather than false normal',()=>{
 const a=frame();a[7].visibility=0;
 assert.equal(backArmMath.measureTracked(a,'left',640,480).state,'unknown');
});
