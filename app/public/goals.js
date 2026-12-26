// Shared with the Android offline page at build time.
export function stagePlan(title,start,end){
  const first=Date.parse(start),span=(Date.parse(end)-first)/86400000;
  if(!title.trim()||!Number.isInteger(span)||span<0||!/^\d{4}-\d\d-\d\d$/.test(end))return [];
  const steps=/考试|备考|考研|四六级|四级|六级|雅思|托福|复习/.test(title)?
    ['做一次摸底，列出三个薄弱点','完成第一轮知识梳理','针对薄弱点做专项练习','限时模拟并订正错题','回顾错题，核对考试准备']:
    /论文|报告|作业|设计|项目|答辩|作品|开发/.test(title)?
    ['核对交付要求，列出验收清单','整理材料并确定大纲','完成可展示的初稿','对照要求检查并修改','提交成果并确认收到']:
    /读完|阅读|看书|学会|课程|学习/.test(title)?
    ['列出章节，试学第一节','完成前四分之一并记下疑问','完成过半，尝试独立复述','完成剩余内容并补齐遗漏','合上资料，写出三个关键收获']:
    ['写下完成标准，做第一步','完成首个小成果','检查一半进度，调整后续安排','解决剩余阻碍','对照标准验收并记录结果'];
  const slots=span===0?[4]:span===1?[0,4]:span<5?[0,2,4]:span<13?[0,2,3,4]:[0,1,2,3,4];
  return slots.map((index,i)=>({
    title:title.trim()+' · '+steps[index],
    plannedDate:new Date(first+86400000*Math.round(span*i/Math.max(1,slots.length-1))).toISOString().slice(0,10)
  }));
}
function stageEditor(box,title,start,end,plan){
  box.replaceChildren();
  const stages=plan??stagePlan(title,start,end);
  if(!stages.length){box.textContent='请填写目标名称，截止日期选今天或以后。';return false;}
  const hint=document.createElement('small');
  hint.textContent='建议计划 · 可直接修改或移除。确认后生成普通任务，不占用固定时段。';
  box.append(hint);
  for(const stage of stages){
    const row=document.createElement('div'),name=document.createElement('input'),date=document.createElement('input'),remove=document.createElement('button');
    row.className='stage-row';
    name.value=stage.title;name.maxLength=240;name.required=true;name.setAttribute('aria-label','阶段任务');
    date.type='date';date.value=stage.plannedDate;date.min=start;date.max=end;date.required=true;date.setAttribute('aria-label','计划日期');
    remove.type='button';remove.textContent='移除';remove.onclick=()=>{row.remove();if(!box.querySelector('.stage-row'))box.replaceChildren();box.dispatchEvent(new Event('change'));};
    row.append(name,date,remove);box.append(row);
  }
  return true;
}
function readStages(box){
  return [...box.querySelectorAll('.stage-row')].map(row=>{
    const [name,date]=row.querySelectorAll('input');
    return {title:name.value.trim(),plannedDate:date.value};
  });
}
function replanGoal(title,today,deadline,items,save){
  const dialog=document.createElement('dialog');
  dialog.className='replan';
  dialog.setAttribute('aria-label','重排剩余任务');
  dialog.innerHTML='<form><strong></strong><label>目标日期<input type="date" required max="9999-12-31"></label><small>从今天排到目标日。改目标日期会重新分配，也可逐项微调。已完成、定时和重复任务保持原样。</small><section></section><p role="status"></p><footer><button type="button">取消</button><button type="submit">确认重排</button></footer></form>';
  const form=dialog.querySelector('form'),end=form.querySelector('input'),list=form.querySelector('section'),msg=form.querySelector('p'),[cancel,submit]=form.querySelectorAll('button');
  form.querySelector('strong').textContent='重排 · '+title;
  const rows=items.filter(t=>!t.fixed).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
  end.min=today;
  end.value=deadline>=today?deadline:new Date(Date.parse(today)+86400000*7).toISOString().slice(0,10);
  function preview(){
    list.replaceChildren();submit.disabled=true;
    if(!rows.length){msg.textContent='没有可移动的任务。';return;}
    if(rows.length>40){msg.textContent='单次最多重排 40 项，请先拆分目标。';return;}
    if(!end.value||!end.validity.valid){msg.textContent='请选择今天或以后的日期。';return;}
    const span=Date.parse(end.value)-Date.parse(today);
    rows.forEach((t,i)=>{
      const label=document.createElement('label'),name=document.createElement('span'),old=document.createElement('small'),input=document.createElement('input');
      name.textContent=t.title;old.textContent='原计划 · '+(t.date||'未定');name.append(old);
      input.type='date';input.min=today;input.max=t.limit&&t.limit<end.value?t.limit:end.value;input.required=true;
      input.value=new Date(Date.parse(today)+Math.round(span/86400000*i/Math.max(rows.length-1,1))*86400000).toISOString().slice(0,10);
      if(input.value>input.max)input.value=input.max;
      label.append(name,input);list.append(label);
    });
    submit.disabled=false;msg.textContent=rows.length+' 项可调整'+(items.length>rows.length?' · '+(items.length-rows.length)+' 项保持不动':'');
  }
  end.onchange=preview;preview();
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault();};
  dialog.onclose=()=>dialog.remove();
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled||!form.reportValidity())return;
    const moves=Array.from(list.querySelectorAll('input'),(input,i)=>({id:rows[i].id,plannedDate:input.value,expectedUpdatedAt:rows[i].version}));
    cancel.disabled=submit.disabled=end.disabled=true;list.inert=true;
    try{await save(end.value,moves);dialog.close();}
    catch(err){msg.textContent=err.message||'未能保存，请刷新后重试。';cancel.disabled=submit.disabled=end.disabled=false;list.inert=false;}
  };
  document.body.append(dialog);dialog.showModal();return dialog;
}
function tide(){
  const h=new Date().getHours();
  document.documentElement.dataset.light=h<6||h>=19?'night':h<10?'dawn':'day';
}
tide();setInterval(tide,60000);
function stageTrack(parent,items){
  const track=document.createElement('div');track.className='stage-track';
  track.setAttribute('aria-hidden','true');
  let next=true;
  for(const t of items.slice().sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))){
    const mark=document.createElement('i');
    mark.className=t.done?'passed':next?'next':'';
    if(!t.done)next=false;
    mark.title=t.title;track.append(mark);
  }
  parent.append(track);
}
function weekDraft(today,tasks,save,budget){
  const dlg=document.createElement('dialog');dlg.className='replan week-draft';
  dlg.setAttribute('aria-label','智能周计划');
  dlg.innerHTML='<form><strong>未来 7 天</strong><label>每天可用时间<select><option value="30">30 分钟</option><option value="60" selected>1 小时</option><option value="120">2 小时</option><option value="180">3 小时</option></select></label><small>只安排待定或逾期的任务。未估时按 30 分钟计算。改时间会重算建议。</small><section></section><p role="status"></p><footer><button type="button">取消</button><button type="submit">确认安排</button></footer></form>';
  const form=dlg.querySelector('form'),select=form.querySelector('select'),list=form.querySelector('section'),msg=form.querySelector('p'),[cancel,submit]=form.querySelectorAll('button');
  const dates=Array.from({length:7},(_,i)=>new Date(Date.parse(today)+86400000*i).toISOString().slice(0,10));
  const candidates=tasks.filter(t=>!t.fixed&&(!t.day||t.day<today)).sort((a,b)=>(a.limit||'9999').localeCompare(b.limit||'9999')||Number(!!b.goal)-Number(!!a.goal));
  const minutes=t=>t.minutes||30;
  let limits=[],moves=[];
  function preview(){
    list.replaceChildren();moves=[];
    const days=dates.map((day,i)=>({day,cap:limits[i]??Number(select.value),used:tasks.filter(t=>t.day===day).reduce((n,t)=>n+minutes(t),0),rows:[]}));
    for(const t of candidates){
      if(moves.length===16)break;
      const slot=days.filter(d=>d.used+minutes(t)<=d.cap&&(!t.limit||d.day<=t.limit)).sort((a,b)=>a.used/a.cap-b.used/b.cap)[0];
      if(!slot)continue;
      slot.used+=minutes(t);slot.rows.push(t);moves.push({t,day:slot.day});
    }
    function count(){
      const n=moves.filter(m=>m.check.checked).length;
      submit.disabled=!n;submit.textContent=n?'安排 '+n+' 项':'暂无可排';
      msg.textContent=!candidates.length?'没有待定或逾期的可排任务。已安排的日期保持不变。':candidates.length>moves.length?'有 '+(candidates.length-moves.length)+' 项因截止日、容量或单批 16 项上限未排入。':'取消勾选即可保留原安排。';
    }
    for(const d of days){
      const group=document.createElement('div'),head=document.createElement('b');
      group.append(head);list.append(group);
      const redraw=()=>{head.textContent=(d.day===today?'今天':d.day.slice(5).replace('-','/'))+'　'+(d.used-moves.filter(m=>m.day===d.day&&!m.check.checked).reduce((n,m)=>n+minutes(m.t),0))+' / '+d.cap+' 分钟';};
      for(const m of moves.filter(m=>m.day===d.day)){
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';check.checked=true;m.check=check;check.onchange=()=>{redraw();count()};
        label.append(check,document.createTextNode(m.t.title+' · '+minutes(m.t)+' 分钟'));group.append(label);
      }
      redraw();
    }
    count();
  }
  cancel.onclick=()=>dlg.close();dlg.oncancel=e=>{if(cancel.disabled)e.preventDefault()};dlg.onclose=()=>dlg.remove();
  select.onchange=preview;
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;
    submit.disabled=cancel.disabled=select.disabled=true;list.inert=true;
    try{await save(moves.filter(m=>m.check.checked));dlg.close()}
    catch(err){msg.textContent=err.message||'请刷新后再试';cancel.disabled=false;}
  };
  document.body.append(dlg);dlg.showModal();
  if(!budget)return preview();
  submit.disabled=select.disabled=true;msg.textContent='正在读取时间预算…';
  Promise.all(dates.map(budget)).then(values=>{
    if(!dlg.open)return;
    limits=values;select.disabled=false;
    form.querySelector('small').textContent+=' 已设预算的日期优先使用原预算。';preview()
  }).catch(()=>{msg.textContent='时间预算未能读取，请刷新后重试。'});
}
// End shared stages.
export {weekDraft};
const shortDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const goalsPath = "/api/goals";
const goalPath = (id) => `${goalsPath}/${encodeURIComponent(id)}`;

