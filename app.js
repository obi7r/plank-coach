import {measureSide,median,AlertGate} from './geometry.mjs';
import {evaluateExercise,EXERCISES} from './exercise_rules.mjs';
import {BackArmTracker} from './backarm_tracker.mjs';
import {ValidationSession} from './validation.mjs';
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
const backTracker=new BackArmTracker();
const validation=new ValidationSession();
let sourceMode='camera',videoFileURL=null,selectedVideoFile=null,latestPrediction=null;
let timelineRaf=0;let timelineLastPaint=0;
let offlineBusy=false,offlineCancel=false,offlineSeek=false;
let offlineProcessed=0;
let stream=null,landmarker=null,raf=0,running=false,loading=false,lastAnalyze=0,lastVideoTime=-1,lastGood=0,numberFrames=0,frameCounter=0,fpsTime=0,lastInferenceTime=0;
let values=[],currentSide=null,audio=null,drawPoints=null,armPoints=null;
const gate=new AlertGate();
let genericPose=null,latestGuides=null,trackedArmSide=null,trackedArmLastSeen=0;
function status(message,kind=''){ $('status').textContent=message;$('status-dot').className='status-dot '+kind;$('camera-state').textContent=running?'カメラ稼働中':'待機中';document.querySelector('.live i').className=running?'on':''; }
function config(){const trigger=Number($('threshold').value);return {trigger,release:Math.max(0,trigger-2),holdMs:Number($('hold').value)*1000,clearMs:600,cooldownMs:3000};}
function stop({message='計測を停止しました'}={}){
 offlineCancel=true;offlineBusy=false;offlineSeek=false;
 video.pause();
 running=false;cancelAnimationFrame(raf);raf=0;if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}video.srcObject=null;
 lastAnalyze=0;lastVideoTime=-1;lastGood=0;values=[];gate.reset();currentSide=null;drawPoints=null;
 ctx.clearRect(0,0,canvas.width,canvas.height);$('empty').hidden=false;$('start').disabled=false;$('stop').disabled=true;$('model').disabled=false;$('exercise').disabled=false;$('source-mode').disabled=false;$('file-analysis-mode').disabled=false;$('video-file').disabled=false;armPoints=null;genericPose=null;latestGuides=null;trackedArmSide=null;trackedArmLastSeen=0;backTracker.reset();latestPrediction=null;status(message);$('offset').innerHTML='--<span>%</span>';
}
function resetTracking(){gate.reset();values=[];currentSide=null;drawPoints=null;armPoints=null;genericPose=null;latestGuides=null;trackedArmSide=null;trackedArmLastSeen=0;backTracker.reset();latestPrediction=null;$('offset').innerHTML='--<span>%</span>';}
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
 ctx.clearRect(0,0,w,h); if($('exercise').value!=='plank'){
  if(!genericPose)return;
  const lm=genericPose;
  const links=[[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,25],[25,27],[24,26],[26,28],[25,29],[26,30],[11,12],[23,24]];
  ctx.lineWidth=Math.max(2,w/200);ctx.strokeStyle='#50e9bd';ctx.setLineDash([]);
  for(const [i,j] of links){const p=lm[i],q=lm[j];if(!p||!q||(p.visibility??1)<.55||(q.visibility??1)<.55)continue;
    ctx.beginPath();ctx.moveTo(p.x*w,p.y*h);ctx.lineTo(q.x*w,q.y*h);ctx.stroke();}
  for(const i of [7,8,11,12,13,14,15,16,23,24,25,26,27,28,29,30]){const p=lm[i];if(!p||(p.visibility??1)<.55)continue;ctx.beginPath();ctx.fillStyle='#ffc174';ctx.arc(p.x*w,p.y*h,Math.max(3,w/160),0,2*Math.PI);ctx.fill();}
  // Per-exercise reference guides: level camera required for horizontal/vertical rules.
  if(latestGuides?.length){
   ctx.save();ctx.lineWidth=Math.max(2,w/220);ctx.setLineDash([12,9]);
   for(const guide of latestGuides){
    const p=guide.points;
    if(guide.kind==='ear'){
      ctx.strokeStyle='#ffd46a';ctx.beginPath();ctx.moveTo(0,p.ear.y);ctx.lineTo(w,p.ear.y);ctx.stroke();
      // Render the chosen raised arm distinctly; the supporting arm stays teal.
      ctx.setLineDash([]);ctx.lineWidth=Math.max(4,w/120);
      ctx.strokeStyle='#8aa8cb';ctx.beginPath();ctx.moveTo(p.shoulder.x,p.shoulder.y);ctx.lineTo(p.elbow.x,p.elbow.y);ctx.stroke();
      ctx.strokeStyle=guide.tooLow?'#ff6475':'#46e7b4';
      ctx.beginPath();ctx.moveTo(p.elbow.x,p.elbow.y);ctx.lineTo(p.wrist.x,p.wrist.y);ctx.stroke();
      for(const q of [p.elbow,p.wrist]){ctx.beginPath();ctx.fillStyle=q.y>p.ear.y+h*.03?'#ff6475':'#46e7b4';ctx.arc(q.x,q.y,Math.max(5,w/90),0,Math.PI*2);ctx.fill();}
      ctx.lineWidth=Math.max(2,w/220);ctx.setLineDash([12,9]);
    }else if(guide.kind==='torsoArm'){
      // Body axis extends from the shoulder toward both head and hip.
      const {head,shoulder,hip,elbow,wrist}=p;
      const dx=hip.x-head.x,dy=hip.y-head.y;
      ctx.strokeStyle='#ffd46a';ctx.beginPath();
      ctx.moveTo(head.x-dx*.6,head.y-dy*.6);
      ctx.lineTo(hip.x+dx*1.8,hip.y+dy*1.8);ctx.stroke();
      ctx.setLineDash([]);ctx.lineWidth=Math.max(4,w/130);
      ctx.strokeStyle=guide.elbowLow?'#ff6475':'#46e7b4';ctx.beginPath();
      ctx.moveTo(shoulder.x,shoulder.y);ctx.lineTo(elbow.x,elbow.y);ctx.stroke();
      ctx.strokeStyle=guide.wristLow?'#ff6475':'#46e7b4';ctx.beginPath();
      ctx.moveTo(elbow.x,elbow.y);ctx.lineTo(wrist.x,wrist.y);ctx.stroke();
      for(const [joint,bad] of [[elbow,guide.elbowLow],[wrist,guide.wristLow]]){
        ctx.fillStyle=bad?'#ff6475':'#46e7b4';ctx.beginPath();
        ctx.arc(joint.x,joint.y,Math.max(5,w/110),0,Math.PI*2);ctx.fill();
      }
      ctx.lineWidth=Math.max(2,w/220);ctx.setLineDash([12,9]);
    }else if(guide.kind==='doubleKnee'){
      // Dotted guides: vertical from elbow, horizontal from knee.
      ctx.strokeStyle='#90b9ff';ctx.beginPath();ctx.moveTo(p.elbow.x,0);ctx.lineTo(p.elbow.x,h);ctx.stroke();
      ctx.strokeStyle='#ffd46a';ctx.beginPath();ctx.moveTo(0,p.knee.y);ctx.lineTo(w,p.knee.y);ctx.stroke();
      ctx.setLineDash([]);ctx.lineWidth=Math.max(4,w/120);
      ctx.strokeStyle=guide.armBad?'#ff6475':'#46e7b4';ctx.beginPath();ctx.moveTo(p.elbow.x,p.elbow.y);ctx.lineTo(p.shoulder.x,p.shoulder.y);ctx.stroke();
      ctx.strokeStyle=guide.shinBad?'#ff6475':'#46e7b4';ctx.beginPath();ctx.moveTo(p.knee.x,p.knee.y);ctx.lineTo(p.heel.x,p.heel.y);ctx.stroke();
      ctx.lineWidth=Math.max(2,w/220);ctx.setLineDash([12,9]);
    }else if(guide.kind==='bridge'){
      ctx.strokeStyle='#ffd46a';ctx.beginPath();ctx.moveTo(p.shoulder.x,p.shoulder.y);ctx.lineTo(p.knee.x,p.knee.y);ctx.stroke();
    }else if(guide.kind==='shin'||guide.kind==='thigh'){
      ctx.strokeStyle='#ffd46a';ctx.beginPath();ctx.moveTo(0,p.knee.y);ctx.lineTo(w,p.knee.y);ctx.stroke();
      if(guide.kind==='thigh'){
        ctx.strokeStyle='#90b9ff';ctx.beginPath();ctx.moveTo(p.hip.x,0);ctx.lineTo(p.hip.x,h);ctx.stroke();
      }
    }
   }
   ctx.restore();
  }
  return;
 }
 if(!drawPoints)return;
 const {head,shoulder,hip,knee,ankle}=drawPoints;
 ctx.lineWidth=Math.max(2,w/200);ctx.setLineDash([10,8]);ctx.strokeStyle='#50e9bd';
 ctx.beginPath();ctx.moveTo(shoulder.x,shoulder.y);ctx.lineTo(knee.x,knee.y);ctx.moveTo(shoulder.x,shoulder.y);ctx.lineTo(ankle.x,ankle.y);ctx.stroke();
 ctx.setLineDash([]);ctx.strokeStyle='#ffbd6c';ctx.beginPath();
 ctx.moveTo(head.x,head.y);for(const p of [shoulder,hip,knee,ankle])ctx.lineTo(p.x,p.y);ctx.stroke();
 for(const [p,color] of [[head,'#a9ddff'],[shoulder,'#50e9bd'],[hip,'#ffbd6c'],[knee,'#50e9bd'],[ankle,'#50e9bd']]){
   ctx.beginPath();ctx.fillStyle=color;ctx.arc(p.x,p.y,Math.max(5,w/100),0,Math.PI*2);ctx.fill();}
}
function loop(now){if(!running||offlineBusy)return;
 raf=requestAnimationFrame(loop);
 if(document.hidden||video.readyState<2||(sourceMode==='file'&&video.paused))return;
 const interval=1000/Number($('rate').value);
 if(now-lastAnalyze<interval || video.currentTime===lastVideoTime)return;
 lastAnalyze=now;lastVideoTime=video.currentTime;
 analyzeFrame(now,now);
}
function analyzeFrame(timestampMs,now){
 try{
  const result=landmarker.detectForVideo(video,timestampMs);const landmarks=result.landmarks?.[0];
  numberFrames++;$('frames').textContent=String(numberFrames);
  if(now-fpsTime>=1500){$('fps-text').textContent=(1000*frameCounter/(now-fpsTime)).toFixed(1)+' fps';fpsTime=now;frameCounter=0;}frameCounter++;
  if($('exercise').value!=='plank'){
    const exerciseId=$('exercise').value;
    const measured=exerciseId==='backarm'
      ?backTracker.update(landmarks,video.videoWidth,video.videoHeight,
          sourceMode==='file'?video.currentTime*1000:now)
      :evaluateExercise(exerciseId,landmarks,video.videoWidth,video.videoHeight);
    latestPrediction=measured;
    if(sourceMode==='file'){
      validation.record(video.currentTime,measured);
      if(!offlineBusy || numberFrames%25===0)updateValidationUI();
    }
    genericPose=landmarks||null;drawPoints=null;latestGuides=measured.guides||null;
    $('metric-name').textContent=$('exercise').value==='backarm'?'頭→腰ラインからの床側ずれ率':'基準からの角度／関節角度';
    $('metric-hint').textContent=measured.detail||'研究用の仮基準。医学的な適切性を保証しません';
    $('offset').innerHTML=Number.isFinite(measured.metric)?measured.metric.toFixed(1)+'<span>'+measured.unit+'</span>':'--<span>'+measured.unit+'</span>';
    if(measured.state==='unknown'||measured.state==='waiting'){
      gate.reset();values=[];status(measured.label,measured.state==='unknown'?'warn':'');paint();return;
    }
    lastGood=now;
    const bad=measured.state==='warn';
    const decision=gate.update(bad?1:0,now,{trigger:.5,release:.1,holdMs:Number($('hold').value)*1000,clearMs:600,cooldownMs:3000});
    if(decision.sound && (sourceMode==='camera'||$('file-audio').checked))beep();
    status((decision.active?'警告: ':'')+measured.label,bad?'warn':'on');
    paint();return;
  }
  const item=measureSide(landmarks,video.videoWidth,video.videoHeight);
  if(sourceMode==='file'){
    const mapped=!item||!item.agreement?'unknown':item.signed>=config().trigger?'warn':'ok';
    validation.record(video.currentTime,{state:mapped,side:item?.side??'',phase:'',metric:item?.signed??null,unit:'%',label:mapped==='unknown'?'5点を検出できないか判定保留':mapped==='warn'?'腰が落ちています':'プランク判定'});
    if(!offlineBusy || numberFrames%25===0)updateValidationUI();
  }
  if(!item){if(now-lastGood>500){resetTracking();status('5点が検出できません。頭から足首まで横から映してください','warn');}paint();return;}
  if(currentSide!==null&&currentSide!==item.side)resetTracking();currentSide=item.side;lastGood=now;drawPoints=item.points;
  if(!item.agreement){values=[];gate.reset();$('offset').innerHTML='--<span>%</span>';status('判定保留：2つの基準線で結果が一致しません','warn');paint();return;}
  values.push(item.signed);if(values.length>5)values.shift();const smoothed=median(values);$('offset').innerHTML=smoothed.toFixed(1)+'<span>%</span>';
  // Require at least 3 accepted frames before any audio.
  if(values.length<3){status('姿勢を確認中…');paint();return;}
  const decision=gate.update(smoothed,now,config());
  if(decision.sound&&(sourceMode==='camera'||$('file-audio').checked))beep();
  if(decision.active)status('腰が落ちています！ 姿勢を戻してください','warn');
  else if(smoothed< -config().trigger)status('腰が上がっています（音は鳴りません）','warn');
  else status('計測中・フォームを確認しています','on');
  paint();
 }catch(error){console.error(error);stop({message:'解析に失敗しました。もう一度開始してください'});}
}
async function start(){
 if(loading||running)return;
 loading=true;$('start').disabled=true;status('モデルと映像を準備中…');
 try{
   sourceMode=$('source-mode').value;
   if(sourceMode==='file'&&!selectedVideoFile)throw new Error('動画ファイルを選択してください');
   await initAudio();await initLandmarker();
   video.pause();video.srcObject=null;video.controls=sourceMode==='file';
   $('empty').hidden=true; // make file video visible before play() to reduce power-saving interruptions
   if(sourceMode==='camera'){
     video.removeAttribute('src');
     stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'environment',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:60}}});
     video.srcObject=stream;
     stream.getVideoTracks()[0].addEventListener('ended',()=>{if(running)stop({message:'カメラが停止しました'});});
   }else{
     video.src=videoFileURL;video.currentTime=0;
     if(video.readyState<1){await new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>{cleanup();reject(new Error('動画のメタデータを読み込めませんでした'));},12000);
       const cleanup=()=>{clearTimeout(timer);video.removeEventListener('loadedmetadata',ok);video.removeEventListener('error',fail);};
       const ok=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(new Error('動画ファイルをデコードできません'));};
       video.addEventListener('loadedmetadata',ok,{once:true});video.addEventListener('error',fail,{once:true});
     });}
     validation.predictions=[];updateValidationUI();
   }
   const batch=sourceMode==='file' && $('file-analysis-mode').value==='offline';
   if(!batch)try{await video.play();}catch(error){
     if(sourceMode!=='file')throw error;
     // Browsers can suspend silent video.play() to save power. User can press the visible video controls.
     console.warn('File video autoplay was blocked. Use the visible play button.',error);
     status('動画の自動再生が停止されました。動画上の▶ボタンで再生してください','warn');
   }
   running=true;$('model').disabled=true;$('exercise').disabled=true;$('source-mode').disabled=true;$('file-analysis-mode').disabled=true;$('video-file').disabled=true;
   numberFrames=0;frameCounter=0;fpsTime=performance.now();lastAnalyze=0;lastVideoTime=-1;lastGood=performance.now();resetTracking();
   $('frames').textContent='0';$('empty').hidden=true;$('stop').disabled=false;$('start').disabled=true;
   status(batch?'保存済み動画を固定間隔で解析中（動画の実時間再生は不要）':sourceMode==='file'?(video.paused?'動画の再生ボタン（▶）を押すと解析が始まります':'動画解析中・正解ラベルを付けると精度を計算できます'):'計測中・'+EXERCISES[$('exercise').value].camera,video.paused&&sourceMode==='file'&&!batch?'warn':'on');
   if(batch){offlineCancel=false;offlineBusy=true;void runOfflineAnalysis().catch(err=>{console.error(err);if(!offlineCancel)stop({message:`固定間隔解析を開始できません: ${err.message}`});});}
   else raf=requestAnimationFrame(loop);
 }catch(err){console.error(err);stop({message:err.name==='NotAllowedError'?'カメラを許可してください':`開始できません: ${err.message}`});}
 finally{loading=false;}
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

