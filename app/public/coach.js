import { analyzeReview } from './review.js';
import { matchSlots } from './planning.js';

const el=id=>document.getElementById(id);
function line(s) {
  const p=document.createElement('p');
  p.textContent=s;
  return p;
}
function button(label,action) {
  const b=document.createElement('button');
  b.type='button';
  b.className='text-button';
  b.textContent=label;
  b.onclick=async()=>{
    b.disabled=true;
    try {await action();}
    catch(e){if(b.isConnected) b.after(line(e.message));}
    finally{b.disabled=false;}
  };
  return b;
}
function input(field,value) {
  field.value=value;
  field.dispatchEvent(new Event('input',{bubbles:true}));
}
function choice(box,text){
  const label=document.createElement('label'), c=document.createElement('input');
  c.type='checkbox'; c.checked=true;
  label.append(c,text); box.append(label);
  return c;
}
export function calibrate(tasks,list,minutes,today) {
  if(!list||!(minutes>0 && minutes<=720)) return;
  const end=new Date(today+'T00:00:00'),start=new Date(end);
  start.setDate(start.getDate()-29);
  end.setDate(end.getDate()+1);
  const ratios=tasks.filter(t=>t.list===list&&t.completed&&t.estimateMinutes>0&&t.actualMinutes>0&&
    new Date(t.completedAt)>=start&&new Date(t.completedAt)<end)
    .map(t=>t.actualMinutes/t.estimateMinutes).sort((a,b)=>a-b);
  const n=ratios.length;
  if(n<5) return;
  const factor=(ratios[Math.floor(n/2)]+ratios[Math.floor((n-1)/2)])/2;
  return {n,minutes:Math.min(720,Math.max(1,Math.round(minutes*factor)))};
}
export function schedule(tasks,today,blocks,from,to) {
  const {tomorrow:day,suggestions}=analyzeReview(tasks,today);
  const pool=suggestions.map(s=>s.task).filter(t=>!t.slot&&t.estimateMinutes>0&&(!t.dueDate||t.dueDate>=day));
  pool.sort((a,b)=>Number(b.plannedDate===day)-Number(a.plannedDate===day));
  const slots=matchSlots(pool.map(t=>({id:t.id,minutes:t.estimateMinutes,due:t.dueDate,time:t.dueTime})),blocks,day,from,to);
  return pool.flatMap((task,i)=>slots[i].slot?[{task,slot:slots[i].slot,day}]:[]).slice(0,16);
}
export function installCoach({state,api,savePlan,newId,draftTask}) {
  const panels=[];
  function tool(id,label,show) {
    const panel=document.createElement('div');
    panel.className='coach-body';
    panel.setAttribute('aria-live','polite');
    panels.push(panel);
    el('coach-'+id).append(button(label,async()=>{
      if(panel.childNodes.length) return panel.replaceChildren();
      const box=document.createElement('div');
      panel.append(box);
      try {await show(box);}
      catch(e){box.append(line(e.message));}
    }),panel);
  }
  const reset=()=>panels.forEach(p=>p.replaceChildren());
  document.addEventListener('coach-reset',reset);
  el('task-dialog').addEventListener('close',reset);
  for(const id of ['edit-title','edit-list','edit-estimate','journal-date']) el(id).addEventListener('input',reset);
  for(const id of ['journal-prev','journal-next','journal-today']) el(id).addEventListener('click',reset);
  const host=el('coach-review'), note=el('journal-text');
  host.className='coach-card';
  const output=document.createElement('div'), stateText=line('检查 DeepSeek 配置…');
  output.className='coach-body';
  output.setAttribute('aria-live','polite');
  panels.push(output);
  const header=document.createElement('div'), title=document.createElement('strong');
  title.textContent='AI 学习教练';
  header.append(title,stateText);
  const controls=document.createElement('div');
  controls.className='coach-actions';
  const receive=document.createElement('details');
  const include=choice(host,'附上当天笔记');
  include.checked=false;
  host.prepend(header);
  host.append(controls,output,receive);
  receive.hidden=true;
  let options={};
  const post=data=>api('/api/coach','POST',data);
  function describe(request){
    if(request.kind==='extract'||request.kind==='audit')return (request.kind==='extract'?'提取待办':'交付检查')+' · '+request.note;
    if(request.kind==='split')return '拆解任务 · '+request.title;
    const [p,d,extra,left,mins]=request.facts;
    return request.goal+' · 计划 '+p+' 项，计划内完成 '+d+' 项，计划外完成 '+extra+' 项，待完成 '+left+' 项，专注 '+(mins===null?'未知':mins+' 分钟')+
      (request.note?'\n笔记 · '+request.note:'\n未附笔记');
  }
  function enableReceiver(code){
    const label=document.createElement('summary'), field=document.createElement('input'), review=document.createElement('div');
    label.textContent='接收云端一次码';
    field.placeholder='输入 12 位一次码';
    field.setAttribute('aria-label','云端一次码');
    field.value=code;
    field.autocomplete='off';
    field.oninput=()=>review.replaceChildren();
    const read=button('核对内容',async()=>{
      const code=field.value.trim().toUpperCase();
      if(!/^[A-F0-9]{12}$/.test(code))throw Error('请输入云端显示的 12 位一次码。');
      const {request,ticket}=await post({op:'receive',code});
      if(!review.isConnected||field.value.trim().toUpperCase()!==code)return;
      const approve=button('确认调用并回传',async()=>{
        approve.textContent='正在处理…';
        try {
          const {parts}=await post(request);
          if(!approve.isConnected)return;
          await post({op:'return',parts,code,ticket});
          review.replaceChildren(line('已返回云端，请在发起页面查看。'));
          field.value='';
        }finally{approve.textContent='确认调用并回传';}
      });
      review.replaceChildren(line(describe(request)),line('仅确认你本人发起的请求。将经 OpenCode Go 发送给 DeepSeek，结果通过 HTTP 返回云端。'),approve);
    });
    receive.replaceChildren(label,field,read,review);
    receive.hidden=false;
    receive.open=Boolean(code);
    if(code) receive.scrollIntoView({block:'center'});
  }
  async function connect(){
    const version=state.accountVersion;
    options={}; receive.hidden=true;
    const config=await api('/api/coach').catch(()=>null);
    if(version!==state.accountVersion)return;
    options=config||{};
    stateText.textContent=options.cloud?'DeepSeek · 需电脑确认':options.enabled?'DeepSeek · 本机已配置':config?'仅规则建议 · 未配置模型':'无法检测模型 · 请刷新';
    if(options.direct)stateText.textContent='DeepSeek · 云端直连';
    if(options.enabled && !options.direct) {
      const code=location.hash.match(/^#coach-([A-F0-9]{12})$/)?.[1]||'';
      if(code)history.replaceState(null,'',location.pathname);
      enableReceiver(code);
    }
  }
  document.addEventListener('coach-connect',connect);
  document.addEventListener('coach-reset',()=>{receive.replaceChildren();include.checked=false;options={};});
  if(state.user)void connect();
  async function offer(box,request,preview,display){
    if(!options.cloud&&!options.enabled){box.append(line(stateText.textContent));return;}
    const send=button(options.cloud?'生成一次码':'发送给 DeepSeek',async()=>{
      if(options.cloud){
        const {code}=await post({op:'create',request});
        if(!box.isConnected)return;
        const link=document.createElement('a');
        link.href='http://127.0.0.1:4321/#coach-'+code;
        link.target='_blank';link.rel='noopener noreferrer';
        link.textContent='在这台电脑确认';
        const wait=document.createElement('div');
        wait.append(line('一次码  '+code+'  ·  5 分钟有效'),link,
          line('手机上请保留此页，在电脑本机工作台 → 复盘 → 接收云端一次码，核对并确认。'),
          button('取消请求',async()=>{await post({op:'cancel',code});wait.replaceWith(send);}));
        send.replaceWith(wait);
        while(wait.isConnected){
          await new Promise(resolve=>setTimeout(resolve,3000));
          if(!wait.isConnected)return;
          try{
            const result=await post({op:'status',code});
            if(!wait.isConnected)return;
            if(result.parts){display(result.parts); wait.replaceWith(line('DeepSeek · 来自电脑端，请核对'));return;}
          }catch(e){wait.replaceWith(line(e.message),send);return;}
        }
      }else{
        send.textContent='分析中…';
        try{
          const {parts}=await post(request);
          if(box.isConnected){display(parts);send.replaceWith(line('DeepSeek · 请核对后采用'));}
        }finally{send.textContent='发送给 DeepSeek';}
      }
    });
    send.classList.add('coach-send');
    const notice=options.direct?'由云端通过 OpenCode Go 处理。网页使用 HTTP，请勿发送敏感信息。':
      options.cloud?'云端使用 HTTP，请勿发送敏感内容。新请求替换上一条。':'仅发送以上内容，经 OpenCode Go 处理。';
    box.append(line(preview),line(notice),send);
  }
  const inbox=el('ai-inbox'),paste=inbox.querySelector('textarea'),results=inbox.querySelector('div');
  const empty='未找到明确事项，请核对原文';
  paste.oninput=()=>results.replaceChildren();
  function clearInbox(){paste.value='';results.replaceChildren();inbox.open=false;}
  document.addEventListener('coach-reset',clearInbox);
  results.before(button('预览待办请求',async()=>{
    const note=paste.value.trim(),box=document.createElement('div');
    results.replaceChildren(box);
    if(!note)return box.append(line('请先粘贴文字。'));
    await offer(box,{kind:'extract',note},'只发送以下文字（最多提取 6 项）\n'+note,parts=>{
      const list=document.createElement('div');
      box.append(list);
      if(parts[0]===empty)return list.append(line(empty));
      list.append(line('逐项点开核对日期和时间，保存后才会加入任务。'));
      for(const title of new Set(parts)){
        const row=button(title+'  ↗',()=>{
          if(state.tasks.some(t=>!t.archived&&!t.completed&&t.title===title)&&!confirm('已有同名待办，仍要新建吗？'))return;
          draftTask(title);
        });
        list.append(row);
      }
    });
  }),button('清空',clearInbox));
  const clearDraft=()=>output.replaceChildren();
  for(const id of ['journal-prev','journal-next','journal-today','journal-date'])el(id).addEventListener(id==='journal-date'?'input':'click',()=>{include.checked=false;});
  note.addEventListener('input',clearDraft);
  include.onchange=clearDraft;
  const extra=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='更多练习 · 帮我起步与自测';
  const practice=document.createElement('div');
  practice.className='coach-actions';
  extra.append(summary,practice);
  controls.after(extra);
  document.addEventListener('coach-reset',()=>{extra.open=false;});
  for(const goal of ['分析学习','总结笔记','制定明日计划','帮我起步','只剩15分钟','考考我']){
    const quick=goal==='只剩15分钟',quiz=goal==='考考我',start=goal==='帮我起步';
    const special=quick||quiz||start;
    (special?practice:controls).append(button(goal,async()=>{
      const date=el('journal-date').value;
      const box=document.createElement('div');
      output.replaceChildren(box);
      box.append(button('收起',clearDraft));
      if(!date||note.disabled)return box.append(line('请等笔记加载后再试。'));
      const d=analyzeReview(state.tasks,date).daily;
      if(special){
        const items=d.pending.slice(0,6).map(t=>t.title);
        const source=quick?items.join('\n'):include.checked?note.value.trim():'';
        if(!source)return box.append(line(quick?'当天没有待完成的计划。可以换一天。':
          !note.value.trim()?(quiz?'先在当天记录写下一个知识点和它的含义。':'先在当天记录写下想做什么、卡在哪里。'):'请勾选「附上当天笔记」，再点一次。'));
        const request={kind:'review',goal,note:source,facts:[0,0,0,0,null]};
        const draft=document.createElement('div');
        await offer(box,request,goal+' · '+(quick?'只发送以下待办标题（最多六项），不附笔记':'只发送以下笔记')+'\n'+source,([idea,action])=>{
          draft.replaceChildren(line(idea));
          if(quiz){
            const answer=document.createElement('details'),label=document.createElement('summary');
            label.textContent='想好后查看参考回答';
            answer.append(label,line(action));draft.append(answer);
          }else{
            const step=el('journal-next-step');
            draft.append(line(action),button('填入下一步',()=>{
              if(note.disabled||date!==el('journal-date').value||step.value.trim())throw Error('已保留原内容，请核对日期并清空下一步后再填入。');
              if(step.maxLength>0&&action.length>step.maxLength)throw Error('建议较长，请手动摘录。');
              input(step,action);step.focus();
            }));
          }
        });
        box.append(draft);
        return;
      }
      const focus=await api('/api/focus/trends?start='+date+'&end='+date).catch(()=>null);
      if(!box.isConnected)return;
      const mins=focus?[...focus.taskDays,...focus.records].reduce((s,t)=>s+t.minutes,0):null;
      const facts=[d.planned.length,d.fulfilled.length,d.outsidePlan,d.pending.length,mins];
      const request={kind:'review',facts,goal,note:include.checked?note.value.trim():''};
      if((goal==='总结笔记'||!facts.some(Boolean))&&!request.note){
        box.append(line(note.value.trim()?'笔记默认保密。勾选「附上当天笔记」后再点一次。':'请先写下今天学了什么、遇到什么困难。只有笔记也可以用。'));
        return;
      }
      const draft=document.createElement('div');
      function display(parts){
        draft.replaceChildren(line(parts[0]),line('下一步 · '+parts[1]),button('追加到草稿',()=>{
          const step=el('journal-next-step');
          if(el('journal-date').value!==date||note.disabled)throw Error('请重新选择日期。');
          const next=[note.value,parts[0],step.value?'下一步 · '+parts[1]:''].filter(Boolean).join('\n');
          if(next.length>note.maxLength)throw Error('笔记空间不足，请先精简内容。');
          input(note,next);
          if(!step.value)input(step,parts[1]);
          include.checked=false;
        }));
      }
      if(facts.some(Boolean)){
        const local=document.createElement('details'),label=document.createElement('summary');
        label.textContent='规则建议 · 不调用模型';
        local.append(label,button('生成规则草稿',()=>display([describe({...request,note:''}).split('\n')[0],d.pending.length?'选一项未完成的任务，先做最小的一步。':'用五分钟回忆今天学到的一个要点。'])));
        box.append(local);
      }
      await offer(box,request,describe(request),display);
      box.append(draft);
    }));
  }
  tool('estimate','校准估时',box=>{
    const field=el('edit-estimate');
    const result=calibrate(state.tasks,el('edit-list').value.trim(),Number(field.value),state.day);
    if(!result) return box.append(line('请填写清单和预估，需近 30 天同清单至少 5 项已完成的预估与实际用时记录。'));
    box.append(line('同清单 '+result.n+' 项，按实际与预估比例的中位数推算。'),button('采用 '+result.minutes+' 分钟',()=>input(field,result.minutes)));
  });
  const checkSource=()=>[el('edit-title').value.trim(),el('edit-notes').value.trim(),
    '已有步骤：'+[...document.querySelectorAll('#edit-checklist-items .edit-checklist-title')].map(t=>t.value.trim()).join('、')].join('\n');
  el('edit-notes').addEventListener('input',reset);
  for(const audit of [false,true])tool(audit?'audit':'split',audit?'AI 检查遗漏':'AI 拆解任务',async box=>{
    const title=el('edit-title').value.trim();
    if(!title) return box.append(line('请先填写任务名称。'));
    const note=checkSource();
    if(audit&&!el('edit-notes').value.trim())return box.append(line('请在备注粘贴作业或交付要求，再检查遗漏。'));
    if(audit&&note.length>2000)return box.append(line('请将标题、备注与步骤精简到 2000 字以内。'));
    const draft=document.createElement('div');
    const source=line('规则模板 · 尚未调用模型');
    box.append(source,draft);
    function display(parts){
      draft.replaceChildren();
      if(audit&&parts[0]===empty)return draft.append(line('未发现明确遗漏，提交前仍请核对原文。'));
      const checks=parts.map(s=>choice(draft,s));
      draft.append(button('加入子任务草稿',()=>{
        if(audit&&note!==checkSource())throw Error('步骤已变化，请重新检查。');
        const existing=[...document.querySelectorAll('#edit-checklist-items .edit-checklist-title')];
        const seen=new Set(existing.map(i=>i.value.trim()));
        const selected=[...new Set(parts.filter((s,i)=>checks[i].checked&&!seen.has(s)))];
        if(!selected.length||selected.length+existing.length>30) throw Error('请选择不重复的步骤，总数最多 30 项。');
        el('edit-checklist-details').open=true;
        for(const s of selected){
          el('edit-checklist-add').click();
          input(el('edit-checklist-items').lastElementChild.querySelector('input[type=text]'),s);
        }
        reset();
      }));
    }
    if(audit){
      source.remove();
      return offer(box,{kind:'audit',note},'发送标题、备注和已有步骤，最多建议 6 项。\n'+note,display);
    }
    display(['写下「'+title.slice(0,40)+'」的完成标准','独立完成第一遍，标记卡点','核对结果并记录一处改进']);
    await offer(box,{kind:'split',title},'任务名「'+title+'」',parts=>{source.remove();display(parts);});
  });
  tool('plan','自动排明天',async box=>{
    const today=state.day, day=analyzeReview(state.tasks,today).tomorrow;
    const start=document.createElement('input'), end=start.cloneNode(), list=document.createElement('div');
    for(const [i,s,name] of [[start,'08:00','最早开始'],[end,'21:00','最晚结束']]){
      i.type='time'; i.value=s; i.setAttribute('aria-label',name); i.oninput=()=>list.replaceChildren();
    }
    async function preview(){
      const from=start.value,to=end.value;
      if(!from||!to||from>=to) throw Error('请检查起止时间。');
      list.replaceChildren(line('正在查找连续空档…'));
      const {blocks}=await api('/api/blocks?date='+day);
      if(!box.isConnected||from!==start.value||to!==end.value) return;
      const rows=schedule(state.tasks,today,blocks,from,to);
      list.replaceChildren();
      if(!rows.length) return list.append(line('没有可排入的任务。请检查预估、截止日期或可用空档。'));
      const checks=rows.map(({task,slot})=>choice(list,slot.startTime+'–'+slot.endTime+' '+task.title));
      const id=newId();
      list.append(button('确认排入日历',async()=>{
        const entries=rows.flatMap(({task,slot},i)=>checks[i].checked?[{type:'reschedule',id:task.id,plannedDate:day,expectedUpdatedAt:task.updatedAt,slot}]:[]);
        if(!entries.length||today!==state.day) throw Error('请选择任务并核对日期。');
        await savePlan('apply',{id,entries});
        list.replaceChildren(line('已安排 '+entries.length+' 项'),button('撤销本次安排',async()=>{
          await savePlan('undo',{id});reset();
        }));
      }));
    }
    box.append(line(day+' · 优先明日计划，再排临期待办。跳过未估时、已排时段或已过截止的任务。'),start,' 至 ',end,button('重新预览',preview),list);
    await preview();
  });
}
