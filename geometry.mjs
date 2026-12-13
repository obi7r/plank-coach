// Five-point, same-side, side-view plank estimate; pixels (not normalized x/y) are used.
// These geometric heuristics are NOT validated clinical posture criteria.
export const JOINTS = {
  left:  {ear:7, shoulder:11, hip:23, knee:25, ankle:27},
  right: {ear:8, shoulder:12, hip:24, knee:26, ankle:28},
};
const good = (p, min) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
  (p.visibility??1)>=min && (p.presence??1)>=min;
const point = (p,w,h) => ({x:p.x*w,y:p.y*h});
const dist = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const dot = (a,b) => a.x*b.x+a.y*b.y;
function relative(a,b,p){
  const dx=b.x-a.x,dy=b.y-a.y, len2=dx*dx+dy*dy;
  if(len2<1)return null;
  // y increases down. multiply by x direction to keep 'down' positive on either side.
  if(Math.abs(dx)<1)return null;
  return 100*(dx*(p.y-a.y)-dy*(p.x-a.x))*Math.sign(dx)/len2;
}
function sideCandidate(lm, side, width,height,threshold){
  const ids=JOINTS[side];
  const joints=Object.fromEntries(Object.entries(ids).map(([name,id])=>[name,lm[id]]));
  // Side ear is preferable for a side-on plank; nose is a fallback if the ear is hidden.
  const headLandmark=good(joints.ear,threshold) ? joints.ear : lm[0];
  const body=Object.values(ids).filter(id=>id!==ids.ear).map(id=>lm[id]);
  if(!good(headLandmark,threshold)||body.some(p=>!good(p,threshold)))return null;
  const pts={head:point(headLandmark,width,height)};
  for(const name of ['shoulder','hip','knee','ankle'])pts[name]=point(joints[name],width,height);
  const {head,shoulder,hip,knee,ankle}=pts;
  const dx=ankle.x-shoulder.x,dy=ankle.y-shoulder.y,bodyLength=dist(shoulder,ankle);
  if(Math.abs(dx)/width<.28||Math.abs(dy)/height>.4||bodyLength<.28*width)return null;
  const axis={x:dx,y:dy},projection=p=>dot({x:p.x-shoulder.x,y:p.y-shoulder.y},axis)/(bodyLength*bodyLength);
  const hp=projection(hip), kp=projection(knee),headp=projection(head);
  // Reject unlikely ordering / poorly observed joints instead of guessing a posture.
  if(hp<.13||hp>.85||kp<hp+.06||kp>1.12||headp>0.12||headp<-.8)return null;
  if(dist(head,shoulder)/bodyLength>.75||dist(hip,knee)/bodyLength>.72)return null;
  const fromKnee=relative(shoulder,knee,hip);
  const fromAnkle=relative(shoulder,ankle,hip);
  if(fromKnee===null||fromAnkle===null)return null;
  // The two independently chosen body-axis endpoints must agree on the direction.
  // If not, report uncertain, NEVER trigger an audio alert.
  const agreement = Math.abs(fromKnee-fromAnkle) <= 8 &&
    !(fromKnee>2&&fromAnkle< -2) && !(fromKnee< -2&&fromAnkle>2);
  const signed= .65*fromKnee+.35*fromAnkle;
  const quality=Math.min(...[headLandmark,...body].map(p=>Math.min(p.visibility??1,p.presence??1)));
  return {side,signed,magnitude:Math.abs(signed),quality,agreement,
    components:{shoulderKnee:fromKnee,shoulderAnkle:fromAnkle},points:pts};
}
export function measureSide(landmarks,width,height,threshold=.55){
  if(!Array.isArray(landmarks)||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return null;
  const candidates=['left','right'].map(side=>sideCandidate(landmarks,side,width,height,threshold)).filter(Boolean);
  candidates.sort((a,b)=>Number(b.agreement)-Number(a.agreement)||b.quality-a.quality);
  return candidates[0]??null;
}
export function median(values){
  if(!values.length)return null;
  const s=[...values].sort((a,b)=>a-b),m=Math.floor(s.length/2);
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}
export class AlertGate {
  constructor(){this.reset();}
  reset(){this.since=null;this.active=false;this.lastSound=-Infinity;this.goodSince=null;}
  update(value, now, {trigger=5,release=3,holdMs=400,clearMs=500,cooldownMs=3000}={}){
    if(!Number.isFinite(value)){this.reset();return {sound:false,active:false};}
    if(this.active){
      if(value<release){if(this.goodSince===null)this.goodSince=now;
        if(now-this.goodSince>=clearMs){this.active=false;this.since=null;this.goodSince=null;}
      }else this.goodSince=null;
      return {sound:false,active:this.active};
    }
    if(value>=trigger){if(this.since===null)this.since=now;
      if(now-this.since>=holdMs){this.active=true;this.goodSince=null;
        const sound=now-this.lastSound>=cooldownMs;
        if(sound)this.lastSound=now;
        return {sound,active:true};}
    }else this.since=null;
    return {sound:false,active:false};
  }
}