function setExerciseUI(){
 const id=$('exercise').value,plank=id==='plank';
 $('metric-name').textContent=plank?'腰の上下ずれ率（5点推定）':id==='backarm'?'頭→腰ラインからの床側ずれ率':'関節角度・傾き';
 $('metric-hint').textContent=plank?'＋が腰の落ち込み / −が腰の上がり':'仮基準による判定。カメラを水平に設置';
 $('threshold').disabled=!plank;
 $('threshold').value='5';$('threshold-value').textContent=plank?'5.0%':'種目別の固定仮基準';
 $('threshold-label').textContent=plank?'腰の落ち込み閾値':'種目別の判定閾値（試験値）';
 $('exercise-guide').textContent=EXERCISES[id].camera+'。水平・垂直の評価時はカメラを傾けないでください。';
 $('exercise-notes').textContent=plank?'5点の位置関係から腰の上下を推定します。':
   '仮基準：バックアームスイングは片手支持＋片腕前方伸展を3フレーム認識して腕を固定し、頭（耳／鼻）→腰の体幹基準線から床側への逸脱5%超、肘角165°未満を判定します。バックブリッジは165°以上。ダブルニートゥーチェストは肘→肩が垂直かつ膝→かかとが水平（両方±12°）。もも上げクランチは太もも垂直・すね水平（±12°）。床面検出、撮影角度の補正、動作フェーズ判定は未対応です。';
 resetTracking();$('offset').innerHTML='--<span>'+ (plank?'%':id==='backarm'?'%':'°')+'</span>';status('種目を変更しました。「カメラを開始」で計測します');
}
$('exercise').addEventListener('change',setExerciseUI);

