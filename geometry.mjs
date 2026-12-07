// Pure computation: normalized MediaPipe landmarks are scaled to actual image geometry.
export const JOINTS = {left:[11,23,27], right:[12,24,28]};
export function measureSide(landmarks, width, height, threshold=.55) {
  if (!Array.isArray(landmarks) || !width || !height) return null;
  const candidates=[];
  for (const [side, ids] of Object.entries(JOINTS)) {
    const l=ids.map(i=>landmarks[i]);
    if (l.some(p=>!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || (p.visibility??1)<threshold || (p.presence??1)<threshold)) continue;
    const [s,h,a] = l.map(p=>({x:p.x*width,y:p.y*height}));
    const dx=a.x-s.x, dy=a.y-s.y, length2=dx*dx+dy*dy;
    const horizontal=Math.abs(dx)/width;
    if (horizontal<.28 || Math.abs(dy)/height>.4 || length2<.04*width*width) continue;
    // Oriented cross product: positive means hip is visually below shoulder-ankle line,
    // independent of whether head is on left or right of the screen.
    const cross=dx*(h.y-s.y)-dy*(h.x-s.x);
    const signed=100*cross*Math.sign(dx)/length2;
    const quality=Math.min(...l.map(p=>Math.min(p.visibility??1,p.presence??1)));
    candidates.push({side, signed, magnitude:Math.abs(signed), quality, points:{shoulder:s,hip:h,ankle:a}});
  }
  candidates.sort((a,b)=>b.quality-a.quality);
  return candidates[0]??null;
}
export function median(values) {
  if(!values.length)return null;
  const s=[...values].sort((a,b)=>a-b),m=Math.floor(s.length/2);
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}
export class AlertGate {
  constructor(){this.reset();}
  reset(){this.since=null;this.active=false;this.lastSound=-Infinity;this.goodSince=null;}
  update(value, now, {trigger=5,release=3,holdMs=400,clearMs=500,cooldownMs=3000}={}) {
    if(!Number.isFinite(value)) {this.since=null;this.goodSince=null;return {sound:false,active:this.active};}
    if (this.active) {
      if (value < release) {
        if(this.goodSince===null)this.goodSince=now;
        if(now-this.goodSince>=clearMs){this.active=false;this.since=null;this.goodSince=null;}
      } else this.goodSince=null;
      return {sound:false,active:this.active};
    }
    if (value>=trigger) {
      if(this.since===null)this.since=now;
      if(now-this.since>=holdMs){
        this.active=true;this.goodSince=null;
        const sound=now-this.lastSound>=cooldownMs;
        if(sound)this.lastSound=now;
        return {sound,active:true};
      }
    } else this.since=null;
    return {sound:false,active:false};
  }
}
