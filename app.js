import {measureSide,median,AlertGate} from './geometry.mjs';
import {FilesetResolver,PoseLandmarker} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';
const WASM='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODEL='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const $=id=>document.getElementById(id);
const video=$('video'),canvas=$('overlay'),ctx=canvas.getContext('2d');
let stream=null,landmarker=null,raf=0,running=false,loading=false,lastAnalyze=0,lastVideoTime=-1,lastGood=0,numberFrames=0,frameCounter=0,fpsTime=0,lastInferenceTime=0;
let values=[],currentSide=null,audio=null,drawPoints=null;
const gate=new AlertGate();
function status(message,kind=''){ $('status').textContent=message;$('status-dot').className='status-dot '+kind;$('camera-state').textContent=running?'カメラ稼働中':'待機中';document.querySelector('.live i').className=running?'on':''; }
function config(){const trigger=Number($('threshold').value);return {trigger,release:Math.max(0,trigger-2),holdMs:Number($('hold').value)*1000,clearMs:600,cooldownMs:3000};}
function stop({message='計測を停止しました'}={}){
 running=false;cancelAnimationFrame(raf);raf=0;if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}video.srcObject=null;
 lastAnalyze=0;lastVideoTime=-1;lastGood=0;values=[];gate.reset();currentSide=null;drawPoints=null;
 ctx.clearRect(0,0,canvas.width,canvas.height);$('empty').hidden=false;$('start').disabled=false;$('stop').disabled=true;status(message);$('offset').innerHTML='--<span>%</span>';
}
function resetTracking(){gate.reset();values=[];currentSide=null;drawPoints=null;$('offset').innerHTML='--<span>%</span>';}
function beep(){if(!audio)return;const now=audio.currentTime;const osc=audio.createOscillator(),gain=audio.createGain();osc.type='sine';osc.frequency.setValueAtTime(880,now);osc.frequency.setValueAtTime(660,now+.11);gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.20,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+.27);osc.connect(gain).connect(audio.destination);osc.start(now);osc.stop(now+.28);}
async function initAudio(){audio??=new (window.AudioContext||window.webkitAudioContext)();await audio.resume();}
async function initLandmarker(){if(landmarker)return;const files=await FilesetResolver.forVisionTasks(WASM);for(const delegate of ['GPU','CPU']){try{landmarker=await PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:MODEL,delegate},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.6,minPosePresenceConfidence:.6,minTrackingConfidence:.6});$('engine').textContent='MediaPipe Lite · '+delegate;return;}catch(err){console.warn(delegate+' initialization failed',err);}}throw new Error('姿勢推定モデルを起動できませんでした');}
function paint(){const w=video.videoWidth,h=video.videoHeight;if(!w||!h)return;if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}ctx.clearRect(0,0,w,h);if(!drawPoints)return;
 const {shoulder:s,hip:p,ankle:a}=drawPoints;ctx.lineWidth=Math.max(2,w/200);ctx.setLineDash([12,10]);ctx.strokeStyle='#48e6b4';ctx.beginPath();ctx.moveTo(s.x,s.y);ctx.lineTo(a.x,a.y);ctx.stroke();ctx.setLineDash([]);ctx.strokeStyle='#ffc06b';ctx.beginPath();ctx.moveTo(s.x,s.y);ctx.lineTo(p.x,p.y);ctx.lineTo(a.x,a.y);ctx.stroke();for(const [point,color] of [[s,'#48e6b4'],[p,'#ffc06b'],[a,'#48e6b4']]){ctx.beginPath();ctx.fillStyle=color;ctx.arc(point.x,point.y,Math.max(5,w/100),0,Math.PI*2);ctx.fill();}}
function loop(now){if(!running)return;
 raf=requestAnimationFrame(loop);
 if(document.hidden||video.readyState<2)return;
 const interval=1000/Number($('rate').value);
 if(now-lastAnalyze<interval || video.currentTime===lastVideoTime)return;
 lastAnalyze=now;lastVideoTime=video.currentTime;
 try{
  const result=landmarker.detectForVideo(video,now);const item=measureSide(result.landmarks?.[0],video.videoWidth,video.videoHeight);
  numberFrames++;$('frames').textContent=String(numberFrames);
  if(now-fpsTime>=1500){$('fps-text').textContent=(1000*frameCounter/(now-fpsTime)).toFixed(1)+' fps';fpsTime=now;frameCounter=0;}frameCounter++;
  if(!item){if(now-lastGood>500){resetTracking();status('身体が検出できません。横から全身を映してください','warn');}paint();return;}
  if(currentSide!==null&&currentSide!==item.side)resetTracking();currentSide=item.side;lastGood=now;drawPoints=item.points;
  values.push(item.signed);if(values.length>5)values.shift();const smoothed=median(values);$('offset').innerHTML=smoothed.toFixed(1)+'<span>%</span>';
  // Require at least 3 accepted frames before any audio.
  if(values.length<3){status('姿勢を確認中…');paint();return;}
  const decision=gate.update(smoothed,now,config());
  if(decision.sound)beep();
  if(decision.active)status('腰が落ちています！ 姿勢を戻してください','warn');
  else if(smoothed< -config().trigger)status('腰が上がっています（音は鳴りません）','warn');
  else status('計測中・フォームを確認しています','on');
  paint();
 }catch(error){console.error(error);stop({message:'解析に失敗しました。もう一度開始してください'});}
}
async function start(){if(loading||running)return;loading=true;$('start').disabled=true;status('モデルとカメラを準備中…');
 try{
  await initAudio();await initLandmarker();
  stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'environment',width:{ideal:640},height:{ideal:480},frameRate:{ideal:15,max:20}}});
  video.srcObject=stream;await video.play();stream.getVideoTracks()[0].addEventListener('ended',()=>{if(running)stop({message:'カメラが停止しました'});});
  running=true;numberFrames=0;frameCounter=0;fpsTime=performance.now();lastAnalyze=0;lastVideoTime=-1;lastGood=performance.now();resetTracking();$('frames').textContent='0';$('empty').hidden=true;$('stop').disabled=false;$('start').disabled=true;status('計測中・全身を映してください','on');raf=requestAnimationFrame(loop);
 }catch(err){console.error(err);stop({message:err.name==='NotAllowedError'?'カメラを許可してください':`開始できません: ${err.message}`});}finally{loading=false;}
}
$('start').addEventListener('click',start);$('stop').addEventListener('click',()=>stop());$('test-sound').addEventListener('click',async()=>{try{await initAudio();beep();}catch{status('音声を再生できません','warn');}});
for(const [id,label,formatter] of [['rate','rate-value',v=>`${v} fps`],['threshold','threshold-value',v=>`${Number(v).toFixed(1)}%`],['hold','hold-value',v=>`${Number(v).toFixed(1)}秒`]])$(id).addEventListener('input',()=>{ $(label).textContent=formatter($(id).value);gate.reset(); });
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)stop({message:'画面を離れたためカメラを停止しました'});});window.addEventListener('pagehide',()=>stop());