// Video remains on the user's device. A Blob URL is used only in this browser.
function showFileControls(){
 const file=$('source-mode').value==='file';
 $('file-controls').hidden=!file;$('validation-controls').hidden=!file;$('timeline-controls').hidden=!file;
 $('empty').textContent=file?'動画を選んで「解析を開始」してください':'横から全身が映るようにスマホを固定してください';
 $('start').textContent=file?'動画解析を開始':'カメラを開始';
}
$('source-mode').addEventListener('change',showFileControls);
$('video-file').addEventListener('change',event=>{
 const file=event.target.files?.[0];if(!file)return;
 if(!(file.type.startsWith('video/')||/\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name))){status('動画ファイルを選択してください','warn');return;}
 if(file.size>500*1024*1024){status('動画は500MB以下にしてください（端末メモリ保護）','warn');return;}
 if(videoFileURL)URL.revokeObjectURL(videoFileURL);
 selectedVideoFile=file;videoFileURL=URL.createObjectURL(file);
 validation.reset();updateValidationUI();
 video.pause();video.srcObject=null;video.src=videoFileURL;video.controls=true;video.load();
 $('empty').hidden=true;
 $('video-file-name').textContent=file.name;
 status('動画を読み込みました。種目・モデルを選んで「動画解析を開始」を押してください');
});
video.addEventListener('seeked',()=>{
 if(sourceMode==='file'&&!offlineSeek){if(running){resetTracking();lastVideoTime=-1;gate.reset();status('再生位置を変更しました。腕の追跡を再認識します（解析履歴は保持）');}updateTimelineInspect();scheduleTimelinePaint();}
});
video.addEventListener('ended',()=>{
 if(sourceMode==='file'&&running&&!offlineBusy){
   stop({message:'動画の解析が終了しました。タイムラインで各時刻の判定を確認できます'});
   $('empty').hidden=true;video.controls=true;
   updateValidationUI();
 }
});
function formatPct(v){return v===null?'—':(v*100).toFixed(1)+'%';}
function updateValidationUI(){
 scheduleTimelinePaint();
 const st=validation.stats();
 $('validation-stats').textContent=`解析 ${st.total}フレーム / 正解ラベル ${st.labels}件 / 照合 ${st.matched}件 / 未評価 ${st.unscored}件`;
 $('validation-metrics').textContent=st.matched
 ?`正解率 ${formatPct(st.accuracy)} / 適合率 ${formatPct(st.precision)} / 再現率 ${formatPct(st.recall)} / 誤警告 ${st.fp}件 / 見逃し ${st.fn}件 / 判定可能率 ${formatPct(st.coverage)}`
 :'正解ラベルと照合できる判定結果がありません。精度はまだ計算できません。';
}
for(const [id,label] of [['label-ok','ok'],['label-warn','warn'],['label-unknown','unknown']]){
 $(id).addEventListener('click',()=>{
   if(!selectedVideoFile){status('先に動画ファイルを選択してください','warn');return;}
   const ok=validation.label(video.currentTime,label);
   if(ok){scheduleTimelinePaint();$('label-feedback').textContent=`${video.currentTime.toFixed(2)}秒に「${label}」を登録しました`;updateValidationUI();}
 });
}
$('labels-file').addEventListener('change',async e=>{
 const file=e.target.files?.[0];if(!file)return;
 try{const n=validation.importCSV(await file.text());$('label-feedback').textContent=`正解CSV ${n}件を読み込みました`;updateValidationUI();}
 catch(error){$('label-feedback').textContent=`CSVエラー: ${error.message}`;}
});
function downloadLocal(name,content){
 const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
$('export-results').addEventListener('click',()=>downloadLocal('plank_coach_predictions.csv',validation.predictionsCSV()));
$('export-labels').addEventListener('click',()=>downloadLocal('plank_coach_labels.csv',validation.labelsCSV()));
$('clear-labels').addEventListener('click',()=>{validation.labels=[];$('label-feedback').textContent='正解ラベルを消去しました';updateValidationUI();});
window.addEventListener('pagehide',()=>{if(videoFileURL)URL.revokeObjectURL(videoFileURL);cancelAnimationFrame(timelineRaf);});

// Deterministic time-grid evaluation for uploaded videos. It does NOT depend on playback fps.
// Browser seeking may choose nearby decoded frames: time-grid is not a guarantee of every original frame.
const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
function waitSeek(target,token){
 return new Promise((resolve,reject)=>{
   if(token.cancelled){reject(new Error('cancelled'));return;}
   let timer;
   const done=()=>{clearTimeout(timer);video.removeEventListener('seeked',onSeek);resolve();};
   const onSeek=()=>done();
   video.addEventListener('seeked',onSeek,{once:true});
   timer=setTimeout(()=>{video.removeEventListener('seeked',onSeek);reject(new Error('動画のシークがタイムアウトしました。形式・コーデックを確認してください'));},12000);
   try{video.currentTime=target;}catch(e){clearTimeout(timer);video.removeEventListener('seeked',onSeek);reject(e);}
 });
}
async function runOfflineAnalysis(){
 const token={get cancelled(){return offlineCancel;}};
 const d=duration();const fps=Number($('rate').value);
 if(!d || !Number.isFinite(d)){status('動画の長さを取得できません。別形式をお試しください','warn');offlineBusy=false;stop({message:'解析を開始できません'});return;}
 const count=Math.min(30000,Math.ceil(d*fps));
 if(video.readyState<2){await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{cleanup();reject(new Error('動画フレームを読み込めませんでした'));},12000);
   const cleanup=()=>{clearTimeout(timer);video.removeEventListener('loadeddata',ok);video.removeEventListener('error',fail);};
   const ok=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(new Error('動画のデコードに失敗しました'));};
   video.addEventListener('loadeddata',ok,{once:true});video.addEventListener('error',fail,{once:true});
 });}
 if(d*fps>30000){status('動画が長すぎます。解析上限は3万点です','warn');stop({message:'解析上限を超えました'});return;}
 offlineProcessed=0;video.pause();video.controls=false;
 try{
   for(let i=0;i<count && running && !offlineCancel;i++){
     const t=Math.min(d-.001,i/fps);
     offlineSeek=true;
     if(Math.abs(video.currentTime-t)>.001)await waitSeek(t,token);
     if(offlineCancel||!running)break;
     // Use increasing input timestamps and preserve the trimmer's internal state.
     analyzeFrame(i*1000/fps+1, i*1000/fps+1);
     offlineProcessed++;
     if(i%5===0){status(`固定間隔解析中 ${offlineProcessed}/${count} 点 (${fps} fps指定)`, 'on');scheduleTimelinePaint();await nextPaint();}
   }
   if(!offlineCancel && running){
     offlineBusy=false;offlineSeek=false;running=false;
     $('start').disabled=false;$('stop').disabled=true;$('model').disabled=false;$('exercise').disabled=false;$('source-mode').disabled=false;$('file-analysis-mode').disabled=false;$('video-file').disabled=false;
     video.pause();video.controls=true;
     resetTracking();
     status(`固定間隔解析完了：${offlineProcessed}点。タイムラインを操作できます`, 'on');
     scheduleTimelinePaint();updateValidationUI();
   }
 }catch(err){console.error(err);if(!offlineCancel)stop({message:`固定間隔解析エラー：${err.message}`});}
 finally{offlineBusy=false;offlineSeek=false;if(running===false)video.controls=true;}
}

