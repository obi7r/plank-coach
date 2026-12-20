/** Local-only recordings and pointwise labeled-video evaluation. */
export class ValidationSession {
 constructor(){this.reset();}
 reset(){this.predictions=[];this.labels=[];}
 record(timeS,entry){
  if(!Number.isFinite(timeS)||timeS<0)return;
  const row={timeS:Number(timeS.toFixed(3)),state:entry.state,side:entry.side??'',phase:entry.phase??'',metric:Number.isFinite(entry.metric)?entry.metric:null,description:entry.label??'',unit:entry.unit??''};
  const last=this.predictions.at(-1);
  // Fast path for increasing timestamps during deterministic video scanning.
  if(last && row.timeS>last.timeS+.025 && this.predictions.length<30000){this.predictions.push(row);return;}
  const idx=this.predictions.findIndex(p=>Math.abs(p.timeS-row.timeS)<.025);
  if(idx>=0)this.predictions[idx]=row;
  else if(this.predictions.length<30000)this.predictions.push(row);
 }
 label(timeS,label){
  if(!Number.isFinite(timeS)||timeS<0||!['ok','warn','unknown'].includes(label))return false;
  const t=Number(timeS.toFixed(3));const i=this.labels.findIndex(v=>Math.abs(v.timeS-t)<.08);
  if(i>=0)this.labels[i]={timeS:t,label};
  else if(this.labels.length<5000)this.labels.push({timeS:t,label});
  return true;
 }
 importCSV(csv){
  const rows=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(rows.length<2)throw new Error('CSVにはヘッダーとデータ行が必要です');
  const headers=rows[0].split(',').map(x=>x.trim().toLowerCase());
  const ti=headers.indexOf('time_s'),li=headers.indexOf('label');
  if(ti<0||li<0)throw new Error('ヘッダーは time_s,label にしてください');
  const imported=[];
  for(const line of rows.slice(1,5002)){
   if(!line.trim())continue;
   const cols=line.split(',').map(x=>x.trim().toLowerCase());
   const t=Number(cols[ti]);
   if(cols[ti]===''||!Number.isFinite(t)||t<0||!['ok','warn','unknown'].includes(cols[li]))continue;
   imported.push({timeS:Number(t.toFixed(3)),label:cols[li]});
  }
  if(!imported.length)throw new Error('有効な行がありません。label は ok / warn / unknown です');
  this.labels=imported;return imported.length;
 }
 nearestPrediction(t,maxDiff=.35){
  let best=null,bestDelta=maxDiff+Number.EPSILON;
  for(const row of this.predictions){const d=Math.abs(row.timeS-t);if(d<bestDelta){bestDelta=d;best=row;}}
  return best;
 }
 stats(){
  const s={total:this.predictions.length,labels:this.labels.length,matched:0,tp:0,tn:0,fp:0,fn:0,unscored:0,unknownTruth:0};
  for(const truth of this.labels){
   if(truth.label==='unknown'){s.unknownTruth++;continue;}
   const pred=this.nearestPrediction(truth.timeS);
   if(!pred||!['ok','warn'].includes(pred.state)){s.unscored++;continue;}
   s.matched++;
   if(truth.label==='warn'&&pred.state==='warn')s.tp++;
   if(truth.label==='ok'&&pred.state==='ok')s.tn++;
   if(truth.label==='ok'&&pred.state==='warn')s.fp++;
   if(truth.label==='warn'&&pred.state==='ok')s.fn++;
  }
  s.accuracy=s.matched?(s.tp+s.tn)/s.matched:null;
  s.precision=s.tp+s.fp?s.tp/(s.tp+s.fp):null;
  s.recall=s.tp+s.fn?s.tp/(s.tp+s.fn):null;
  s.coverage=s.labels-s.unknownTruth?(s.matched/(s.labels-s.unknownTruth)):null;
  return s;
 }
 nearestLabel(t,maxDiff=.35){
  let best=null,bestDiff=maxDiff+Number.EPSILON;
  for(const row of this.labels){const d=Math.abs(row.timeS-t);if(d<bestDiff){bestDiff=d;best=row;}}
  return best;
 }
 predictionsCSV(){
  const lines=['time_s,prediction,active_side,phase,torso_downward_percent'];
  for(const p of this.predictions)lines.push([p.timeS,p.state,p.side,p.phase,p.metric??''].join(','));
  return lines.join('\n')+'\n';
 }
 labelsCSV(){return 'time_s,label\n'+this.labels.map(v=>`${v.timeS},${v.label}`).join('\n')+'\n';}
}
