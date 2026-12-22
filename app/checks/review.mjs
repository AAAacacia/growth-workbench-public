import assert from "node:assert/strict";
import { analyzeReview, tomorrowPlan } from "../public/review.js";

const today = "2026-01-07";
const next = tomorrowPlan(analyzeReview([
  ...[15,30,45,null].map((estimateMinutes,i)=>({id:String(i),plannedDate:"2026-01-08",estimateMinutes})),
  {id:"late",dueDate:"2026-01-06"},
  {id:"keep",plannedDate:today,slot:{startTime:"17:30"}},
  {id:"move",plannedDate:today},
  {id:"archived",plannedDate:"2026-01-08",archived:true},
], today, new Date(today+"T16:00:00")));
assert.deepEqual([next.planned.length,next.minutes,next.unknown],[4,90,1]);
assert.deepEqual(next.candidates.filter(item=>!item.check).map(item=>item.task.id),["move"]);
const now = new Date(`${today}T17:00:00`);

function completed(id, completedOn, fields = {}, time = "12:00:00") {
  return { id, completed: true, completedAt: new Date(`${completedOn}T${time}`).toISOString(), ...fields };
}

const tasks = [
  completed("prior-wednesday", "2025-12-24"),
  completed("prior-sunday", "2025-12-28", {}, "23:59:59"),
  completed("week-start", "2025-12-29", {
    plannedDate: "2025-12-29", list: "课程", estimateMinutes: 45, actualMinutes: 50,
  }, "00:00:00"),
  completed("year-end", "2025-12-31", { plannedDate: "2025-12-31", list: "课程" }),
  completed("week-end", "2026-01-04", {
    plannedDate: "2026-01-04", estimateMinutes: 20, actualMinutes: 45, archived: true,
  }, "23:59:59"),
  completed("finished-later", "2026-01-06", { plannedDate: "2026-01-04" }),
  { id: "legacy", plannedDate: "2025-12-31", completed: true },
  { id: "open", plannedDate: "2026-01-03", dueDate: today, dueTime: "18:00" },
  { id: "future", plannedDate: "2026-01-10" },
  { id: "tomorrow", dueDate: "2026-01-08" },
  completed("today", today, { plannedDate: today, actualMinutes: 15 }),
];

const current = analyzeReview(tasks, today, now);
assert.equal(current.weekOffset, 0);
assert.equal(current.weekStart, "2026-01-05");
assert.equal(current.weekEnd, "2026-01-11");
assert.deepEqual(current.days.map(({ finished }) => finished), [0, 1, 1, null, null, null, null]);
assert.deepEqual(current.previous.finished.map(({ id }) => id), ["year-end", "week-start"]);
assert.equal(current.weekly.planned.length, 2);
assert.equal(current.weekly.elapsed.length, 1);
assert.deepEqual(current.suggestions.map(({ task }) => task.id), ["open", "tomorrow"]);

const historical = analyzeReview(tasks, today, now, -1);
assert.equal(historical.weekOffset, -1);
assert.equal(historical.weekStart, "2025-12-29");
assert.equal(historical.weekEnd, "2026-01-04");
assert.deepEqual(historical.days.map(({ finished }) => finished), [1, 0, 1, 0, 0, 0, 1]);
assert.deepEqual(historical.previous.finished.map(({ id }) => id), ["prior-sunday", "prior-wednesday"]);
assert.deepEqual(historical.weekly.finished.map(({ id }) => id), ["week-end", "year-end", "week-start"]);
assert.deepEqual(historical.weekly.pending.map(({ id }) => id), ["finished-later", "open"]);
assert.equal(historical.weekly.fulfilled.length, 3);
assert.equal(historical.weekly.elapsed.length, 6);
assert.equal(historical.weekly.time.recorded, 2);
assert.equal(historical.weekly.time.missing, 1);
assert.equal(historical.weekly.time.totalMinutes, 95);
assert.deepEqual(historical.daily, current.daily);
assert.deepEqual(historical.suggestions, current.suggestions);
assert.equal(historical.tomorrow, current.tomorrow);

const empty = analyzeReview([], today, now, -3);
assert.equal(empty.weekStart, "2025-12-15");
assert.deepEqual(empty.days.map(({ finished }) => finished), [0, 0, 0, 0, 0, 0, 0]);
assert.equal(empty.weekly.time.recorded, 0);
assert.equal(empty.weekly.time.missing, 0);
assert.deepEqual(analyzeReview(tasks, today, now, 1), current);
assert.deepEqual(analyzeReview(tasks, today, now, -0.5), current);
assert.deepEqual(analyzeReview(tasks, today, now, Number.MIN_SAFE_INTEGER), current);

const afterDaylightSaving = "2026-11-04";
const localSunday = completed("sunday-after-clock-change", "2026-11-01", {}, "23:59:59");
const afterClockChange = analyzeReview([localSunday], afterDaylightSaving, new Date(`${afterDaylightSaving}T12:00:00`), -1);
assert.equal(afterClockChange.weekStart, "2026-10-26");
assert.equal(afterClockChange.weekEnd, "2026-11-01");
assert.equal(afterClockChange.days[6].finished, 1);

console.log("Review checks passed.");
