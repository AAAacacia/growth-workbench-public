import assert from 'node:assert/strict';
import { analyzeGrowthTrends } from '../public/trends.js';

const stamp = (day) => new Date(`${day}T12:00:00`).toISOString();
const today = '2026-12-12';
const tasks = [
  { id: 'a', completed: true, completedAt: stamp('2026-12-10'), actualMinutes: 40 },
  { id: 'b', completed: true, completedAt: stamp('2026-12-11'), actualMinutes: 20, archived: true },
  { id: 'c', completed: true, completedAt: stamp(today), actualMinutes: null },
  { id: 'd', completed: false, plannedDate: today, actualMinutes: 90 },
  { id: 'e', completed: true, completedAt: stamp('2026-12-01'), actualMinutes: 15 },
];
const records = [
  { date: '2026-12-09', minutes: 30 },
  { date: '2026-12-11', minutes: 45 },
  { date: today, minutes: 1 },
  { date: '2026-12-01', minutes: 25 },
  { date: '2026-12-13', minutes: 100 },
  { date: today, minutes: -1 },
];
const week = analyzeGrowthTrends(tasks, records, today, 7);
assert.equal(week.start, '2026-12-06');
assert.equal(week.end, today);
assert.equal(week.days.length, 7);
assert.deepEqual(week.totals, { completed: 3, taskSessions: 0, taskMinutes: 0, freeMinutes: 76, focusRecords: 3, activeDays: 4 });
assert.deepEqual(week.longest, { days: 4, start: '2026-12-09', end: today });
assert.equal(week.days.find(({ day }) => day === '2026-12-11').taskMinutes, 0);
assert.equal(week.days.find(({ day }) => day === '2026-12-11').freeMinutes, 45);
assert.equal(week.days.at(-1).taskSessions, 0);
const month = analyzeGrowthTrends(tasks, records, today, 30);
assert.equal(month.start, '2026-11-13');
assert.equal(month.totals.completed, 4);
assert.equal(month.totals.taskMinutes, 0);
assert.equal(month.totals.freeMinutes, 101);
assert.equal(month.totals.activeDays, 5);
assert.equal(analyzeGrowthTrends([], [], '2027-01-03', 7).start, '2026-12-28');
assert.equal(analyzeGrowthTrends(tasks, null, today).totals.freeMinutes, 0);

const sessions = ['2026-12-10', '2026-12-11', today].map(date => ({ date, count: 1, minutes: 25 }));
const report = { id: 'report', actualMinutes: 75, completed: true, completedAt: stamp(today) };
const threeDays = analyzeGrowthTrends([report], [], today, 7, sessions);
assert.deepEqual(threeDays.days.slice(-3).map(day => [day.taskMinutes, day.completed]), [[25,0],[25,0],[25,1]]);
assert.deepEqual(threeDays.longest, { days: 3, start: '2026-12-10', end: today });
assert.equal(threeDays.totals.taskSessions, 3);
assert.equal(threeDays.totals.taskMinutes, 75);
for (const edited of [{ completed: false, completedAt: null }, { archived: true }, { actualMinutes: 120 }]) {
  const result = analyzeGrowthTrends([{ ...report, ...edited }], [], today, 7, sessions);
  assert.equal(result.totals.taskMinutes, 75);
  assert.equal(result.totals.activeDays, 3);
  assert.equal(result.totals.completed, edited.completed === false ? 0 : 1);
}
const combined = analyzeGrowthTrends([], records, today, 7, [
  ...sessions, { date: '2026-12-01', minutes: 100, count: 1 }, { date: '2026-12-11', minutes: 40, count: 2 },
  { date: null, minutes: 12, count: 1 }, { date: today, minutes: -5, count: 1 },
]);
assert.equal(combined.totals.taskMinutes, 115);
assert.equal(combined.totals.taskSessions, 5);
assert.equal(combined.totals.freeMinutes, 76);
assert.equal(combined.totals.activeDays, 4);
console.log('成长趋势验证通过：任务按完成日计数，专注按开始日统计，撤销、归档、补记不改变专注，用时不重复。');