// --- Review already-analyzed frames without rerunning MediaPipe. ---
const timelineCanvas=$('result-timeline'),timelineCtx=timelineCanvas.getContext('2d');
const timelineSeek=$('result-seek');
const LABEL_NAMES={ok:'正常',warn:'逸脱',waiting:'動作待機',unknown:'判定不能'};
const COLOR={ok:'#48dab0',warn:'#ff7d85',waiting:'#f5c16b',unknown:'#f5c16b'};
const fmt=t=>{t=Number.isFinite(t)?Math.max(0,t):0;const m=Math.floor(t/60);return `${String(m).padStart(2,'0')}:${(t%60).toFixed(2).padStart(5,'0')}`;};
function duration(){return Number.isFinite(video.duration)&&video.duration>0?video.duration:0;}
function scheduleTimelinePaint(){
 if(timelineRaf)return;
 timelineRaf=requestAnimationFrame(()=>{timelineRaf=0;drawTimeline();updateTimelineInspect();});
}
function updateTimelineInspect(){
 const t=Number.isFinite(video.currentTime)?video.currentTime:0,d=duration();
 timelineSeek.value=String(d?Math.round(Math.min(1,t/d)*1000):0);
 $('timeline-clock').textContent=`${fmt(t)} / ${fmt(d)}`;
 const pred=validation.nearestPrediction(t,.35),truth=validation.nearestLabel(t,.35);
 const predText=pred?`${LABEL_NAMES[pred.state]??pred.state}（解析 ${fmt(pred.timeS)}）`:'未解析（この時刻付近に解析結果がありません）';
 const side=pred?.side==='left'?'左腕':pred?.side==='right'?'右腕':pred?.side||'—';
 const metric=Number.isFinite(pred?.metric)?`${pred.metric.toFixed(1)}${pred.unit||''}`:'—';
 const groundTruth=truth?`${LABEL_NAMES[truth.label]||truth.label}（登録 ${fmt(truth.timeS)}）`:'未登録';
 const comparison=pred&&truth&&['ok','warn'].includes(pred.state)&&['ok','warn'].includes(truth.label)?(pred.state===truth.label?'一致':'不一致'):'比較対象なし';
 $('timeline-inspect').textContent=`選択時刻：${fmt(t)}\n推定ラベル：${predText}\n正解ラベル：${groundTruth}\n照合：${comparison}\n評価対象：${side}　動作：${pred?.phase||'—'}\n指標：${metric}\n判定理由：${pred?.description||'—'}`;
}
function drawTimeline(){
 const d=duration(),r=timelineCanvas.getBoundingClientRect();
 if(!r.width)return;
 const px=Math.min(window.devicePixelRatio||1,2),w=Math.max(1,Math.floor(r.width*px)),h=Math.floor(90*px);
 if(timelineCanvas.width!==w||timelineCanvas.height!==h){timelineCanvas.width=w;timelineCanvas.height=h;}
 const c=timelineCtx;c.clearRect(0,0,w,h);c.fillStyle='#223540';c.fillRect(0,0,w,h);
 const top=22*px,bottom=61*px;
 c.fillStyle='#425563';c.fillRect(0,top,w,bottom-top);
 if(d){
  const sorted=[...validation.predictions].sort((a,b)=>a.timeS-b.timeS);
  for(let i=0;i<sorted.length;i++){
   const p=sorted[i],prev=sorted[i-1],next=sorted[i+1];
   // Render only the measured time window; gaps stay gray, not fabricated labels.
   const lo=Math.max(0,p.timeS-Math.min(.12,prev?(p.timeS-prev.timeS)/2:.06));
   const hi=Math.min(d,p.timeS+Math.min(.12,next?(next.timeS-p.timeS)/2:.06));
   c.fillStyle=COLOR[p.state]||COLOR.unknown;
   c.fillRect(lo/d*w,top,Math.max(1,(hi-lo)/d*w),bottom-top);
  }
  for(const p of validation.labels){
   const x=Math.min(w-1,p.timeS/d*w);c.fillStyle=COLOR[p.label]||COLOR.unknown;c.fillRect(x,67*px,Math.max(2,2*px),9*px);
  }
  const cursor=Math.min(w-1,Math.max(0,video.currentTime/d*w));
  c.strokeStyle='#ffffff';c.lineWidth=2*px;c.beginPath();c.moveTo(cursor,12*px);c.lineTo(cursor,80*px);c.stroke();
 }
 c.fillStyle='#c7dce6';c.font=`${11*px}px sans-serif`;c.textAlign='left';c.fillText('0:00',6*px,14*px);
 c.textAlign='right';c.fillText(fmt(d),w-6*px,14*px);
 c.textAlign='left';c.fillStyle='#88a7b6';c.fillText('推定ラベル',6*px,87*px);
 c.textAlign='right';c.fillText('正解ラベル（下段の短い線）',w-6*px,87*px);
}
function seekTo(t){
 if(offlineBusy)return;
 const d=duration();if(!d)return;
 const target=Math.max(0,Math.min(d,t));
 try{video.currentTime=target;}catch(err){console.warn('Cannot seek video',err);}
 updateTimelineInspect();scheduleTimelinePaint();
}
timelineSeek.addEventListener('input',()=>seekTo(duration()*Number(timelineSeek.value)/1000));
timelineCanvas.addEventListener('click',e=>{const rect=timelineCanvas.getBoundingClientRect();seekTo(duration()*(e.clientX-rect.left)/rect.width);});
timelineCanvas.addEventListener('keydown',e=>{
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seekTo(video.currentTime+(e.key==='ArrowRight'?.1:-.1));}
});
$('previous-result').addEventListener('click',()=>{
 const sorted=[...validation.predictions].sort((a,b)=>a.timeS-b.timeS);
 const p=[...sorted].reverse().find(x=>x.timeS<video.currentTime-.02);if(p)seekTo(p.timeS);
});
$('next-result').addEventListener('click',()=>{
 const p=[...validation.predictions].sort((a,b)=>a.timeS-b.timeS).find(x=>x.timeS>video.currentTime+.02);if(p)seekTo(p.timeS);
});
video.addEventListener('timeupdate',scheduleTimelinePaint);
video.addEventListener('loadedmetadata',scheduleTimelinePaint);
window.addEventListener('resize',scheduleTimelinePaint);
showFileControls();updateValidationUI();scheduleTimelinePaint();