function node(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label !== undefined) element.textContent = label;
  return element;
}

function countProgress(tasks) {
  const counts = new Map();
  for (const task of tasks) {
    if (!task.goalId || (task.archived && !task.completed)) continue;
    const count = counts.get(task.goalId) ?? { total: 0, completed: 0 };
    count.total++;
    if (task.completed) count.completed++;
    counts.set(task.goalId, count);
  }
  return counts;
}

export function installGoals({ api, newId, save, viewTasks }) {
  const panel = document.getElementById("goals-panel");
  panel.innerHTML = `
    <details class="goals-disclosure">
      <summary class="goals-summary">
        <span class="goals-title">目标进度</span>
        <span id="goals-count"></span>
      </summary>
      <div class="goals-body">
        <button type="button" class="secondary-button" id="goals-create"
          aria-haspopup="dialog" aria-controls="goals-dialog">新建目标</button>
        <p class="goals-muted" id="goals-empty">暂无进行中的目标。在任务的「关联目标」中选择目标，即可汇总进度。</p>
        <ul class="goals-list" id="goals-active"></ul>
        <details class="goals-archive" id="goals-archive" hidden>
          <summary id="goals-archive-heading">已归档目标</summary>
          <ul class="goals-list" id="goals-archived"></ul>
        </details>
        <p class="goals-muted" id="goals-progress-note" hidden>归档的任务仅在已完成时计入进度。</p>
        <p class="goals-status" id="goals-status" role="status"></p>
      </div>
    </details>
    <dialog class="task-dialog goals-dialog" id="goals-dialog" aria-labelledby="goals-dialog-heading">
      <form>
        <h2 id="goals-dialog-heading"></h2>
        <div class="field">
          <label for="goals-name">目标名称</label>
          <input id="goals-name" type="text" maxlength="120" autocomplete="off" required autofocus>
        </div>
        <div class="field">
          <label for="goals-date">目标日期（可选）</label>
          <input id="goals-date" type="date" min="0001-01-01" max="9999-12-31">
        </div>
        <button type="button" class="text-button" id="goals-preview">预览阶段计划</button>
        <button type="button" class="secondary-button" id="goals-ai">AI 拆分目标</button>
        <small id="goals-info">AI 仅发送目标名称与日期给 DeepSeek，预览后再保存。普通预览不使用 AI。</small>
        <div id="goals-stages"></div>
        <p class="form-message" id="goals-editor-message" role="alert"></p>
        <div class="dialog-actions">
          <button class="secondary-button" id="goals-cancel" type="button">取消</button>
          <button class="primary-button" id="goals-save" type="submit">保存目标</button>
        </div>
      </form>
    </dialog>`;

  const byId = (name) => panel.querySelector(`#goals-${name}`);
  const disclosure = panel.querySelector(".goals-disclosure");
  const archive = byId("archive");
  const create = byId("create");
  const dialog = byId("dialog");
  const titleInput = byId("name");
  const dateInput = byId("date");
  const editorMessage = byId("editor-message");
  const status = byId("status");
  let context = { user: null, visible: false, goals: [], tasks: [] };
  let editor = null;
  let pending = null;
  let renderedKey = null;

  const canAct = () => Boolean(context.user && context.visible && !pending);
  const actionButton = (id, action) => panel.querySelector(
    `[data-goal-id="${CSS.escape(id)}"][data-goal-action="${action}"]`,
  );

  function openEditor(goal) {
    if (!canAct() || dialog.open) return;
    editor = { id: goal?.id ?? newId(), goal };
    byId("ai").hidden=byId("info").hidden=byId("preview").hidden=Boolean(goal);
    clearStages();
    byId("dialog-heading").textContent = goal ? "编辑目标" : "新建目标";
    titleInput.value = goal?.title ?? "";
    titleInput.setCustomValidity("");
    dateInput.value = goal?.targetDate ?? "";
    editorMessage.textContent = "";
    status.textContent = "";
    dialog.showModal();
  }

  let replanner;
  function taskRow(goal, count) {
    const item = node("li", "goals-row");
    const details = node("div", "goals-row-details");
    const title = node("h3", "", goal.title);
    details.append(title);
    if (goal.targetDate) {
      const date = new Date(`${goal.targetDate}T00:00:00Z`);
      const format = goal.targetDate.slice(0, 4) === context.today?.slice(0, 4) ? shortDate : fullDate;
      const time = node("time", "", format.format(date));
      time.dateTime = goal.targetDate;
      const dateLine = node("p", "goals-muted", "目标日期 ");
      dateLine.append(time);
      details.append(dateLine);
    }

    if (count?.total) {
      const label = `已完成 ${count.completed} / ${count.total} 项任务`;
      const progress = node("progress", "review-progress goals-progress");
      progress.max = count.total;
      progress.value = count.completed;
      progress.setAttribute("aria-label", `${goal.title} · ${label}`);
      details.append(node("p", "goals-muted goals-progress-label", label), progress);
      stageTrack(details,context.tasks.filter(t=>t.goalId===goal.id&&(!t.archived||t.completed)).map(t=>({done:t.completed,title:t.title,date:t.plannedDate})));
    } else {
      details.append(node("p", "goals-muted", "暂无计入进度的任务"));
    }

    const actions = node("div", "goals-actions");
    function button(action, label, handler) {
      const control = node("button", "text-button", label);
      control.type = "button";
      control.dataset.goalId = goal.id;
      control.dataset.goalAction = action;
      control.setAttribute("aria-label", `${label}「${goal.title}」`);
      control.addEventListener("click", handler);
      actions.append(control);
    }
    button("tasks", "查看任务", () => {
      if (context.user && context.visible) viewTasks(goal.id);
    });
    if(!goal.archived&&count?.total>count?.completed)button("replan","重排",()=>{
      if(!canAct())return;
      const items=context.tasks.filter(t=>t.goalId===goal.id&&!t.archived&&!t.completed).map(t=>({
        id:t.id,title:t.title,date:t.plannedDate,version:t.updatedAt,limit:t.dueDate,
        fixed:t.slot||t.repeat&&t.repeat!=="none"||t.dueDate&&t.dueDate<context.today
      }));
      replanner=replanGoal(goal.title,context.today,goal.targetDate,items,async(targetDate,moves)=>{
        if(!canAct()||!replanner.open)throw Error("请重新打开目标。");
        await save("PATCH",goalPath(goal.id),{targetDate,moves,expectedUpdatedAt:goal.updatedAt});
        announce("已更新目标日期和剩余任务。");
      });
    });
    button("edit", "编辑", () => openEditor(goal));
    const action = goal.archived ? "restore" : "archive";
    const label = goal.archived ? "恢复" : "归档";
    button(action, label, async () => {
      const result = await persist("PATCH", goalPath(goal.id), { archived: !goal.archived }, `目标已${label}。`, status);
      if (result && document.activeElement === document.body && context.visible) {
        const next = goal.archived && actionButton(goal.id, "archive");
        (next || create).focus();
      }
    });
    item.append(details, actions);
    return item;
  }

  function paint() {
    panel.hidden = !context.user;
    const counts = countProgress(context.tasks);
    const key = JSON.stringify([context.today, context.goals.map((goal) => [
      goal.id, goal.title, goal.targetDate, goal.archived, counts.get(goal.id),
    ])]);
    if (key !== renderedKey) {
      renderedKey = key;
      const focused = document.activeElement?.dataset;
      const active = [];
      const archived = [];
      for (const goal of context.goals) {
        (goal.archived ? archived : active).push(taskRow(goal, counts.get(goal.id)));
      }
      byId("active").replaceChildren(...active);
      byId("archived").replaceChildren(...archived);
      byId("count").textContent = active.length ? `${active.length} 个进行中` : "";
      byId("empty").hidden = Boolean(active.length);
      byId("archive-heading").textContent = `已归档目标（${archived.length}）`;
      archive.hidden = !archived.length;
      if (!archived.length) archive.open = false;
      byId("progress-note").hidden = !counts.size;
      if (focused?.goalAction && context.visible) {
        const control = actionButton(focused.goalId, focused.goalAction);
        if (control?.closest(".goals-archive") && !archive.open) create.focus();
        else (control ?? create).focus();
      }
    }
    create.disabled = !canAct();
    for (const button of panel.querySelectorAll("[data-goal-action]:not([data-goal-action=tasks])")) {
      button.disabled = !canAct();
    }
    titleInput.disabled = dateInput.disabled = byId("save").disabled = byId("cancel").disabled = Boolean(pending);
  }

  function announce(message, error = false) {
    status.textContent = message;
    status.classList.toggle("goals-status-error", error);
  }

  async function persist(method, path, body, notice, errorTarget) {
    if (!canAct()) return false;
    const operation = {};
    pending = operation;
    announce("");
    errorTarget.textContent = "";
    paint();
    try {
      const { goal } = await save(method, path, body);
      if (pending !== operation) return false;
      const current = context.goals.find(({ id }) => id === goal.id);
      if (!current) context.goals = [...context.goals, goal];
      else if (current.updatedAt <= goal.updatedAt) {
        context.goals = context.goals.map((entry) => entry.id === goal.id ? goal : entry);
      }
      announce(notice);
      return true;
    } catch (error) {
      if (pending === operation) {
        const message = error.message || "暂时无法更新目标，请重试。";
        if (errorTarget === status) announce(message, true);
        else errorTarget.textContent = message;
      }
      return false;
    } finally {
      if (pending === operation) {
        pending = null;
        paint();
      }
    }
  }

  create.addEventListener("click", () => openEditor());
  const stages=byId("stages");
  let revision=0;
  function clearStages(){
    revision++;byId("ai").disabled=false;byId("ai").hidden=Boolean(editor?.goal);
    editorMessage.textContent="";
    stages.replaceChildren();byId("save").textContent="保存目标";
    byId("preview").textContent="预览阶段计划";
  }
  for(const field of [titleInput,dateInput])field.addEventListener('input',clearStages);
  stages.onchange=()=>{if(!stages.querySelector('.stage-row'))clearStages();};
  byId("ai").onclick=async()=>{
    if(pending||!canAct()||!dialog.open||editor?.goal)return;
    const title=titleInput.value.trim(),end=dateInput.value,start=context.today;
    if(!stagePlan(title,start,end).length){editorMessage.textContent="请填名称和今天或以后的日期。";return;}
    const draft=editor,version=++revision;
    const valid=()=>dialog.open&&draft===editor&&version===revision&&!pending&&canAct();
    byId("ai").disabled=true;editorMessage.textContent="正在生成阶段建议…";
    try{
      const config=await api("/api/coach");
      if(!valid())return;
      if(!config.enabled)throw Error();
      const {parts}=await api("/api/coach","POST",{kind:"split",title:"长期目标："+title+"。从 "+start+" 到 "+end+"，按先后顺序安排可检查的里程碑"});
      if(!valid())return;
      const span=(Date.parse(end)-Date.parse(start))/86400000;
      const plan=parts.map((part,i)=>({title:part,plannedDate:new Date(Date.parse(start)+86400000*Math.round(span*i/(parts.length-1))).toISOString().slice(0,10)}));
      stageEditor(stages,title,start,end,plan);
      byId("ai").hidden=true;byId("save").textContent="确认并加入任务";byId("preview").textContent="取消阶段计划";
      editorMessage.textContent="AI 草稿 · 日期按剩余天数分配，请核对后再保存。";
    }catch{if(valid())editorMessage.textContent="AI 暂不可用，可点「预览阶段计划」用规则生成。";}
    finally{if(valid())byId("ai").disabled=false;}
  };
  byId("preview").onclick=()=>{
    if(pending)return;
    if(stages.querySelector('.stage-row'))return clearStages();
    clearStages();
    if(stageEditor(stages,titleInput.value,context.today,dateInput.value)){
      byId("ai").hidden=true;byId("save").textContent="确认并加入任务";
      byId("preview").textContent="取消阶段计划";
    }
  };
  byId("cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open || !editor) return;
    const invoker = editor.goal && actionButton(editor.id, "edit");
    editor = null;
    if (context.visible && disclosure.open) (invoker || create).focus();
  });
  titleInput.addEventListener("input", () => titleInput.setCustomValidity(""));
  dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editor || !dialog.open || !canAct()) return;
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.setCustomValidity("请输入目标名称。");
      titleInput.reportValidity();
      return;
    }
    const draft = editor;
    const targetDate = dateInput.value || null;
    const original = draft.goal ?? context.goals.find(({ id }) => id === draft.id);
    let saved;
    if (original) {
      const fields = {};
      if (title !== original.title) fields.title = title;
      if (targetDate !== original.targetDate) fields.targetDate = targetDate;
      saved = !Object.keys(fields).length
        || await persist("PATCH", goalPath(draft.id), fields, "目标已保存。", editorMessage);
    } else {
      const plan=readStages(stages);
      if(plan.some(p=>!p.title)){editorMessage.textContent="请填写阶段名称或移除空行。";return;}
      saved = await persist("POST", goalsPath, { id: draft.id, title, targetDate, stages:plan },
        plan.length?"已创建目标和 "+plan.length+" 项任务。":"目标已创建。", editorMessage);
    }
    if (saved && editor === draft && dialog.open) dialog.close();
  });

  return {
    setContext({ user, today, visible, goals = [], tasks = [] }) {
      if(context.user!==user||!visible)replanner?.close();
      if (context.user !== user) {
        pending = null;
        editor = null;
        titleInput.value = "";
        dateInput.value = "";
        editorMessage.textContent = "";
        disclosure.open = false;
        archive.open = false;
        announce("");
      } else if (!visible && dialog.open) {
        editor = null;
      }
      if (!editor && dialog.open) dialog.close();
      context = { user, today, visible, goals: user ? goals : [], tasks: user ? tasks : [] };
      paint();
    },
  };
}
