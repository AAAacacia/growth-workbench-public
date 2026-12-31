// Executed by the private desktop action window. No JavaScript bridge.
async function widgetUpdate(input){
 const {day,row,user,title,id}=input
 const time=new Date()
 const today=[time.getFullYear(),String(time.getMonth()+1).padStart(2,'0'),String(time.getDate()).padStart(2,'0')].join('-')
 if(today!==day)throw Error('expired')
 const planned=input.planDay??day
 if(!/^\d{4}-\d{2}-\d{2}$/.test(planned)||planned<today||!Number.isFinite(Date.parse(planned))||new Date(planned).toISOString().slice(0,10)!==planned)throw Error('expired')
 const hour=input.hour||''
 if(hour&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hour))throw Error('invalid time')
 if(hour&&new Date(planned+'T'+hour)<=time)throw Error('expired')
 if(!user){
  const live=typeof tasks!=='undefined'
  if(live&&(blocked||editing))throw Error('editing')
  const key='growth-portable-1'
  const rows=JSON.parse(localStorage.getItem(key)||'[]')
  if(!Array.isArray(rows)||live&&JSON.stringify(tasks)!==JSON.stringify(rows))throw Error('changed')
  if(input.readOnly)return rows.filter(t=>!t.done&&t.day===day).map(t=>[t.hour||'',t.task,t.id])
  if(row){
   const matches=rows.filter(t=>!t.done&&t.day===day&&t.task===row[1]&&t.id===row[2]&&(t.hour||'')===row[0])
   if(matches.length!==1||!row[2])throw Error('changed')
   matches[0].done=true
   for(const s of matches[0].steps||[])s.done=true
  }else {
   if(input.inbox&&rows.some(t=>t.inbox===input.inbox&&t.day===planned&&!t.done))throw Error('scheduled')
   rows.unshift({id,day:planned,task:title,...(input.inbox?{inbox:input.inbox}:{}),done:false,steps:[],hour,goal:'',group:'',memo:'',shortcut:''})
  }
  localStorage.setItem(key,JSON.stringify(rows))
  if(live){
   if(row){const t=tasks.find(x=>x.id===row[2]);t.done=true;for(const s of t.steps||[])s.done=true}
   else tasks.unshift(rows[0])
   render()
  }
  return rows.filter(t=>!t.done&&t.day===day).map(t=>[t.hour||'',t.task,t.id])
 }
 const api=async(path,method='GET',body)=>{
  const response=await fetch('/api/tasks'+path,{method,cache:'no-store',redirect:'error',
   headers:{'X-Workbench-Account':user,'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!response.ok)throw Error('cloud')
  return response.json()
 }
 const pending=async()=> (await api('')).tasks.filter(t=>!t.completed&&!t.archived&&(t.plannedDate===day||t.dueDate===day))
  .map(t=>[t.plannedDate===day&&t.slot?.startTime||t.dueDate===day&&t.dueTime||'',t.title,t.id])
 if(input.readOnly)return pending()
 if(row){
  const found=(await pending()).filter(t=>t[0]===row[0]&&t[1]===row[1]&&(!row[2]||row[2]===t[2]))
  if(found.length!==1)throw Error('changed')
  await api('/'+encodeURIComponent(found[0][2]),'PATCH',{completed:true,completionDate:day})
 }else await api('','POST',{id,title,plannedDate:planned,...(hour?{dueDate:planned,dueTime:hour}:{})})
 return pending()
}
