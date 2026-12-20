/**
 * Back-arm-swing phase/arm tracking and torso-relative floor-side checks.
 * This is a camera-level 2-D heuristic; it DOES NOT detect actual floor contact.
 * Coordinate input: MediaPipe normalized 2D landmarks; dimensions in pixels.
 */
const SIDE = {
  left: {ear:7,shoulder:11,elbow:13,wrist:15,hip:23,knee:25},
  right:{ear:8,shoulder:12,elbow:14,wrist:16,hip:24,knee:26}
};
const cross=(a,b)=>a.x*b.y-a.y*b.x;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const len=v=>Math.hypot(v.x,v.y);
const point=(p,w,h)=>({x:p.x*w,y:p.y*h});
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&& (p.visibility??1)>=0.55 && (p.presence??1)>=0.55;
const angle=(a,b,c)=>{
  const u=sub(a,b),v=sub(c,b),d=len(u)*len(v);
  if(d<1)return null;
  return Math.acos(Math.min(1,Math.max(-1,dot(u,v)/d)))*180/Math.PI;
};
function sidePoints(lm,side,w,h,names=['shoulder','elbow','wrist','hip','knee']){
  const ids=SIDE[side],data={};
  for(const name of names){
    const index=ids[name];
    if(!valid(lm?.[index]))return null;
    data[name]=point(lm[index],w,h);
  }
  return data;
}
const opposite=side=>side==='left'?'right':'left';
const labelSide=side=>side==='left'?'左':'右';
function startCandidate(lm,side,w,h){
  const p=sidePoints(lm,side,w,h);
  const support=sidePoints(lm,opposite(side),w,h,['shoulder','wrist']);
  if(!p||!support)return null;
  const shoulderToHip=sub(p.hip,p.shoulder),torso=len(shoulderToHip);
  if(torso<.08*w||torso>.75*w)return null;
  const forward=sub(p.shoulder,p.hip);
  const reach=dot(sub(p.wrist,p.shoulder),forward)/(torso*torso);
  const bend=angle(p.shoulder,p.elbow,p.wrist);
  const supportDrop=(support.wrist.y-support.shoulder.y)/h;
  const supportToShoulderX=Math.abs(support.wrist.x-support.shoulder.x)/w;
  // Reach forward beyond the shoulder and see the other wrist roughly beneath its shoulder.
  // Do NOT demand that the active wrist already clears a height threshold: its failure is
  // exactly what this system needs to detect.
  if(!(reach>.48 && bend!==null && bend>=150 && supportDrop>.11 && supportToShoulderX<.27))return null;
  const floorSide=cross(shoulderToHip,sub(p.knee,p.shoulder));
  if(Math.abs(floorSide)/(torso*torso)<.09)return null;
  return {side,p,support,reach,bend};
}
/** Head-to-hip reference line. Same-side ear is a head proxy, with nose fallback.
 * The measured value is signed, floor-side offset / head-to-hip length.
 * A two-dimensional side view is required; it is not an actual floor detector.
 */
function measureTracked(lm,side,w,h,tolerance=.05){
  const p=sidePoints(lm,side,w,h);
  if(!p)return {state:'unknown',label:'評価中の腕・体幹を検出できません',metric:null};
  const ear=lm?.[SIDE[side].ear];
  const headLM=valid(ear)?ear:(valid(lm?.[0])?lm[0]:null);
  if(!headLM)return {state:'unknown',label:'頭の位置が検出できません（耳または鼻を映してください）',metric:null};
  p.head=point(headLM,w,h);
  const axis=sub(p.hip,p.head),axisLength=len(axis);
  if(axisLength<.12*w)return {state:'unknown',label:'頭→腰の基準線を推定できません',metric:null};
  // Same-side knee determines which side of the reference line faces the floor.
  const kneeCross=cross(axis,sub(p.knee,p.head));
  if(Math.abs(kneeCross)<axisLength*axisLength*.05)
    return {state:'unknown',label:'床方向を判定できません。真横から撮影してください',metric:null};
  const floorSign=Math.sign(kneeCross);
  const deviation=pt=>floorSign*cross(axis,sub(pt,p.head))/(axisLength*axisLength);
  const elbowDev=deviation(p.elbow),wristDev=deviation(p.wrist);
  const worst=Math.max(elbowDev,wristDev);
  const bend=angle(p.shoulder,p.elbow,p.wrist);
  if(bend===null)return {state:'unknown',label:'肘角度を測れません',metric:null};
  const downward=worst>tolerance;
  const bent=bend<165;
  const parts=[];
  if(downward)parts.push('腕が頭→腰ラインより床側に下がっています');
  if(bent)parts.push('肘を伸ばしてください');
  return {
    state:parts.length?'warn':'ok',label:parts.length?parts.join('／'):'腕が頭→腰ライン上・肘も伸びています',
    metric:worst*100,unit:'%',detail:`${labelSide(side)}腕追跡中 / 肘 ${bend.toFixed(1)}° / 最大床側ずれ ${(worst*100).toFixed(1)}%（頭→腰長で正規化）`,
    side,downward,bent,elbowDev,wristDev,bend,
    guides:[{kind:'torsoArm',points:p,side,downward,elbowLow:elbowDev>tolerance,wristLow:wristDev>tolerance}]
  };
}

