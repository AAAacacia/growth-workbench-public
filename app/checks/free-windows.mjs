import assert from 'node:assert/strict';
import { findFreeWindows } from '../public/time-blocks.js';

const day = '2026-12-12';
const block = (startTime, endTime, extra) => ({ date: day, startTime, endTime, ...extra });
const gap = (startTime, endTime, minutes) => ({ startTime, endTime, minutes });
const match = (startTime, endTime, freeMinutes) => ({ startTime, endTime, freeMinutes });
const evening = (blocks, minutes = 40) => findFreeWindows(blocks, day, '19:00', '21:00', minutes);

const lesson = [block('19:40', '20:20')];
const split = evening(lesson);
assert.deepEqual(split, {
  gaps: [gap('19:00', '19:40', 40), gap('20:20', '21:00', 40)],
  matches: [match('19:00', '19:40', 40), match('20:20', '21:00', 40)],
  totalMinutes: 80, longestMinutes: 40,
});
for (const duration of [41, 80, 90, 121]) {
  assert.deepEqual(evening(lesson, duration), { ...split, matches: [] });
}

const busy = Object.freeze([
  block('20:45', '22:00'), block('19:53', '20:04'), block('18:00', '19:01'),
  block('19:45', '19:55'), block('19:46', '19:49'), block('20:04', '20:10'),
  block('19:45', '19:55'), block('17:30', '19:00'), block('21:00', '22:00'),
  block('19:15', '20:30', { archived: true }), block('19:00', '21:00', { date: '2026-12-13' }),
].map(Object.freeze));
assert.deepEqual(evening(busy), {
  gaps: [gap('19:01', '19:45', 44), gap('20:10', '20:45', 35)],
  matches: [match('19:01', '19:41', 44)],
  totalMinutes: 79, longestMinutes: 44,
});
assert.deepEqual(evening([block('18:00', '22:00')]), {
  gaps: [], matches: [], totalMinutes: 0, longestMinutes: 0,
});
assert.deepEqual(findFreeWindows([], '2028-02-29', '00:00', '23:59', 61), {
  gaps: [gap('00:00', '23:59', 1439)],
  matches: [match('00:00', '01:01', 1439)],
  totalMinutes: 1439, longestMinutes: 1439,
});
assert.deepEqual(findFreeWindows([], day, '23:58', '23:59', 1).matches, [match('23:58', '23:59', 1)]);
for (const duration of [0, -1, 1.5, '30', NaN, Infinity, null]) assert.equal(evening([], duration), null);
for (const [start, end] of [['19:00', '19:00'], ['21:00', '19:00'], ['8:00', '17:00'], ['08:60', '21:00'], ['12:00', '24:00']]) {
  assert.equal(findFreeWindows([], day, start, end, 30), null);
  assert.equal(evening([block(start, end)]), null);
}
for (const date of ['2026-02-29', '0000-12-31', '', undefined]) {
  assert.equal(findFreeWindows([], date, '09:00', '18:00', 30), null);
}
assert.equal(evening(null), null);
console.log('空档查找验证通过，涵盖跨界、重叠、相邻、归档、连续时长和异常输入。');
import { matchSlots } from '../public/planning.js';
import { deepStrictEqual } from 'node:assert/strict';
const slotDate = '2026-12-13';
const assigned = matchSlots([90,40,40].map((minutes,i)=>({minutes,id:String(i)})),
  [{date:slotDate,startTime:'19:40',endTime:'20:20'}],slotDate,'19:00','21:00');
deepStrictEqual(assigned.map(x=>x.slot?.startTime),[undefined,'19:00','20:20']);

