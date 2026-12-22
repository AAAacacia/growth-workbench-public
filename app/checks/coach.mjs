import assert from 'node:assert/strict';
import {schedule,calibrate} from '../public/coach.js';
import {makeCoach,coachEnabled} from '../coach.mjs';
assert.equal(coachEnabled({hosted:true},4321),false);
const day='2026-12-17',date='2026-12-18';
const task={id:'a',plannedDate:date,estimateMinutes:30,title:'练习'};
const records=Array.from({length:5},()=>({...task,list:'学习',completed:true,completedAt:day+'T12:00:00',actualMinutes:45}));
assert.equal(calibrate(records,'学习',30,day).minutes,45);
assert.equal(calibrate(records.slice(1),'学习',30,day),undefined);
const rows=schedule([task,{...task,id:'b'},{...task,id:'c',dueDate:day}],day,
  [{date,startTime:'08:00',endTime:'08:30'}],'08:00','09:30');
assert.deepEqual(rows.map(r=>r.slot.startTime),['08:30','09:00']);
let count=0;
const call=makeCoach(async()=>'test',async()=>{count++;return Response.json({choices:[{message:{content:'{"steps":["准备","验证"]}'}}]});});
const data={kind:'split',title:'测试'};
await call('first',data); await call('first',data); await call('second',data);
assert.equal(count,2);
await assert.rejects(call('first',{kind:'review',facts:['private']}));
import {exchange,coachInput} from '../coach-transfer.mjs';
for(const kind of ['extract','audit']){
  const input={kind,note:'周五提交报告',secret:'omit'};
  assert.deepEqual(coachInput(input),{kind,note:input.note});
  assert.throws(()=>coachInput({kind,note:'  '}));
  const simulate=steps=>makeCoach(async()=>'test',async(_,init)=>{
    assert.ok(!init.body.includes('omit'));
    return Response.json({choices:[{message:{content:JSON.stringify({steps})}}]});
  })('demo',input);
  assert.deepEqual((await simulate(['周五提交报告'])).parts,['周五提交报告']);
  assert.match((await simulate([])).parts[0],/未找到/);
  await assert.rejects(simulate(Array(7).fill('过多')));
}
for(const goal of ['帮我起步','只剩15分钟','考考我']){
  const scene={kind:'review',goal,facts:[0,0,0,0,null],note:'整理错题'};
  assert.throws(()=>coachInput({...scene,note:''}));
  const run=makeCoach(async()=>'test',async(_,init)=>{
    assert.match(JSON.parse(init.body).messages[0].content,/两分钟|15分钟|回忆题/);
    return Response.json({choices:[{message:{content:'{"observation":"问题","action":"下一步"}'}}]});
  });
  assert.deepEqual((await run('demo',scene)).parts,['问题','下一步']);
}
const request={kind:'review',facts:[0,0,0,0,0],note:'练习二分查找，忘了处理边界',goal:'总结笔记'};
assert.throws(()=>coachInput({...request,note:''}));
const {code}=exchange(1,{op:'create',request});
assert.throws(()=>exchange(2,{op:'status',code}));
const received=exchange(null,{op:'receive',code});
assert.deepEqual(received.request,request);
assert.throws(()=>exchange(null,{op:'receive',code}));
const back={op:'return',code,parts:['复习边界','补两个用例']};
assert.throws(()=>exchange(null,back));
exchange(null,{...back,ticket:received.ticket});
assert.deepEqual(exchange(1,{op:'status',code}).parts,back.parts);
assert.throws(()=>exchange(1,{op:'status',code}));
const mock=makeCoach(async()=>'test',async(url,options)=>{
  assert.deepEqual(JSON.parse(JSON.parse(options.body).messages[1].content),request);
  return Response.json({choices:[{message:{content:'{"observation":"边界","action":"重试"}'}}]});
});
assert.equal((await mock('owner',request)).parts[0],'边界');
console.log('Coach checks passed');
