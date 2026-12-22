import { randomBytes } from 'node:crypto';
const home=process.env.WORKBENCH_COACH_ORIGIN || '';
const random=()=>randomBytes(18).toString('hex');
const jobs=new Map();
const ttl=300000;
export const supportsTransfer=mode=>mode.trial && mode.origin.origin===home;

// Only this subset of a draft can leave a workspace. Do not forward account metadata.
export function coachInput(data) {
  if(['extract','audit'].includes(data.kind)&&typeof data.note==='string'&&data.note.trim()&&data.note.length<=2000)
    return {kind:data.kind,note:data.note.trim()};
  if(data.kind==='split' && typeof data.title==='string' && data.title.trim() && data.title.length<=240)
    return {kind:'split',title:data.title.trim()};
  const {facts,note='',goal='分析学习'}=data;
  const specific=['帮我起步','只剩15分钟','考考我'].includes(goal);
  if(data.kind!=='review'||!(specific||['分析学习','总结笔记','制定明日计划'].includes(goal))||
     (specific && (typeof note!=='string'||!note.trim()))||
     !Array.isArray(facts)||facts.length!==5||!facts.every(n=>n===null||Number.isSafeInteger(n)&&n>=0&&n<1000000)||
     typeof note!=='string'||note.length>2000||(!facts.some(Boolean)&&!note.trim())) throw Error();
  return {kind:'review',facts,note:note.trim(),goal};
}
function purge(){
  for(const [code,job] of jobs) if(job.until<=Date.now()) jobs.delete(code);
}
setInterval(purge,30000).unref();

export function exchange(user,data){
  purge();
  if(user && data.op==='create'){
    const request=coachInput(data.request);
    for(const [id,job] of jobs) if(job.user===user) jobs.delete(id);
    if(jobs.size>=100) throw Error();
    const code=randomBytes(6).toString('hex').toUpperCase();
    jobs.set(code,{request,user,until:Date.now()+ttl});
    return {code};
  }
  const job=jobs.get(data.code);
  if(!job) throw Error();
  if(user && job.user===user && data.op==='status'){
    if(job.parts) jobs.delete(data.code);
    return {parts:job.parts||null};
  }
  if(user && job.user===user && data.op==='cancel'){
    jobs.delete(data.code);
    return {};
  }
  if(user || job.parts) throw Error();
  if(data.op==='receive' && !job.ticket){
    job.ticket=random();
    return {request:job.request,ticket:job.ticket};
  }
  if(data.op!=='return' || !job.ticket || data.ticket!==job.ticket ||
    !Array.isArray(data.parts)||data.parts.length<(['extract','audit'].includes(job.request.kind)?1:2)||
    data.parts.length>({extract:6,audit:6,split:4,review:2}[job.request.kind])||
    !data.parts.every(s=>typeof s==='string'&&s.trim()&&s.length<=120)) throw Error();
  job.parts=data.parts;
  delete job.request;
  return {};
}

// Fixed destination only. No API key, local cookie or account is sent to the cloud.
export async function transfer({code,op,ticket,parts}) {
  if(!/^[0-9A-F]{12}$/.test(code)||!['receive','return'].includes(op)) throw Error();
  const res=await fetch(home+'/api/coach-transfer',{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
    headers:{'Content-Type':'application/json',Origin:home},body:JSON.stringify({op,code,ticket,parts})});
  if(!res.ok) throw Error();
  const result=await res.json();
  if(op==='receive'){
    if(!/^[a-f0-9]{36}$/.test(result.ticket)) throw Error();
    return {request:coachInput(result.request),ticket:result.ticket};
  }
  return {};
}
