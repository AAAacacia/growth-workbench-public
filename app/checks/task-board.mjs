import assert from 'node:assert/strict';
import { boardTomorrow, groupTaskBoard, taskBoardGroup } from '../public/task-board.js';

const today = "2026-12-12";
const task = (id, fields = {}) => Object.freeze({ id, title: id, plannedDate: null, dueDate: null,
  archived: false, completed: false, ...fields });

const fixtures = Object.freeze([
  task("later", { plannedDate: "2026-12-20" }),
  task("attention-first", { dueDate: "2026-12-11" }),
  task("done", { completed: true, plannedDate: "2026-12-10" }),
  task("today-overdue-but-planned", { plannedDate: today, dueDate: "2026-12-10" }),
  task("due-in-future-but-planned-overdue", { plannedDate: "2026-12-11", dueDate: "2026-12-19" }),
  task("inbox-future-deadline", { dueDate: "2026-12-13" }),
  task("due-today-planned-in-future", { plannedDate: "2026-12-14", dueDate: today }),
  task("archived-done", { archived: true, completed: true, plannedDate: today }),
  task("upcoming", { plannedDate: "2026-12-13" }),
  task("unplanned-due-today", { dueDate: today }),
  task("today", { plannedDate: today }),
  task("inbox"),
]);
const groups = groupTaskBoard(fixtures, today, "all");
assert.deepEqual(groups.map((group) => [group.id, group.tasks.map(({ id }) => id)]), [
  ["attention", ["attention-first", "due-in-future-but-planned-overdue", "due-today-planned-in-future", "unplanned-due-today"]],
  ["today", ["today-overdue-but-planned", "today"]],
  ["upcoming", ["later", "upcoming"]],
  ["inbox", ["inbox-future-deadline", "inbox"]],
  ["completed", ["done"]],
  ["archived", ["archived-done"]],
]);
assert.equal(groups.flatMap(({ tasks }) => tasks).length, fixtures.length);
assert.equal(groups[0].tasks[0], fixtures[1]);

// The two catalog scopes may also match attention-needed tasks. The board
// accepts that filtered subset and places each task in exactly one lane.
assert.equal(taskBoardGroup(fixtures[6], today), "attention");
assert.equal(taskBoardGroup(fixtures[9], today), "attention");
assert.deepEqual(groupTaskBoard([fixtures[6]], today, "upcoming").map(({ id }) => id), ["attention"]);
assert.deepEqual(groupTaskBoard([fixtures[9], fixtures[11]], today, "inbox").map(({ id }) => id), ["attention", "inbox"]);
assert.deepEqual(groupTaskBoard([fixtures[2]], today, "completed").map(({ id }) => id), ["completed"]);
assert.deepEqual(groupTaskBoard([fixtures[7]], today, "archived").map(({ id }) => id), ["archived"]);

// Empty open view still shows all four lanes, while a filtered closed view
// shows the no-match state and never invents closed lanes.
assert.deepEqual(groupTaskBoard([], today, "open").map(({ id, tasks }) => [id, tasks.length]), [
  ["attention", 0], ["today", 0], ["upcoming", 0], ["inbox", 0],
]);
assert.deepEqual(groupTaskBoard([fixtures[0]], today, "open").map(({ id, tasks }) => [id, tasks.length]), [
  ["attention", 0], ["today", 0], ["upcoming", 1], ["inbox", 0],
]);
assert.deepEqual(groupTaskBoard([], today, "completed"), []);
assert.deepEqual(groupTaskBoard([], today, "archived"), []);
assert.deepEqual(groupTaskBoard([], today, "all"), []);

assert.equal(boardTomorrow(today), "2026-12-13");
assert.equal(boardTomorrow("2026-12-31"), "2027-01-01");
assert.equal(boardTomorrow("2028-02-28"), "2028-02-29");
assert.equal(boardTomorrow("2028-02-29"), "2028-03-01");
assert.equal(boardTomorrow("2026-02-28"), "2026-03-01");
console.log("任务看板验证通过：归组优先级、筛选子集、组内排序、空状态和跨年月计划。");
