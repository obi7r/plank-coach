import {measureSide,median,AlertGate} from './geometry.mjs';
// MediaPipe is dynamically imported after the user clicks Start, so buttons remain responsive even when CDN loading fails.
const SDK='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';
const WASM='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODELS=Object.freeze({
 lite:{label:'Lite（軽量）',url:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'},
 full:{label:'Full（標準・高精度）',url:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'},
 heavy:{label:'Heavy（高精度・高負荷）',url:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task'}
});
let loadedModel=null;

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
 ctx.clearRect(0,0,canvas.width,canvas.height);$('empty').hidden=false;$('start').disabled=false;$('stop').disabled=true;$('model').disabled=false;status(message);$('offset').innerHTML='--<span>%</span>';
}
function resetTracking(){gate.reset();values=[];currentSide=null;drawPoints=null;$('offset').innerHTML='--<span>%</span>';}
function beep(){if(!audio)return;const now=audio.currentTime;const osc=audio.createOscillator(),gain=audio.createGain();osc.type='sine';osc.frequency.setValueAtTime(880,now);osc.frequency.setValueAtTime(660,now+.11);gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.20,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+.27);osc.connect(gain).connect(audio.destination);osc.start(now);osc.stop(now+.28);}
async function initAudio(){audio??=new (window.AudioContext||window.webkitAudioContext)();await audio.resume();}
async function initLandmarker(){
 const modelKey=$('model').value;
 if(landmarker && loadedModel===modelKey)return;
 if(landmarker){landmarker.close();landmarker=null;loadedModel=null;}
 status('MediaPipe '+MODELS[modelKey].label+'を読み込み中…');let sdk;try{sdk=await import(SDK);}catch(error){console.error('MediaPipe SDK import failed:',error);throw new Error('MediaPipeの読み込みに失敗しました。ネット接続・ブラウザの保護設定を確認してください');}const {FilesetResolver,PoseLandmarker}=sdk;const files=await FilesetResolver.forVisionTasks(WASM);for(const delegate of ['GPU','CPU']){try{landmarker=await PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:MODELS[modelKey].url,delegate},runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.6,minPosePresenceConfidence:.6,minTrackingConfidence:.6});loadedModel=modelKey;$('engine').textContent='MediaPipe '+MODELS[modelKey].label+' · '+delegate;return;}catch(err){console.warn(delegate+' initialization failed',err);}}throw new Error('姿勢推定モデルを起動できませんでした');}
function paint(){
 const w=video.videoWidth,h=video.videoHeight;if(!w||!h)return;
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 ctx.clearRect(0,0,w,h);if(!drawPoints)return;
 const {head,shoulder,hip,knee,ankle}=drawPoints;
 ctx.lineWidth=Math.max(2,w/200);ctx.setLineDash([10,8]);ctx.strokeStyle='#50e9bd';
 ctx.beginPath();ctx.moveTo(shoulder.x,shoulder.y);ctx.lineTo(knee.x,knee.y);ctx.moveTo(shoulder.x,shoulder.y);ctx.lineTo(ankle.x,ankle.y);ctx.stroke();
 ctx.setLineDash([]);ctx.strokeStyle='#ffbd6c';ctx.beginPath();
 ctx.moveTo(head.x,head.y);for(const p of [shoulder,hip,knee,ankle])ctx.lineTo(p.x,p.y);ctx.stroke();
 for(const [p,color] of [[head,'#a9ddff'],[shoulder,'#50e9bd'],[hip,'#ffbd6c'],[knee,'#50e9bd'],[ankle,'#50e9bd']]){
   ctx.beginPath();ctx.fillStyle=color;ctx.arc(p.x,p.y,Math.max(5,w/100),0,Math.PI*2);ctx.fill();}
}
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
  if(!item){if(now-lastGood>500){resetTracking();status('5点が検出できません。頭から足首まで横から映してください','warn');}paint();return;}
  if(currentSide!==null&&currentSide!==item.side)resetTracking();currentSide=item.side;lastGood=now;drawPoints=item.points;
  if(!item.agreement){values=[];gate.reset();$('offset').innerHTML='--<span>%</span>';status('判定保留：2つの基準線で結果が一致しません','warn');paint();return;}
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
  running=true;$('model').disabled=true;numberFrames=0;frameCounter=0;fpsTime=performance.now();lastAnalyze=0;lastVideoTime=-1;lastGood=performance.now();resetTracking();$('frames').textContent='0';$('empty').hidden=true;$('stop').disabled=false;$('start').disabled=true;status('計測中・全身を映してください','on');raf=requestAnimationFrame(loop);
 }catch(err){console.error(err);stop({message:err.name==='NotAllowedError'?'カメラを許可してください':`開始できません: ${err.message}`});}finally{loading=false;}
}
$('model').addEventListener('change',()=>{
  if(running){return;}
  $('engine').textContent='MediaPipe '+MODELS[$('model').value].label;
  status('モデルを変更しました。「カメラを開始」で読み込みます');
});
// Handlers register without waiting for the remote MediaPipe SDK.
$('start').addEventListener('click',start);$('stop').addEventListener('click',()=>stop());$('test-sound').addEventListener('click',async()=>{try{await initAudio();beep();}catch{status('音声を再生できません','warn');}});
for(const [id,label,formatter] of [['rate','rate-value',v=>`${v} fps`],['threshold','threshold-value',v=>`${Number(v).toFixed(1)}%`],['hold','hold-value',v=>`${Number(v).toFixed(1)}秒`]])$(id).addEventListener('input',()=>{ $(label).textContent=formatter($(id).value);gate.reset(); });
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)stop({message:'画面を離れたためカメラを停止しました'});});window.addEventListener('pagehide',()=>stop());
