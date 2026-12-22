import assert from 'node:assert/strict';
import { parsePlanningText, suggestToday } from '../public/planner.mjs';
import { resolvePlannerBudget } from '../public/planning.js';
import { summarizeTimeBudget } from '../public/time-budget.js';

const today = '2026-12-09';
assert.equal(resolvePlannerBudget('', null, null), 90);
assert.equal(resolvePlannerBudget('', null, 0), 0);
assert.equal(resolvePlannerBudget('', 0, 90), 0);
assert.equal(resolvePlannerBudget('', 45, 20), 45);
assert.equal(resolvePlannerBudget('0', 45, 20), 0);
assert.equal(resolvePlannerBudget('90', 45, 20), 90);
assert.deepEqual(summarizeTimeBudget([
  { plannedDate: today, estimateMinutes: 30 },
  { plannedDate: today, estimateMinutes: null },
  { plannedDate: today, estimateMinutes: 50, archived: true },
  { plannedDate: today, estimateMinutes: 15, completed: true },
  { plannedDate: '2026-12-10', estimateMinutes: 40 },
], today), { minutes: 30, unknown: 1 });
const example = parsePlanningText('周五17点前交电路作业，今天只有45分钟', today);
assert.equal(example.availableMinutes, 45);
assert.deepEqual(example.tasks.map(({ nextStep, ...draft }) => draft), [{
  title: '交电路作业',
  dueDate: '2026-12-11',
  dueTime: '17:00',
  plannedDate: null,
  estimateMinutes: null,
  source: '周五17点前交电路作业',
  needsReview: [],
}]);
const spaced = parsePlanningText('周五 20:00 前交实验报告，预计 45 分钟', today);
assert.equal(spaced.tasks[0].title, '交实验报告');
assert.equal(spaced.tasks[0].dueTime, '20:00');
assert.equal(spaced.tasks[0].estimateMinutes, 45);

const notice = parsePlanningText([
  '【通知】',
  '各位同学，请于１２月１８日下午５点钟前提交实验报告。',
  '预计用时：1 小时 30 分钟',
  '地点：教学楼303',
  '今天可用 2 小时',
].join('\n'), today);
assert.equal(notice.availableMinutes, 120);
assert.equal(notice.tasks.length, 1);
assert.equal(notice.tasks[0].title, '提交实验报告');
assert.equal(notice.tasks[0].dueTime, '17:00');
assert.equal(notice.tasks[0].dueDate, '2026-12-18');
assert.equal(notice.tasks[0].estimateMinutes, 90);
assert.equal(notice.tasks[0].source, '请于１２月１８日下午５点钟前提交实验报告。\n预计用时：1 小时 30 分钟');

const mixed = parsePlanningText('明天写报告，周五17:00前交，预计一个半小时。安排在下周一复习线代', today);
assert.equal(mixed.tasks.length, 2);
assert.equal(mixed.tasks[0].plannedDate, '2026-12-10');
assert.equal(mixed.tasks[0].dueDate, '2026-12-11');
assert.equal(mixed.tasks[0].dueTime, '17:00');
assert.equal(mixed.tasks[0].estimateMinutes, 90);
assert.equal(mixed.tasks[1].plannedDate, '2026-12-14');
assert.equal(mixed.tasks[1].dueDate, null);

const unclear = parsePlanningText('周五5点前交作业。下周复习高数。12月32日截止交实践报告。17:00 前提交表格', today);
assert.equal(unclear.tasks[0].dueDate, '2026-12-11');
assert.equal(unclear.tasks[0].dueTime, null);
assert.match(unclear.tasks[0].needsReview.join(' '), /5点/);
assert.equal(unclear.tasks[1].plannedDate, null);
assert.match(unclear.tasks[1].needsReview.join(' '), /下周/);
assert.equal(unclear.tasks[2].dueDate, null);
assert.match(unclear.tasks[2].needsReview.join(' '), /12月32日/);
assert.equal(unclear.tasks[3].dueTime, null);
assert.match(unclear.tasks[3].needsReview.join(' '), /截止日期.*17:00/);

assert.equal(parsePlanningText('只有半小时', today).availableMinutes, 30);
assert.equal(parsePlanningText('今天可用零分钟', today).availableMinutes, 0);
assert.equal(parsePlanningText('今天只有30分钟，今天还有45分钟', today).availableMinutes, null);
assert.equal(parsePlanningText('今天只有不到30分钟', today).tasks.length, 0);
assert.equal(parsePlanningText('写复盘总结13小时', today).tasks[0].estimateMinutes, null);
assert.equal(parsePlanningText('今天做一小时半', today).tasks[0].estimateMinutes, 90);
assert.equal(parsePlanningText('今天写一分钟自我介绍', today).tasks[0].title, '写一分钟自我介绍');
assert.equal(parsePlanningText('填表、打印资料、写报告', today).tasks.length, 3);
assert.equal(parsePlanningText('写报告、写报告', today).tasks[1].source, '写报告');
assert.equal(parsePlanningText(Array(13).fill('写作业').join('\n'), today).tasks.length, 12);

assert.equal(parsePlanningText('明天复习', '2026-12-31').tasks[0].plannedDate, '2027-01-01');
assert.equal(parsePlanningText('下周一复习', '2026-03-08').tasks[0].plannedDate, '2026-03-09');
assert.equal(parsePlanningText('本周日复习', '2026-11-02').tasks[0].plannedDate, '2026-11-08');
assert.equal(parsePlanningText('2028年2月29日复习', today).tasks[0].plannedDate, '2028-02-29');
assert.equal(parsePlanningText('12/18 17:00 截止交作业', today).tasks[0].dueDate, '2026-12-18');

const tasks = [
  { id: 'report', title: '写科创报告', estimateMinutes: 90, dueDate: today, dueTime: '18:00' },
  { id: 'soon', title: '提交实验数据', estimateMinutes: 25, dueDate: today, dueTime: '13:00', updatedAt: 'original' },
  { id: 'future', title: '复习线代', estimateMinutes: 5, plannedDate: '2026-12-10' },
  { id: 'later', title: '领取材料', estimateMinutes: 5, dueDate: '2026-12-11' },
  { id: 'done', title: '完成的任务', estimateMinutes: 5, dueDate: today, completed: true },
];
Object.freeze(tasks);
tasks.forEach(Object.freeze);
const schedule = suggestToday(tasks, { today, budgetMinutes: 45 });
assert.equal(schedule.totalMinutes, 45);
assert.deepEqual(schedule.items.map((item) => item.id), ['soon', 'report', 'later', 'future']);
assert.equal(schedule.items[0].updatedAt, 'original');
assert.equal(schedule.items[0].proposedDate, today);
assert.equal(schedule.items[1].proposedDate, null);
assert.equal(schedule.items[1].suggestedMinutes, 20);
assert.match(schedule.items[1].nextStep.title, /列出三个小标题/);
assert.equal(schedule.items[2].proposedDate, null);
assert.equal(schedule.items[2].suggestedMinutes, 0);
assert.equal(schedule.items[3].proposedDate, '2026-12-10');
assert.equal(schedule.items[3].suggestedMinutes, 0);
assert.equal(suggestToday(tasks, { today, budgetMinutes: 0 }).totalMinutes, 0);

console.log('Planner checks passed.');
