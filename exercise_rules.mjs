/** Four exercise-specific 2-D, camera-level heuristics. Not medically validated. */
export const EXERCISES = Object.freeze({
  plank: {name:'プランク（従来版）',camera:'頭から足首まで真横から撮影'},
  backarm: {name:'バックアームスイング',camera:'片手を床について、上げた腕の肘・手首と前腕全体を耳ラインで評価（支持腕は除外）'},
  bridge: {name:'バックブリッジ',camera:'真横から肩・腰・膝を映す。3点の一直線性を評価'},
  doubleKnee: {name:'ダブルニートゥーチェスト',camera:'真横から肩・肘・膝・かかとを映す。肘→肩の垂直性と膝→かかとの水平性を評価'},
  thighCrunch: {name:'もも上げクランチ',camera:'真横から腰・膝・かかとを映す。太ももは垂直、すねは水平か評価'}
});
const IDS = {
 left: {ear:7,shoulder:11,elbow:13,wrist:15,hip:23,knee:25,heel:29},
 right:{ear:8,shoulder:12,elbow:14,wrist:16,hip:24,knee:26,heel:30}
};
const V = p => p && Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??1)>=0.55&&(p.presence??1)>=0.55;
const pt = (p,w,h)=>({x:p.x*w,y:p.y*h});
const hypot=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function jointAngle(a,b,c){
 if(!a||!b||!c)return null;
 const ux=a.x-b.x,uy=a.y-b.y,vx=c.x-b.x,vy=c.y-b.y;
 const len=Math.hypot(ux,uy)*Math.hypot(vx,vy);
 if(len<1)return null;
 return Math.acos(Math.max(-1,Math.min(1,(ux*vx+uy*vy)/len)))*180/Math.PI;
}
export function deviationFromHorizontal(a,b){return Math.atan2(Math.abs(b.y-a.y),Math.abs(b.x-a.x))*180/Math.PI;}
export function deviationFromVertical(a,b){return Math.atan2(Math.abs(b.x-a.x),Math.abs(b.y-a.y))*180/Math.PI;}
const valid=(lm,id)=>V(lm[id]);
function candidates(lm,w,h,names){
 return ['left','right'].map(side=>{
  const indices=IDS[side];
  if(names.some(k=>!valid(lm,indices[k])))return null;
  const p=Object.fromEntries(names.map(k=>[k,pt(lm[indices[k]],w,h)]));
  const quality=Math.min(...names.map(k=>Math.min(lm[indices[k]].visibility??1,lm[indices[k]].presence??1)));
  return {side,p,quality};
 }).filter(Boolean);
}
const result=(state,label,detail,metric,opts={})=>({state,label,detail,metric,unit:'°',...opts});
const unknown=(message)=>result('unknown',message,'必要な関節をカメラに映してください',null);
const chooseSide=(arr)=>arr.sort((a,b)=>b.quality-a.quality)[0];
function backarm(lm,w,h,trackedSide=null){
 const sides=candidates(lm,w,h,['ear','shoulder','elbow','wrist']);
 if(!sides.length)return unknown('耳・肩・肘・手首が検出できません');
 // Support arm is normally below the shoulder and MUST NOT be scored.
 // A raised arm should have its wrist clearly above its own shoulder.
 // The elbow can also be above the shoulder when the wrist is mispositioned.
 // Thresholds are exploratory and require side-view recording validation.
 const ACTIVE_WRIST_MARGIN=.05*h;
 const ACTIVE_ELBOW_MARGIN=.04*h;
 // Once an arm is identified, keep checking that SAME arm even if it drops
 // below shoulder level. Otherwise the very error to detect becomes 'waiting'.
 const active=trackedSide && sides.some(s=>s.side===trackedSide)
   ? sides.filter(s=>s.side===trackedSide)
   : sides.filter(({p:{shoulder,elbow,wrist}})=>
      wrist.y < shoulder.y-ACTIVE_WRIST_MARGIN ||
      elbow.y < shoulder.y-ACTIVE_ELBOW_MARGIN);
 if(!active.length)return result('waiting','上げた腕を確認できません。反対側の腕を上げてください',
  '床についている支持腕は評価対象外です。腕の上げ始めや見切れは判定保留にします。',null,{unit:'%'});
 const outcomes=active.map(s=>{
  const {ear,shoulder,elbow,wrist}=s.p;
  const bend=jointAngle(shoulder,elbow,wrist);
  if(bend===null)return null;
  // The entire elbow-to-wrist segment is above the horizontal ear line
  // exactly when BOTH segment endpoints are above it (linear interpolation).
  // The shoulder-to-elbow segment cannot be wholly above the ear, because
  // the shoulder is anatomically below the ear in a normal pose.
  const elbowLow=(elbow.y-ear.y)/h*100;
  const wristLow=(wrist.y-ear.y)/h*100;
  const low=Math.max(elbowLow,wristLow);
  return {...s,bend,low,elbowLow,wristLow,tooLow:low>3,bent:bend<165};
 }).filter(Boolean);
 if(!outcomes.length)return unknown('上げた腕の肘角度を取得できません');
 // Evaluate ONLY raised arms. If both arms are lifted, both are evaluated.
 const bad=outcomes.some(o=>o.tooLow||o.bent);
 const worst=outcomes.sort((a,b)=>Number(b.tooLow||b.bent)-Number(a.tooLow||a.bent)||b.low-a.low)[0];
 const reasons=[];
 if(outcomes.some(o=>o.tooLow))reasons.push('上げた腕の前腕（肘〜手首）が耳ラインより下');
 if(outcomes.some(o=>o.bent))reasons.push('上げた腕の肘が曲がっている');
 const label=bad?reasons.join('・'):'上げた腕の肘〜手首は耳ライン以上・肘の伸びも基準内';
 const detail=`評価 ${outcomes.map(o=>o.side==='left'?'左':'右').join('・')}腕（支持腕は除外） / 最大下がり ${Math.max(0,...outcomes.map(o=>o.low)).toFixed(1)}% / 最小肘角 ${Math.min(...outcomes.map(o=>o.bend)).toFixed(0)}°`;
 return result(bad?'warn':'ok',label,detail,Math.max(0,...outcomes.map(o=>o.low)),{unit:'%',side:worst.side,
  guides:outcomes.map(o=>({kind:'ear',points:o.p,side:o.side,tooLow:o.tooLow,bent:o.bent})),components:outcomes});
}
function bridge(lm,w,h){
 const sides=candidates(lm,w,h,['shoulder','hip','knee']);
 if(!sides.length)return unknown('肩・腰・膝が検出できません');
 const selected=chooseSide(sides);
 const {shoulder,hip,knee}=selected.p;
 if(hypot(shoulder,hip)<w*0.04||hypot(hip,knee)<w*0.04)return unknown('関節が重なって角度を計算できません');
 const angle=jointAngle(shoulder,hip,knee);
 if(angle===null)return unknown('角度を計算できません');
 const ok=angle>=165;
 return result(ok?'ok':'warn',ok?'肩・腰・膝がほぼ一直線':'肩・腰・膝の一直線性を確認',`股関節での角度 ${angle.toFixed(1)}° / 仮基準 165°以上`,angle,
  {side:selected.side,guides:[{kind:'bridge',points:selected.p}]});
}
function shins(lm,w,h){
 // Evaluate elbow-to-shoulder verticality AND knee-to-heel horizontality
 // on each visible, same-side set of four landmarks. This is only a 2D
 // camera-level rule, not automatic floor-plane measurement.
 const sides=candidates(lm,w,h,['shoulder','elbow','knee','heel']);
 if(!sides.length)return unknown('肩・肘・膝・かかとの4点が検出できません');
 const vals=sides.map(s=>({...s,
  armDev:deviationFromVertical(s.p.elbow,s.p.shoulder),
  shinDev:deviationFromHorizontal(s.p.knee,s.p.heel),
  armLength:hypot(s.p.elbow,s.p.shoulder),
  shinLength:hypot(s.p.knee,s.p.heel)
 })).filter(s=>s.armLength>h*.035 && s.shinLength>h*.035);
 if(!vals.length)return unknown('肩と肘、または膝とかかとの距離が短すぎます');
 const tolerance=12;
 const badArm=vals.some(v=>v.armDev>tolerance);
 const badShin=vals.some(v=>v.shinDev>tolerance);
 const reasons=[];
 if(badArm)reasons.push('肘→肩が垂直から傾いています');
 if(badShin)reasons.push('膝→かかとが水平から傾いています');
 const worst=vals.slice().sort((a,b)=>Math.max(b.armDev,b.shinDev)-Math.max(a.armDev,a.shinDev))[0];
 return result(reasons.length?'warn':'ok',reasons.length?reasons.join('／'):'肘→肩は垂直・膝→かかとは水平の条件内',
  `腕の垂直ずれ 最大${Math.max(...vals.map(v=>v.armDev)).toFixed(1)}° / すねの水平ずれ 最大${Math.max(...vals.map(v=>v.shinDev)).toFixed(1)}° / 仮基準 各±${tolerance}° / 評価 ${vals.length}側`,
  Math.max(...vals.flatMap(v=>[v.armDev,v.shinDev])),
  {side:worst.side,guides:vals.map(v=>({kind:'doubleKnee',points:v.p,armBad:v.armDev>tolerance,shinBad:v.shinDev>tolerance})),components:vals});
}
function thigh(lm,w,h){
 const sides=candidates(lm,w,h,['hip','knee','heel']);
 if(!sides.length)return unknown('腰・膝・かかとが検出できません');
 const vals=sides.map(s=>({...s,
  vertical:deviationFromVertical(s.p.hip,s.p.knee),
  horizontal:deviationFromHorizontal(s.p.knee,s.p.heel),
  lenThigh:hypot(s.p.hip,s.p.knee),lenShin:hypot(s.p.knee,s.p.heel)
 })).filter(s=>s.lenThigh>h*0.035&&s.lenShin>h*0.035);
 if(!vals.length)return unknown('関節が重なって角度を計算できません');
 const worst=vals.sort((a,b)=>Math.max(b.vertical,b.horizontal)-Math.max(a.vertical,a.horizontal))[0];
 const badThigh=vals.some(v=>v.vertical>12),badShin=vals.some(v=>v.horizontal>12);
 const labels=[];
 if(badThigh)labels.push('腰→膝が垂直から傾いています');
 if(badShin)labels.push('膝→かかとが水平から傾いています');
 return result(labels.length?'warn':'ok',labels.length?labels.join('／'):'太もも垂直・すね水平の条件内です',
  `垂直ずれ 最大${Math.max(...vals.map(v=>v.vertical)).toFixed(1)}° / 水平ずれ 最大${Math.max(...vals.map(v=>v.horizontal)).toFixed(1)}° / 仮基準 各±12°`,
  Math.max(...vals.flatMap(v=>[v.vertical,v.horizontal])),
  {side:worst.side,guides:vals.map(v=>({kind:'thigh',points:v.p}))});
}
/** Evaluates only geometry, not whether target movement/hold phase has been reached. */
export function evaluateExercise(id,lm,w,h,options={}){
 if(!EXERCISES[id]||id==='plank')return unknown('種目を選択してください');
 if(!Array.isArray(lm)||!(w>0)||!(h>0))return unknown('人物を検出できません');
 switch(id){case 'backarm':return backarm(lm,w,h,options.trackedSide??null);case 'bridge':return bridge(lm,w,h);
  case 'doubleKnee':return shins(lm,w,h);case 'thighCrunch':return thigh(lm,w,h);
  default:return unknown('未対応の種目です');}
}