export class BackArmTracker {
  constructor(opts={}){
    this.opts={lockFrames:3,releaseFrames:8,lostMs:1500,tolerance:.05,...opts};
    this.reset();
  }
  reset(){this.activeSide=null;this.candidateSide=null;this.streak=0;this.returnFrames=0;this.lastGoodMs=null;this.phase='待機';}
  update(lm,w,h,now){
    if(!(w>0&&h>0)||!Array.isArray(lm)){
      this.phase='検出保留';return {state:'unknown',label:'人物が見つかりません',metric:null,unit:'%',phase:this.phase};
    }
    if(!this.activeSide){
      const found=['left','right'].map(s=>startCandidate(lm,s,w,h)).filter(Boolean);
      if(found.length!==1){
        this.candidateSide=null;this.streak=0;this.phase='開始姿勢を待機';
        return {state:'waiting',label:'片手で支持し、反対の腕を前方へ伸ばしてください',metric:null,unit:'%',phase:this.phase};
      }
      const side=found[0].side;
      if(this.candidateSide!==side){this.candidateSide=side;this.streak=1;}
      else this.streak++;
      if(this.streak<this.opts.lockFrames){
        this.phase='腕を識別中';
        return {state:'waiting',label:`${labelSide(side)}腕を確認中 (${this.streak}/${this.opts.lockFrames})`,metric:null,unit:'%',phase:this.phase};
      }
      this.activeSide=side;this.lastGoodMs=now;this.returnFrames=0;
    }
    const evaluated=measureTracked(lm,this.activeSide,w,h,this.opts.tolerance);
    if(evaluated.state==='unknown'){
      if(this.lastGoodMs!==null && now-this.lastGoodMs>this.opts.lostMs){
        this.reset();return {state:'waiting',label:'腕を見失いました。開始姿勢からやり直してください',metric:null,unit:'%',phase:'再認識待ち'};
      }
      return {...evaluated,unit:'%',phase:'一時的な検出保留'};
    }
    this.lastGoodMs=now;
    const p=sidePoints(lm,this.activeSide,w,h);
    const bodyArm=sidePoints(lm,opposite(this.activeSide),w,h,['shoulder','wrist']);
    // Unlock only after a sustained two-hands-down posture, not when the moving
    // arm dips momentarily during the backwards swing.
    const bothDown=!!(p&&bodyArm && p.wrist.y>p.shoulder.y+h*.12 &&
      bodyArm.wrist.y>bodyArm.shoulder.y+h*.12 &&
      Math.abs(p.wrist.x-p.shoulder.x)<w*.2);
    this.returnFrames=bothDown?this.returnFrames+1:0;
    if(this.returnFrames>=this.opts.releaseFrames){
      this.reset();return {state:'waiting',label:'1回の動作が終了しました。次の腕を伸ばしてください',metric:null,unit:'%',phase:'動作終了'};
    }
    const torso=sub(p.hip,p.shoulder);
    const forward=dot(sub(p.wrist,p.shoulder),sub(p.shoulder,p.hip))/(len(torso)**2);
    this.phase=forward>.2?'前方伸展':forward<-.2?'後方スイング':'移行中';
    return {...evaluated,phase:this.phase,side:this.activeSide,detail:`${this.phase} / ${evaluated.detail}`};
  }
}

export const backArmMath={startCandidate,measureTracked};
