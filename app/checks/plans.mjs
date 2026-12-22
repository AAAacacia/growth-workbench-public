import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = await realpath(tmpdir());
const directoryPrefix = 'growth-workbench-plans-';
const dataDirectory = await mkdtemp(join(temporaryRoot, directoryPrefix));
const credentials = { username: 'planner.fixture', password: 'local-fixture-password' };
const planDate = '2026-12-04';
const dueDate = '2026-12-11';
const dueTime = '14:30';
const legacyId = randomUUID();
const legacyFocusId = randomUUID();
const legacyTimestamp = '2026-12-03T08:30:00.000Z';
const legacyList = '旧清单';
const legacyBatchId = randomUUID();
const legacyPlanEntry = { type: 'create', id: randomUUID(), title: '已撤销的旧版建议', plannedDate: planDate };

function seedLegacyDatabase() {
  const database = new DatabaseSync(join(dataDirectory, 'workbench.sqlite'));
  try {
    database.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT COLLATE NOCASE NOT NULL UNIQUE,
        salt BLOB NOT NULL,
        password_hash BLOB NOT NULL
      );
      CREATE TABLE tasks (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        planned_date TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        list_name TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (user_id, id)
      );
      CREATE TABLE focus_records (
        user_id INTEGER NOT NULL, id TEXT NOT NULL, task_id TEXT NOT NULL,
        minutes INTEGER NOT NULL, PRIMARY KEY (user_id, id),
        FOREIGN KEY (user_id, task_id) REFERENCES tasks (user_id, id) ON DELETE CASCADE
      );
      CREATE TABLE plan_batches (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        undo_entries TEXT NOT NULL,
        undone INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, id)
      );
    `);
    const salt = randomBytes(16);
    database.prepare('INSERT INTO users VALUES (1, ?, ?, ?)')
      .run(credentials.username, salt, scryptSync(credentials.password, salt, 64));
    database.prepare('INSERT INTO tasks VALUES (1, ?, ?, ?, NULL, ?, ?, ?)')
      .run(legacyId, '旧版数据库中的任务', planDate, legacyTimestamp, legacyTimestamp, legacyList);
    database.prepare('INSERT INTO focus_records VALUES (1, ?, ?, 17)').run(legacyFocusId, legacyId);
    const normalized = { ...legacyPlanEntry, dueDate: null, dueTime: null, estimateMinutes: null };
    const hash = createHash('sha256').update(JSON.stringify([normalized])).digest('hex');
    database.prepare('INSERT INTO plan_batches VALUES (1, ?, ?, ?, 1)')
      .run(legacyBatchId, hash, JSON.stringify([{ id: legacyPlanEntry.id, type: 'create', updatedAt: legacyTimestamp }]));
  } finally {
    database.close();
  }
}

function spawnServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: projectDirectory,
    env: { PORT: '0', WORKBENCH_DATA_DIR: dataDirectory },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const closed = new Promise((done) => child.once('close', done));
  let messages = '';
  const ready = new Promise((done, fail) => {
    const timeout = setTimeout(() => fail(new Error(`Startup timed out.\n${messages}`)), 10_000);
    child.stdout.on('data', (chunk) => {
      messages = (messages + chunk).slice(-6000);
      const url = messages.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) {
        clearTimeout(timeout);
        done(url);
      }
    });
    child.stderr.on('data', (chunk) => { messages = (messages + chunk).slice(-6000); });
    child.once('error', fail);
    child.once('close', (code) => {
      clearTimeout(timeout);
      fail(new Error(`Server exited (${code}).\n${messages}`));
    });
  });
  return {
    ready,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    },
  };
}

function device(origin) {
  let cookie;
  return async (method, path, expected = 200, data, { raw = false, account } = {}) => {
    const headers = cookie ? { Cookie: cookie } : {};
    if (account !== undefined) headers['X-Workbench-Account'] = account;
    if (data !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', Origin: origin });
    const response = await fetch(`${origin}${path}`, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(6000),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString('utf8');
    const acceptedStatuses = Array.isArray(expected) ? expected : [expected];
    assert.ok(acceptedStatuses.includes(response.status), `${method} ${path} → ${response.status}: ${text}`);
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';', 1)[0];
    return raw ? { bytes, text, headers: response.headers } : JSON.parse(text);
  };
}

const apply = '/api/plans/apply';
const undo = '/api/plans/undo';
const tasks = '/api/tasks';
const lists = '/api/lists';
const legacyPath = `${tasks}/${legacyId}`;
const newPlanTask = (title) => ({ type: 'create', id: randomUUID(), title, plannedDate: planDate });

let server;
try {
  seedLegacyDatabase();
  server = spawnServer();
  const origin = await server.ready;
  const desktop = device(origin);
  const phone = device(origin);
  const other = device(origin);

  await desktop('GET', '/api/plans/options', 401);
  await desktop('POST', apply, 401, {});
  await desktop('POST', undo, 401, {});
  await desktop('POST', '/api/plans/interpret', 401, {});
  await desktop('POST', `${legacyPath}/focus`, 401, { id: randomUUID(), minutes: 20 });
  await desktop('GET', lists, 401);
  await desktop('GET', '/api/goals', 401);
  await desktop('GET', '/api/export', 401);
  await desktop('GET', '/api/export?format=xlsx', 401);
  await desktop('GET', '/api/focus/free?start=2026-12-01&end=2026-12-31', 401);
  await desktop('GET', '/api/focus/trends?start=2026-12-01&end=2026-12-31', 401);
  await desktop('POST', lists, 401, { name: '尝试新增' });
  await desktop('POST', '/api/login', 200, credentials);
  await phone('POST', '/api/login', 200, credentials);
  assert.deepEqual(await desktop('GET', '/api/plans/options'), { ai: false });
  await desktop('POST', '/api/plans/interpret', 503, { today: planDate, text: '测'.repeat(3200) });
  await desktop('POST', apply, 200, { id: legacyBatchId, entries: [legacyPlanEntry] });

  assert.deepEqual((await desktop('GET', tasks)).tasks, [{
    id: legacyId, title: '旧版数据库中的任务', plannedDate: planDate, dueDate: null, dueTime: null,
    estimateMinutes: null, notes: '', list: legacyList, goalId: null, priority: 'normal', checklist: [], actualMinutes: null, archived: false,
    repeat: 'none', completed: false, completedAt: null, createdAt: legacyTimestamp, updatedAt: legacyTimestamp,
  }]);
  assert.deepEqual((await desktop('GET', tasks)).lists, [legacyList]);

  await desktop('PATCH', legacyPath, 400, { dueTime });
  await desktop('PATCH', legacyPath, 400, { dueDate: '2026-02-31' });
  await desktop('PATCH', legacyPath, 400, { dueDate, dueTime: '24:00' });
  await desktop('PATCH', legacyPath, 400, { estimateMinutes: 720.5 });
  await Promise.all([
    desktop('PATCH', legacyPath, 200, { dueDate, dueTime }),
    phone('PATCH', legacyPath, 200, { estimateMinutes: 50 }),
  ]);
  const [before] = (await phone('GET', tasks)).tasks;
  assert.equal(before.dueDate, dueDate);
  assert.equal(before.dueTime, dueTime);
  assert.equal(before.estimateMinutes, 50);

  // 同一批次中的任务和日程须一起成功、一起撤销。用另一端检查最终状态。
  const slotted = (title, startTime, endTime) => ({
    ...newPlanTask(title), estimateMinutes: 40, slot: { startTime, endTime },
  });
  const morning = slotted('晨读', '08:00', '08:40');
  const overlap = slotted('听力', '08:30', '09:10');
  const adjacent = slotted('听力', '08:40', '09:20');
  const readSlots = async () => {
    const { blocks } = await phone('GET', '/api/blocks?date=' + planDate);
    return blocks.filter(b => !b.archived).map(b => [b.title, b.startTime, b.endTime]);
  };
  const readIds = async () => (await phone('GET', tasks)).tasks.map(t => t.id).sort();
  const initialIds = await readIds();
  await desktop('POST', apply, 409, { id: randomUUID(), entries: [morning, overlap] });
  assert.deepEqual(await readIds(), initialIds);
  assert.deepEqual(await readSlots(), []);
  const timedBatch = { id: randomUUID(), entries: [morning, adjacent] };
  await desktop('POST', apply, 200, timedBatch);
  await desktop('POST', apply, 200, timedBatch);
  assert.deepEqual(await readIds(), [...initialIds, morning.id, adjacent.id].sort());
  assert.deepEqual(await readSlots(), [['晨读', '08:00', '08:40'], ['听力', '08:40', '09:20']]);
  await desktop('POST', undo, 200, { id: timedBatch.id });
  assert.deepEqual(await readIds(), initialIds);
  assert.deepEqual(await readSlots(), []);

  const created = { ...newPlanTask('建议新增的任务'), dueDate, dueTime: '08:00', estimateMinutes: 60 };
  const move = {
    type: 'reschedule', id: legacyId, plannedDate: null, estimateMinutes: 35, expectedUpdatedAt: before.updatedAt,
  };
  const batch = { id: randomUUID(), entries: [created, move] };
  assert.deepEqual(await desktop('POST', apply, 200, batch), { id: batch.id });
  const [batchCreated, batchMoved] = (await phone('GET', tasks)).tasks;
  assert.equal(batchCreated.id, created.id);
  assert.equal(batchCreated.dueDate, dueDate);
  assert.equal(batchCreated.dueTime, '08:00');
  assert.equal(batchCreated.estimateMinutes, 60);
  assert.equal(batchMoved.plannedDate, null);
  assert.equal(batchMoved.dueDate, dueDate);
  assert.equal(batchMoved.dueTime, dueTime);
  assert.equal(batchMoved.estimateMinutes, 35);
  assert.notEqual(batchMoved.updatedAt, before.updatedAt);

  const stale = newPlanTask('因有冲突而不应新增的任务');
  await desktop('POST', apply, 409, { id: randomUUID(), entries: [stale, move] });
  assert.deepEqual((await desktop('GET', tasks)).tasks, [batchCreated, batchMoved]);
  await desktop('POST', apply, 400, { id: randomUUID(), entries: [stale, stale] });
  await other('POST', '/api/register', 201, { ...credentials, username: 'other.fixture' });
  await other('POST', undo, 404, { id: batch.id });
  await other('POST', apply, 409, { id: batch.id, entries: [move] });
  await other('POST', apply, 200, { id: batch.id, entries: [created] });
  await other('POST', undo, 200, { id: batch.id });
  assert.deepEqual((await other('GET', tasks)).tasks, []);
  assert.deepEqual((await desktop('GET', tasks)).tasks, [batchCreated, batchMoved]);

  await server.stop();
  server = spawnServer();
  const afterRestart = device(await server.ready);
  await afterRestart('POST', '/api/login', 200, credentials);
  await afterRestart('POST', apply, 200, batch);
  await afterRestart('POST', apply, 409, { ...batch, entries: [created] });
  assert.deepEqual((await afterRestart('GET', tasks)).tasks, [batchCreated, batchMoved]);
  const ordinary = (await afterRestart('POST', tasks, 201, {
    title: '独立于建议的手动任务', dueDate, dueTime, estimateMinutes: 20,
  })).task;
  const unrelated = (await afterRestart('PATCH', `${tasks}/${ordinary.id}`, 200, { completed: true })).task;
  assert.deepEqual(await afterRestart('POST', undo, 200, { id: batch.id }), { id: batch.id });
  await afterRestart('POST', undo, 200, { id: batch.id });
  await afterRestart('POST', apply, 200, batch);
  const [, restored] = (await afterRestart('GET', tasks)).tasks;
  assert.notEqual(restored.updatedAt, before.updatedAt);
  assert.deepEqual((await afterRestart('GET', tasks)).tasks, [unrelated, { ...before, updatedAt: restored.updatedAt }]);

  const conflict = {
    id: randomUUID(), entries: [newPlanTask('应在撤销冲突后保留的任务'), {
      type: 'reschedule', id: legacyId, plannedDate: '2026-12-06', expectedUpdatedAt: restored.updatedAt,
    }],
  };
  await afterRestart('POST', apply, 200, conflict);
  const edited = (await afterRestart('PATCH', legacyPath, 200, { title: '之后手动改名' })).task;
  const beforeUndoConflict = (await afterRestart('GET', tasks)).tasks;
  assert.equal(beforeUndoConflict.length, 3);
  assert.deepEqual(beforeUndoConflict.find(({ id }) => id === legacyId), edited);
  await afterRestart('POST', undo, 409, { id: conflict.id });
  assert.deepEqual((await afterRestart('GET', tasks)).tasks, beforeUndoConflict);
  const cleared = (await afterRestart('PATCH', legacyPath, 200, { dueDate: null, estimateMinutes: null })).task;
  assert.equal(cleared.dueDate, null);
  assert.equal(cleared.dueTime, null);
  assert.equal(cleared.estimateMinutes, null);

  const longest = { id: randomUUID(), entries: Array.from({ length: 16 }, () => newPlanTask('任务'.repeat(120))) };
  await afterRestart('POST', apply, 200, longest);
  await afterRestart('POST', undo, 200, { id: longest.id });
  assert.deepEqual((await afterRestart('GET', tasks)).tasks, beforeUndoConflict.map((task) => task.id === legacyId ? cleared : task));

  const title = '月末重复的任务';
  const checklist = [{ id: randomUUID(), title: '核对记录', completed: true }];
  for (const invalidFields of [
    { notes: 1 }, { list: '课'.repeat(81) }, { priority: 'urgent' }, { repeat: 'yearly' }, { archived: 1 },
    { checklist: [...checklist, { ...checklist[0], id: checklist[0].id.toUpperCase() }] }, { actualMinutes: 0 },
  ]) {
    await afterRestart('POST', tasks, 400, { title, ...invalidFields });
  }
  const recurring = (await afterRestart('POST', tasks, 201, {
    title, plannedDate: '2028-01-31', dueDate: '2028-02-02', dueTime: '17:30', estimateMinutes: 15,
    notes: '  保留原始换行\n第二行', list: '  学习  ', priority: 'high', checklist, repeat: 'monthly',
  })).task;
  const recurringPath = `${tasks}/${recurring.id}`;
  const secondDevice = device(await server.ready);
  await secondDevice('POST', '/api/login', 200, credentials);
  const isolated = device(await server.ready);
  await isolated('POST', '/api/login', 200, { ...credentials, username: 'other.fixture' });
  await isolated('PATCH', recurringPath, 404, { completed: true, completionDate: '2028-01-31' });
  await afterRestart('PATCH', recurringPath, 400, { completed: true, completionDate: '2028-02-30' });
  await afterRestart('PATCH', recurringPath, 400, { notes: '误提交', expectedActualMinutes: null });
  const logs = await Promise.all([
    afterRestart('PATCH', recurringPath, [200, 409], { actualMinutes: 25, expectedActualMinutes: null }),
    secondDevice('PATCH', recurringPath, [200, 409], { actualMinutes: 30, expectedActualMinutes: null }),
  ]);
  assert.equal(logs.filter(({ task }) => task).length, 1);
  assert.equal(logs.filter(({ error }) => error).length, 1);
  const logged = logs.find(({ task }) => task).task;
  assert.equal(logged.notes, recurring.notes);
  assert.equal(logged.list, '学习');
  assert.deepEqual((await afterRestart('PATCH', recurringPath, 200, {
    actualMinutes: logged.actualMinutes, expectedActualMinutes: null,
  })).task, logged);
  await afterRestart('PATCH', recurringPath, 409, { actualMinutes: 50, expectedActualMinutes: null });
  await afterRestart('PATCH', recurringPath, 409, {
    notes: '不能绕过冲突', actualMinutes: logged.actualMinutes, expectedActualMinutes: null,
  });

  const complete = { completed: true, completionDate: '2028-01-31' };
  const [first, retry] = await Promise.all([
    afterRestart('PATCH', recurringPath, 200, complete), secondDevice('PATCH', recurringPath, 200, complete),
  ]);
  assert.equal(first.task.completedAt, retry.task.completedAt);
  assert.equal(first.task.actualMinutes, logged.actualMinutes);
  const february = first.nextTask;
  assert.deepEqual(retry.nextTask, february);
  assert.equal(february.plannedDate, '2028-02-29');
  assert.equal(february.dueDate, '2028-03-02');
  assert.equal(february.dueTime, '17:30');
  assert.equal(february.estimateMinutes, 15);
  assert.equal(february.notes, recurring.notes);
  assert.equal(february.list, '学习');
  assert.equal(february.priority, 'high');
  assert.equal(february.actualMinutes, null);
  assert.equal(february.completed, false);
  assert.deepEqual(february.checklist, [{ ...checklist[0], completed: false }]);
  await secondDevice('PATCH', lists, 200, { name: '学习', newName: '课程学习' });
  const undone = await afterRestart('PATCH', recurringPath, 200, { completed: false });
  assert.equal(undone.removedNextTaskId, february.id);
  assert.equal(undone.task.completedAt, null);
  assert.equal((await afterRestart('GET', tasks)).tasks.some(({ id }) => id === february.id), false);

  const februaryAgain = (await afterRestart('PATCH', recurringPath, 200, complete)).nextTask;
  const februaryPath = `${tasks}/${februaryAgain.id}`;
  const editedSuccessor = (await afterRestart('PATCH', februaryPath, 200, {
    checklist: [], expectedChecklist: februaryAgain.checklist, notes: '下次内容',
  })).task;
  await secondDevice('PATCH', februaryPath, 409, { checklist, expectedChecklist: februaryAgain.checklist });
  await secondDevice('PATCH', februaryPath, 400, { notes: '误提交', expectedChecklist: [] });
  assert.equal((await afterRestart('PATCH', recurringPath, 200, { completed: false })).removedNextTaskId, undefined);
  assert.deepEqual((await afterRestart('PATCH', recurringPath, 200, complete)).nextTask, editedSuccessor);
  const march = (await afterRestart('PATCH', februaryPath, 200, { completed: true, completionDate: '2028-02-29' })).nextTask;
  assert.equal(march.plannedDate, '2028-03-31');
  assert.equal(march.dueDate, '2028-04-02');

  const archived = (await afterRestart('PATCH', `${tasks}/${march.id}`, 200, { archived: true })).task;
  assert.equal(archived.archived, true);
  await afterRestart('POST', apply, 409, { id: randomUUID(), entries: [{
    type: 'reschedule', id: march.id, plannedDate: '2028-04-01', expectedUpdatedAt: archived.updatedAt,
  }] });
  assert.deepEqual((await afterRestart('GET', tasks)).tasks.find(({ id }) => id === archived.id), archived);
  assert.deepEqual((await isolated('GET', tasks)).tasks, []);

  const archiveHistory = (await afterRestart('PATCH', recurringPath, 200, { archived: true })).task;
  const restoredHistory = (await afterRestart('PATCH', recurringPath, 200, { archived: false })).task;
  assert.ok(archiveHistory.completedAt);
  assert.equal(restoredHistory.completedAt, archiveHistory.completedAt);
  assert.equal(restoredHistory.actualMinutes, logged.actualMinutes);

  for (const [repeat, schedule, completionDate, nextPlan, nextDue] of [
    ['weekdays', {}, '2028-03-03', '2028-03-06', null],
    ['daily', { plannedDate: '2028-03-03' }, '2028-03-06', '2028-03-07', null],
    ['weekly', { dueDate: '2028-03-03' }, '2028-03-11', null, '2028-03-17'],
    ['monthly', { plannedDate: '2028-01-31' }, '2028-02-25', '2028-02-29', null],
  ]) {
    const occurrence = (await afterRestart('POST', tasks, 201, { title, repeat, ...schedule })).task;
    const { nextTask } = await afterRestart('PATCH', `${tasks}/${occurrence.id}`, 200, { completed: true, completionDate });
    assert.equal(nextTask.plannedDate, nextPlan);
    assert.equal(nextTask.dueDate, nextDue);
  }

  const focusTask = (await afterRestart('POST', tasks, 201, { title: '专注记录测试' })).task;
  const focusPath = `${tasks}/${focusTask.id}/focus`;
  const focusRecord = { id: randomUUID(), minutes: 20 };
  const concurrentRecord = { id: randomUUID(), minutes: 20 };
  await afterRestart('POST', focusPath, 400, { ...focusRecord, minutes: 181 });
  await isolated('POST', focusPath, 404, focusRecord);
  await Promise.all([
    afterRestart('POST', focusPath, 200, focusRecord), secondDevice('POST', focusPath, 200, concurrentRecord),
  ]);
  assert.equal((await afterRestart('POST', focusPath, 200, focusRecord)).task.actualMinutes, 40);
  await secondDevice('POST', focusPath, 409, { ...focusRecord, minutes: 10 });
  await secondDevice('POST', `${recurringPath}/focus`, 409, focusRecord);
  const sameId = (await isolated('POST', tasks, 201, { id: focusTask.id, title: '另一账号同号任务' })).task;
  assert.equal(sameId.actualMinutes, null);
  assert.equal((await isolated('POST', focusPath, 200, focusRecord)).task.actualMinutes, 20);
  await afterRestart('PATCH', `${tasks}/${focusTask.id}`, 200, { actualMinutes: 1439 });
  await afterRestart('POST', focusPath, 409, { id: randomUUID(), minutes: 2 });
  await afterRestart('PATCH', `${tasks}/${focusTask.id}`, 200, { archived: true });
  await afterRestart('POST', focusPath, 409, { id: randomUUID(), minutes: 1 });

  const emptyList = '空清单';
  const oldName = '自由项目';
  const newName = '改名项目';
  for (const name of [null, '  ', '课'.repeat(81)]) await afterRestart('POST', lists, 400, { name });
  const createdList = await afterRestart('POST', lists, 200, { name: ` ${emptyList} ` });
  assert.equal(createdList.lists.includes(emptyList), true);
  assert.deepEqual(await afterRestart('POST', lists, 200, { name: emptyList }), createdList);
  assert.deepEqual((await secondDevice('GET', tasks)).lists, createdList.lists);
  assert.deepEqual(await isolated('GET', lists), { lists: [] });

  const planned = { ...newPlanTask('添加到清单的计划任务'), list: oldName };
  await afterRestart('POST', apply, 200, { id: randomUUID(), entries: [planned] });
  const initialTask = (await secondDevice('GET', tasks)).tasks.find(({ id }) => id === planned.id);
  assert.equal(initialTask.list, oldName);
  const archivedInput = { id: randomUUID(), title: '已完成的同清单任务', list: oldName, archived: true };
  await afterRestart('POST', tasks, 201, archivedInput);
  const closed = (await afterRestart('PATCH', `${tasks}/${archivedInput.id}`, 200, { completed: true })).task;
  const isolatedTask = (await isolated('POST', tasks, 201, { title: '另一账号同名清单', list: oldName })).task;

  await afterRestart('PATCH', lists, 409, { name: oldName, newName: emptyList });
  const rename = { name: oldName, newName };
  const renamed = await afterRestart('PATCH', lists, 200, rename);
  assert.ok(renamed.lists.includes(newName) && !renamed.lists.includes(oldName));
  assert.equal(renamed.changedTasks.length, 2);
  for (const original of [initialTask, closed]) {
    const changed = renamed.changedTasks.find(({ id }) => id === original.id);
    assert.ok(changed.updatedAt > original.updatedAt);
    assert.deepEqual(changed, { ...original, list: newName, updatedAt: changed.updatedAt });
  }
  assert.deepEqual(await afterRestart('PATCH', lists, 200, rename), { lists: renamed.lists, changedTasks: [] });
  assert.deepEqual((await afterRestart('POST', tasks, 200, archivedInput)).task,
    renamed.changedTasks.find(({ id }) => id === archivedInput.id));
  await secondDevice('PATCH', `${tasks}/${initialTask.id}`, 409, { expectedList: oldName, list: '' });
  await secondDevice('PATCH', `${tasks}/${initialTask.id}`, 409, { list: oldName });
  await secondDevice('POST', apply, 409, { id: randomUUID(), entries: [{
    type: 'reschedule', id: initialTask.id, plannedDate: null, expectedUpdatedAt: initialTask.updatedAt,
  }] });

  const deleted = await secondDevice('DELETE', lists, 200, { name: newName });
  assert.equal(deleted.lists.includes(newName), false);
  assert.equal(deleted.changedTasks.length, 2);
  for (const original of renamed.changedTasks) {
    const changed = deleted.changedTasks.find(({ id }) => id === original.id);
    assert.ok(changed.updatedAt > original.updatedAt);
    assert.deepEqual(changed, { ...original, list: '', updatedAt: changed.updatedAt });
  }
  assert.deepEqual(await secondDevice('DELETE', lists, 200, { name: newName }), { lists: deleted.lists, changedTasks: [] });
  const isolatedSnapshot = await isolated('GET', tasks);
  assert.deepEqual(isolatedSnapshot.tasks.find(({ id }) => id === isolatedTask.id), isolatedTask);
  assert.deepEqual(isolatedSnapshot.lists, [oldName]);

  const rollbackList = '不应保存的清单';
  const rollbackTask = { ...newPlanTask('批次失败后应回滚'), list: rollbackList };
  await secondDevice('POST', apply, 409, { id: randomUUID(), entries: [rollbackTask, { ...newPlanTask('旧清单名称'), list: oldName }] });
  const afterDelete = await secondDevice('GET', tasks);
  assert.ok(!afterDelete.lists.includes(rollbackList) && !afterDelete.tasks.some(({ id }) => id === rollbackTask.id));
  assert.ok(afterDelete.tasks.find(({ id }) => id === closed.id).completed);

  const habitDay = '2026-12-04';
  const habitId = randomUUID();
  const habitRequest = { id: habitId, title: '复习单词', days: [1, 2, 3, 4, 5] };
  const habitEndpoint = `/api/habits/${habitId}`;
  const habitHistory = `/api/habits?date=${habitDay}`;
  const { habit } = await afterRestart('POST', '/api/habits', 201, habitRequest);
  assert.equal(habit.id, habitId);
  assert.deepEqual(habit.days, habitRequest.days);
  await afterRestart('PUT', `${habitEndpoint}/check`, 200, { date: habitDay, checked: true });
  await secondDevice('PUT', `${habitEndpoint}/check`, 200, { date: habitDay, checked: true });
  assert.deepEqual((await secondDevice('GET', habitHistory)).marks, [{ habitId, date: habitDay }]);
  assert.deepEqual((await isolated('GET', habitHistory)).habits, []);
  await isolated('PATCH', habitEndpoint, 404, { title: '其他账号改名' });
  await secondDevice('PATCH', habitEndpoint, 200, { archived: true });
  assert.equal((await afterRestart('GET', habitHistory)).habits.at(0).archived, true);
  await afterRestart('PATCH', habitEndpoint, 200, { archived: false });
  await secondDevice('PUT', `${habitEndpoint}/check`, 200, { date: habitDay, checked: false });
  assert.deepEqual((await afterRestart('GET', habitHistory)).marks, []);
  await afterRestart('PUT', `${habitEndpoint}/check`, 200, { date: habitDay, checked: true });

  const diaryPath = `/api/journal/${habitDay}`;
  const diary = { text: '今天复习了近代物理。', nextStep: '整理错题', expectedUpdatedAt: null };
  assert.deepEqual(await afterRestart('GET', diaryPath), { date: habitDay, entry: null });
  const writtenDiary = await afterRestart('PUT', diaryPath, 200, diary);
  assert.equal(writtenDiary.entry.text, diary.text);
  assert.deepEqual(await secondDevice('PUT', diaryPath, 200, diary), writtenDiary);
  await secondDevice('PUT', diaryPath, 409, { ...diary, text: '基于过期版本的笔记' });
  assert.equal((await isolated('GET', diaryPath)).entry, null);
  const nextStep = { id: writtenDiary.entry.nextStepTaskId, title: diary.nextStep, plannedDate: '2026-12-05' };
  await afterRestart('POST', tasks, 201, nextStep);
  await secondDevice('POST', tasks, 200, nextStep);
  const revisedDiary = await afterRestart('PUT', diaryPath, 200, {
    ...diary, text: '复习后记下了重点。', expectedUpdatedAt: writtenDiary.entry.updatedAt,
  });
  assert.equal(revisedDiary.entry.nextStepTaskId, nextStep.id);
  assert.equal((await afterRestart('GET', tasks)).tasks.filter(({ id }) => id === nextStep.id).length, 1);
  const clearedDiary = await secondDevice('PUT', diaryPath, 200, {
    text: '', nextStep: '', expectedUpdatedAt: revisedDiary.entry.updatedAt,
  });
  assert.ok(clearedDiary.entry.updatedAt > revisedDiary.entry.updatedAt);
  await afterRestart('PUT', diaryPath, 409, { ...diary, text: '不能覆盖清空后的笔记' });
  const finalDiary = await afterRestart('PUT', diaryPath, 200, { ...diary, expectedUpdatedAt: clearedDiary.entry.updatedAt });

  const goalId = randomUUID();
  const goalPath = `/api/goals/${goalId}`;
  const goalData = { id: goalId, title: '完成物理复习', targetDate: '2026-12-29' };
  const { goal } = await afterRestart('POST', '/api/goals', 201, goalData);
  assert.equal(goal.targetDate, goalData.targetDate);
  assert.deepEqual((await secondDevice('GET', tasks)).goals, [goal]);
  assert.deepEqual((await secondDevice('POST', '/api/goals', [200, 201], goalData)).goal, goal);
  await isolated('PATCH', goalPath, 404, { title: '不同账号的改动' });
  await isolated('POST', tasks, [400, 404, 409], { title: '不同账号的关联', goalId });
  const { task: goalTask } = await afterRestart('POST', tasks, 201, {
    title: '=1+1', notes: '+带引号的备注"', goalId, plannedDate: habitDay, repeat: 'weekly',
  });
  assert.equal(goalTask.goalId, goalId);
  const goalTaskPath = `${tasks}/${goalTask.id}`;
  assert.equal((await secondDevice('PATCH', goalTaskPath, 200, { dueDate })).task.goalId, goalId);
  await secondDevice('PATCH', goalTaskPath, 409, { goalId: null, expectedGoalId: null });
  const archivedGoal = (await secondDevice('PATCH', goalPath, 200, { archived: true })).goal;
  assert.equal(archivedGoal.archived, true);
  await secondDevice('POST', tasks, [400, 404, 409], { title: '归档后的新关联', goalId });
  const goalCompletion = await afterRestart('PATCH', goalTaskPath, 200, { completed: true, completionDate: habitDay });
  assert.equal(goalCompletion.task.goalId, goalId);
  assert.equal(goalCompletion.nextTask.goalId, null);

  const budgetPath = `/api/budgets/${habitDay}`;
  assert.deepEqual(await afterRestart('GET', budgetPath), { date: habitDay, minutes: null, updatedAt: null });
  const zeroBudgetData = { minutes: 0, expectedUpdatedAt: null };
  const initialBudget = await afterRestart('PUT', budgetPath, 200, zeroBudgetData);
  assert.equal(initialBudget.minutes, 0);
  assert.deepEqual(await secondDevice('GET', budgetPath), initialBudget);
  assert.deepEqual(await secondDevice('PUT', budgetPath, 200, zeroBudgetData), initialBudget);
  await secondDevice('PUT', budgetPath, 409, { minutes: 90, expectedUpdatedAt: null });
  for (const minutes of [-1, 1441, 2.5, '20']) await afterRestart('PUT', budgetPath, 400, { minutes, expectedUpdatedAt: initialBudget.updatedAt });
  await afterRestart('GET', '/api/budgets/2026-02-30', 400);
  const clearedBudget = await afterRestart('PUT', budgetPath, 200, { minutes: null, expectedUpdatedAt: initialBudget.updatedAt });
  assert.equal(clearedBudget.minutes, null);
  assert.ok(clearedBudget.updatedAt > initialBudget.updatedAt);
  await secondDevice('PUT', budgetPath, 409, { minutes: 0, expectedUpdatedAt: null });
  const finalBudget = await secondDevice('PUT', budgetPath, 200, { minutes: 50, expectedUpdatedAt: clearedBudget.updatedAt });
  assert.equal((await isolated('GET', budgetPath)).updatedAt, null);

  const templateId = randomUUID();
  const templateTask = {
    title: '实验报告', notes: '先查看实验数据', list: '学习', priority: 'high', estimateMinutes: 45,
    checklist: [{ title: '处理数据' }, { title: '绘制图表' }],
  };
  const templateData = { id: templateId, name: '实验报告步骤', task: {
    ...templateTask, dueDate: habitDay, completed: true, actualMinutes: 99, goalId,
    checklist: templateTask.checklist.map((entry) => ({ ...entry, id: randomUUID(), completed: true })),
  } };
  const templatePath = `/api/templates/${templateId}`;
  const { template } = await afterRestart('POST', '/api/templates', 201, templateData);
  assert.deepEqual(template.task, templateTask);
  assert.deepEqual((await secondDevice('POST', '/api/templates', 200, templateData)).template, template);
  assert.deepEqual((await secondDevice('GET', '/api/templates')).templates, [template]);
  assert.deepEqual((await isolated('GET', '/api/templates')).templates, []);
  await isolated('PATCH', templatePath, 404, { archived: true });
  await afterRestart('PATCH', templatePath, 200, { archived: true });
  const finalTemplate = (await secondDevice('PATCH', templatePath, 200, { archived: false, name: '通用实验报告' })).template;
  assert.equal(finalTemplate.name, '通用实验报告');

  const studyId = randomUUID();
  const studyPath = `/api/study/${studyId}`;
  const { item: firstStudy } = await afterRestart('POST', '/api/study', 201, {
    id: studyId, title: '近代物理', cue: '光电效应的特点', reference: '有截止频率', nextDate: habitDay,
  });
  assert.deepEqual((await secondDevice('GET', '/api/study')).items, [firstStudy]);
  assert.deepEqual((await isolated('GET', '/api/study')).items, []);
  await isolated('PATCH', studyPath, 404, { archived: true });
  const studyRate = { id: randomUUID(), date: habitDay, result: 'remembered', expectedUpdatedAt: firstStudy.updatedAt };
  const { item: rememberedStudy } = await secondDevice('POST', `${studyPath}/rate`, 200, studyRate);
  assert.equal(rememberedStudy.nextDate, '2026-12-05');
  assert.equal(rememberedStudy.step, 1);
  assert.deepEqual((await afterRestart('POST', `${studyPath}/rate`, 200, studyRate)).item, rememberedStudy);
  await afterRestart('POST', `${studyPath}/rate`, 409, { ...studyRate, id: randomUUID() });
  await afterRestart('POST', `${studyPath}/rate`, 409, { ...studyRate, id: randomUUID(), expectedUpdatedAt: rememberedStudy.updatedAt });
  const { item: twiceRemembered } = await afterRestart('POST', `${studyPath}/rate`, 200, {
    id: randomUUID(), date: '2026-12-05', result: 'remembered', expectedUpdatedAt: rememberedStudy.updatedAt,
  });
  assert.equal(twiceRemembered.nextDate, '2026-12-08');
  const practiceRequest = { id: randomUUID(), date: '2026-12-08', result: 'practice', expectedUpdatedAt: twiceRemembered.updatedAt };
  const { item: practiceStudy } = await secondDevice('POST', `${studyPath}/rate`, 200, practiceRequest);
  assert.equal(practiceStudy.step, 0);
  assert.equal(practiceStudy.nextDate, '2026-12-09');
  const { item: finalStudy } = await afterRestart('PATCH', studyPath, 200, { archived: true, expectedUpdatedAt: practiceStudy.updatedAt });
  await isolated('POST', `${studyPath}/rate`, 404, practiceRequest);
  assert.equal(finalStudy.archived, true);

  const blockId = randomUUID();
  const blockPath = `/api/blocks/${blockId}`;
  const blockList = `/api/blocks?date=${habitDay}`;
  const initialBlock = { id: blockId, date: habitDay, startTime: '09:00', endTime: '10:30', title: '集中复习近代物理' };
  assert.deepEqual(await afterRestart('GET', blockList), { date: habitDay, blocks: [] });
  const { block } = await afterRestart('POST', '/api/blocks', 201, initialBlock);
  assert.equal(block.title, initialBlock.title);
  assert.deepEqual((await secondDevice('POST', '/api/blocks', 200, initialBlock)).block, block);
  assert.deepEqual((await secondDevice('GET', blockList)).blocks, [block]);
  assert.deepEqual((await isolated('GET', blockList)).blocks, []);
  await isolated('PATCH', blockPath, 404, { title: '其他账号', expectedUpdatedAt: block.updatedAt });
  await afterRestart('POST', '/api/blocks', 400, { ...initialBlock, id: randomUUID(), endTime: '09:00' });
  await afterRestart('POST', '/api/blocks', 400, { ...initialBlock, id: randomUUID(), startTime: '25:00' });
  await afterRestart('GET', '/api/blocks?date=2026-02-30', 400);
  const newBlockFields = { endTime: '11:00', expectedUpdatedAt: block.updatedAt };
  const { block: changedBlock } = await secondDevice('PATCH', blockPath, 200, newBlockFields);
  assert.deepEqual((await afterRestart('PATCH', blockPath, 200, newBlockFields)).block, changedBlock);
  await afterRestart('PATCH', blockPath, 409, { startTime: '08:00', expectedUpdatedAt: block.updatedAt });
  const { block: archivedBlock } = await secondDevice('PATCH', blockPath, 200, { archived: true, expectedUpdatedAt: changedBlock.updatedAt });
  const { block: finalBlock } = await afterRestart('PATCH', blockPath, 200, { archived: false, expectedUpdatedAt: archivedBlock.updatedAt });
  assert.equal(finalBlock.endTime, '11:00');

  const resourceId = randomUUID();
  const resourcePath = `/api/resources/${resourceId}`;
  const initialResource = { id: resourceId, title: '公开课讲义', url: 'https://example.com/lesson', note: '复习第五章', tag: '物理' };
  const { resource } = await afterRestart('POST', '/api/resources', 201, initialResource);
  assert.equal(resource.url, initialResource.url);
  assert.deepEqual((await secondDevice('POST', '/api/resources', 200, initialResource)).resource, resource);
  assert.deepEqual((await secondDevice('GET', '/api/resources')).resources, [resource]);
  assert.deepEqual((await isolated('GET', '/api/resources')).resources, []);
  await isolated('PATCH', resourcePath, 404, { archived: true, expectedUpdatedAt: resource.updatedAt });
  for (const url of ['javascript:alert(1)', 'ftp://example.com/test', 'https://name:password@example.com/']) {
    await afterRestart('POST', '/api/resources', 400, { ...initialResource, id: randomUUID(), url });
  }
  const resourceChange = { note: '标出例题', expectedUpdatedAt: resource.updatedAt };
  const { resource: changedResource } = await secondDevice('PATCH', resourcePath, 200, resourceChange);
  assert.deepEqual((await afterRestart('PATCH', resourcePath, 200, resourceChange)).resource, changedResource);
  await afterRestart('PATCH', resourcePath, 409, { tag: '数学', expectedUpdatedAt: resource.updatedAt });
  const { resource: archivedResource } = await secondDevice('PATCH', resourcePath, 200, { archived: true, expectedUpdatedAt: changedResource.updatedAt });
  const { resource: finalResource } = await afterRestart('PATCH', resourcePath, 200, { archived: false, expectedUpdatedAt: archivedResource.updatedAt });
  assert.equal(finalResource.tag, '物理');

  const freeFocusPath = '/api/focus/free';
  const freeFocusList = `${freeFocusPath}?start=2026-12-01&end=2026-12-31`;
  const freeFocus = { id: randomUUID(), title: '不关联任务的阅读', date: habitDay, minutes: 25 };
  const { record: savedFree } = await afterRestart('POST', freeFocusPath, 201, freeFocus, { account: credentials.username });
  assert.equal(savedFree.title, freeFocus.title);
  assert.equal(savedFree.minutes, 25);
  assert.deepEqual((await secondDevice('POST', freeFocusPath, 200, freeFocus)).record, savedFree);
  await secondDevice('POST', freeFocusPath, 409, { ...freeFocus, minutes: 26 });
  await afterRestart('POST', freeFocusPath, 400, { ...freeFocus, id: randomUUID(), minutes: 0 });
  await afterRestart('POST', freeFocusPath, 400, { ...freeFocus, id: randomUUID(), minutes: 181 });
  await afterRestart('GET', `${freeFocusPath}?start=2026-12-31&end=2026-12-01`, 400);
  assert.deepEqual((await secondDevice('GET', freeFocusList)).records, [savedFree]);
  assert.deepEqual((await isolated('GET', freeFocusList)).records, []);
  await afterRestart('GET', freeFocusList, 401, undefined, { account: 'another.account' });
  await isolated('POST', freeFocusPath, 401, { ...freeFocus, id: randomUUID() }, { account: credentials.username });
  await isolated('POST', '/api/logout', 401, {}, { account: credentials.username });
  assert.deepEqual((await isolated('GET', freeFocusList)).records, []);

  const trendsPath = '/api/focus/trends?start=2026-12-01&end=2026-12-31';
  const baseline = await afterRestart('GET', trendsPath);
  assert.deepEqual(baseline.records, [savedFree]);
  assert.deepEqual(baseline.taskDays, []);
  assert.equal(baseline.undated.legacyMinutes, 40 + 17);
  assert.ok(baseline.undated.extraMinutes >= 1439 - 40);
  await afterRestart('GET', trendsPath, 401, undefined, { account: 'another.account' });
  await afterRestart('GET', '/api/focus/trends?start=2026-12-31&end=2026-12-01', 400);
  const report = (await afterRestart('POST', tasks, 201, { title: '跨日实验报告' })).task;
  const reportPath = `${tasks}/${report.id}`;
  const reportFocus = `${reportPath}/focus`;
  const sessions = ['2026-12-10', '2026-12-11', '2026-12-12'].map(date => ({ id: randomUUID(), date, minutes: 25 }));
  for (const date of [null, '', '2026-02-29']) {
    await afterRestart('POST', reportFocus, 400, { ...sessions[0], date });
  }
  for (const session of sessions.toReversed()) await afterRestart('POST', reportFocus, 200, session);
  assert.equal((await secondDevice('POST', reportFocus, 200, sessions[0])).task.actualMinutes, 75);
  await secondDevice('POST', reportFocus, 409, { ...sessions[0], date: sessions[1].date });
  const reportDays = sessions.map(({ date, minutes }) => ({ date, minutes, count: 1 }));
  const reportTrends = { ...baseline, taskDays: reportDays };
  assert.deepEqual(await secondDevice('GET', trendsPath), reportTrends);
  assert.deepEqual((await afterRestart('GET', '/api/focus/trends?start=2026-12-11&end=2026-12-11')).taskDays, [reportDays[1]]);
  for (const completed of [true, false]) {
    await afterRestart('PATCH', reportPath, 200, { completed });
    assert.deepEqual(await secondDevice('GET', trendsPath), reportTrends);
  }
  await afterRestart('PATCH', reportPath, 200, { actualMinutes: 80 });
  assert.equal((await secondDevice('GET', trendsPath)).undated.extraMinutes, baseline.undated.extraMinutes + 5);
  await secondDevice('POST', reportFocus, 200, { ...sessions[2], id: randomUUID(), minutes: 5 });
  assert.deepEqual((await afterRestart('GET', trendsPath)).taskDays.at(-1), { date: sessions[2].date, minutes: 30, count: 2 });
  assert.deepEqual(await isolated('GET', trendsPath), {
    records: [], taskDays: [], undated: { legacyMinutes: 20, extraMinutes: 0 },
  });

  const { task: boardTask } = await afterRestart('POST', tasks, 201, { title: '看板快捷调整', plannedDate: habitDay, dueDate, dueTime });
  const boardPath = `${tasks}/${boardTask.id}`;
  const nextBoardDate = '2026-12-05';
  const boardMove = { plannedDate: nextBoardDate, expectedUpdatedAt: boardTask.updatedAt };
  const { task: movedBoardTask } = await secondDevice('PATCH', boardPath, 200, boardMove);
  assert.equal(movedBoardTask.plannedDate, nextBoardDate);
  assert.equal(movedBoardTask.dueDate, dueDate);
  assert.equal(movedBoardTask.dueTime, dueTime);
  assert.deepEqual((await afterRestart('PATCH', boardPath, 200, boardMove)).task, movedBoardTask);
  await afterRestart('PATCH', boardPath, 409, { plannedDate: null, expectedUpdatedAt: boardTask.updatedAt });
  await afterRestart('PATCH', boardPath, 400, { ...boardMove, notes: '其他字段不能随快捷改期提交' });
  await isolated('PATCH', boardPath, 404, boardMove);
  const { task: completedBoardTask } = await afterRestart('PATCH', boardPath, 200, { completed: true });
  await secondDevice('PATCH', boardPath, 409, { plannedDate: null, expectedUpdatedAt: completedBoardTask.updatedAt });

  const exportPath = '/api/export';
  const exported = await afterRestart('GET', exportPath);
  assert.deepEqual(exported.goals, [archivedGoal]);
  assert.equal(exported.tasks.find(({ id }) => id === goalTask.id).title, '=1+1');
  assert.ok(exported.tasks.every(({ id }) => id !== isolatedTask.id));
  assert.deepEqual(exported.habitMarks, [{ habitId, date: habitDay }]);
  assert.equal(exported.journal[0].text, diary.text);
  assert.equal(exported.focusRecords.find(({ id }) => id === focusRecord.id).date, null);
  assert.deepEqual(exported.focusRecords.find(({ id }) => id === legacyFocusId),
    { id: legacyFocusId, taskId: legacyId, minutes: 17, date: null });
  for (const session of sessions) {
    assert.deepEqual(exported.focusRecords.find(({ id }) => id === session.id), { ...session, taskId: report.id });
  }
  assert.deepEqual(exported.dailyBudgets, [finalBudget]);
  assert.deepEqual(exported.templates, [finalTemplate]);
  assert.deepEqual(exported.studyItems, [finalStudy]);
  assert.equal(exported.studyEvents.length, 3);
  assert.deepEqual(exported.studyEvents.map(({ result }) => result), ['remembered', 'remembered', 'practice']);
  assert.deepEqual(exported.timeBlocks, [finalBlock]);
  assert.deepEqual(exported.resources, [finalResource]);
  assert.deepEqual(exported.freeFocusRecords, [savedFree]);
  assert.equal(Object.hasOwn(exported, 'sessions'), false);
  assert.equal((await isolated('GET', exportPath)).goals.length, 0);
  const isolatedExport = await isolated('GET', exportPath);
  for (const key of ['dailyBudgets', 'templates', 'studyItems', 'studyEvents', 'timeBlocks', 'resources', 'freeFocusRecords']) assert.deepEqual(isolatedExport[key], []);
  await afterRestart('GET', `${exportPath}?format=invalid`, 400);
  const xlsx = await afterRestart('GET', `${exportPath}?format=xlsx`, 200, undefined, { raw: true });
  assert.equal(xlsx.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(xlsx.headers.get('content-disposition'), /^attachment;.*\.xlsx/i);
  assert.match(xlsx.headers.get('cache-control'), /no-store/);
  assert.deepEqual(xlsx.bytes.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const csv = await afterRestart('GET', `${exportPath}?format=csv`, 200, undefined, { raw: true });
  assert.equal(csv.text[0], '\uFEFF');
  assert.match(csv.headers.get('content-disposition'), /^attachment;/);
  assert.match(csv.headers.get('content-type'), /^text\/csv/);
  assert.match(csv.headers.get('cache-control'), /no-store/);
  assert.ok(csv.text.includes(`"'=1+1"`) && csv.text.includes(`"'+带引号的备注"""`));

  await server.stop();
  server = spawnServer();
  const recovered = device(await server.ready);
  await recovered('POST', '/api/login', 200, credentials);
  const recoveredCompletion = await recovered('PATCH', recurringPath, 200, complete);
  assert.equal(recoveredCompletion.task.completedAt, restoredHistory.completedAt);
  assert.equal(recoveredCompletion.nextTask.id, editedSuccessor.id);
  const recoveredFocus = (await recovered('POST', focusPath, 200, concurrentRecord)).task;
  assert.equal(recoveredFocus.actualMinutes, 1439);
  assert.equal(recoveredFocus.archived, true);
  const afterListRestart = await recovered('GET', tasks);
  assert.deepEqual((await recovered('GET', habitHistory)).marks, [{ habitId, date: habitDay }]);
  assert.deepEqual(await recovered('GET', diaryPath), finalDiary);
  assert.deepEqual((await recovered('GET', '/api/goals')).goals, [archivedGoal]);
  assert.deepEqual(await recovered('GET', budgetPath), finalBudget);
  assert.deepEqual((await recovered('GET', '/api/templates')).templates, [finalTemplate]);
  assert.deepEqual((await recovered('GET', '/api/study')).items, [finalStudy]);
  assert.deepEqual((await recovered('POST', `${studyPath}/rate`, 200, practiceRequest)).item, finalStudy);
  assert.deepEqual((await recovered('GET', blockList)).blocks, [finalBlock]);
  assert.deepEqual((await recovered('GET', '/api/resources')).resources, [finalResource]);
  assert.deepEqual((await recovered('GET', freeFocusList)).records, [savedFree]);
  assert.deepEqual((await recovered('POST', freeFocusPath, 200, freeFocus)).record, savedFree);
  assert.deepEqual(afterListRestart.lists, deleted.lists);
  assert.equal(afterListRestart.tasks.some(({ list }) => list === emptyList), false);
  await recovered('POST', tasks, 409, { title: '过期编辑中的任务', list: oldName });
  const recreated = await recovered('POST', lists, 200, { name: oldName });
  assert.ok(recreated.lists.includes(oldName));
  const quick = {id:randomUUID(),title:'快速安排测试',plannedDate:'2031-05-12',estimateMinutes:30,
    slot:{startTime:'13:30',endTime:'14:00'},notes:'详细安排',priority:'high'};
  const timed = await recovered('POST','/api/tasks/scheduled',201,quick);
  assert.deepEqual(timed.task.slot,quick.slot);
  assert.equal(timed.task.notes,quick.notes);
  await recovered('POST','/api/tasks/scheduled',200,quick);
  const conflictId = randomUUID();
  await recovered('POST','/api/tasks/scheduled',409,{...quick,id:conflictId});
  assert.ok(!(await recovered('GET',tasks)).tasks.some(t=>t.id===conflictId));
  assert.equal((await recovered('GET','/api/blocks?date=2031-05-12')).blocks.length,1);
  const parallel = {...quick,id:conflictId,allowOverlap:true};
  await recovered('POST','/api/tasks/scheduled',201,parallel);
  await recovered('POST','/api/tasks/scheduled',200,parallel);
  assert.equal((await recovered('GET','/api/blocks?date=2031-05-12')).blocks.length,2);
  assert.equal((await recovered('POST', tasks, 201, { title: '加入重建的清单', list: oldName })).task.list, oldName);

  console.log('工作台接口验证通过：迁移、同步、任务、习惯、目标、复盘、时间预算、模板、学习复习、日程、资料夹、自由专注、快捷改期、导出与账号隔离。');
} finally {
  await server?.stop();
  const actual = await realpath(dataDirectory);
  if (resolve(actual) !== resolve(dataDirectory) || dirname(actual) !== temporaryRoot
      || !basename(actual).startsWith(directoryPrefix)) {
    throw new Error('Refusing to remove data outside the owned test directory.');
  }
  await rm(actual, { recursive: true });
}
