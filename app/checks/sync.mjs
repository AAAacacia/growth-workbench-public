import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = await realpath(tmpdir());
const dataDirectory = await mkdtemp(join(temporaryRoot, 'growth-workbench-sync-'));
const originalDate = '2026-12-04';
const movedDate = '2026-12-07';
const username = 'sync.pilot';
const password = 'pilot-check-password-37';

function startServer() {
  const processHandle = spawn(process.execPath, ['server.mjs'], {
    cwd: projectDirectory,
    env: { ...process.env, PORT: '0', WORKBENCH_DATA_DIR: dataDirectory },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let messages = '';

  const exited = new Promise((resolveExit) => {
    processHandle.once('close', resolveExit);
  });

  const ready = new Promise((resolveReady, rejectReady) => {
    const deadline = setTimeout(() => {
      rejectReady(new Error(`Server did not report a local URL.\n${messages}`));
    }, 10_000);

    processHandle.stdout.on('data', (chunk) => {
      messages = (messages + chunk).slice(-8_000);
      const localURL = messages.match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[0];
      if (localURL) {
        clearTimeout(deadline);
        resolveReady(localURL);
      }
    });
    processHandle.stderr.on('data', (chunk) => {
      messages = (messages + chunk).slice(-8_000);
    });
    processHandle.once('error', (error) => {
      clearTimeout(deadline);
      rejectReady(error);
    });
    processHandle.once('close', (code) => {
      clearTimeout(deadline);
      rejectReady(new Error(`Server stopped before reporting a local URL (${code}).\n${messages}`));
    });
  });

  return {
    ready,
    async stop() {
      if (processHandle.exitCode === null && processHandle.signalCode === null) {
        processHandle.kill();
      }
      await exited;
    },
  };
}

function deviceAt(baseURL) {
  const cookies = new Map();

  return async function request(method, path, payload, status) {
    const headers = {};
    if (cookies.size > 0) {
      headers.Cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers.Origin = baseURL;
    }

    const response = await fetch(`${baseURL}${path}`, {
      method,
      headers,
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(6_000),
    });
    for (const setCookie of response.headers.getSetCookie()) {
      const pair = setCookie.split(';', 1)[0];
      const equal = pair.indexOf('=');
      if (equal !== -1) {
        const name = pair.slice(0, equal);
        const value = pair.slice(equal + 1);
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
    }

    const responseText = await response.text();
    const expected = status ?? [200, 201];
    assert.ok(expected.includes(response.status), `${method} ${path}: ${response.status} ${responseText}`);
    return JSON.parse(responseText);
  };
}

async function removeTestData() {
  const actual = await realpath(dataDirectory);
  if (resolve(actual) !== resolve(dataDirectory) || dirname(actual) !== temporaryRoot
      || !basename(actual).startsWith('growth-workbench-sync-')) {
    throw new Error('Refusing to remove data outside the temporary test directory.');
  }
  await rm(actual, { recursive: true });
}

let server = startServer();
try {
  const origin = await server.ready;
  const desktop = deviceAt(origin);
  const phone = deviceAt(origin);
  const otherAccount = deviceAt(origin);
  const id = randomUUID();
  const taskPath = `/api/tasks/${id}`;
  const newTask = { id, title: '整理三道电路题', plannedDate: originalDate };

  assert.deepEqual(await desktop('GET', '/api/me'), { user: null });
  assert.equal((await desktop('POST', '/api/register', { username, password })).user.username, username);
  assert.deepEqual(await phone('GET', '/api/me'), { user: null });
  assert.equal((await phone('POST', '/api/login', { username, password })).user.username, username);

  const saved = (await desktop('POST', '/api/tasks', newTask)).task;
  assert.equal(saved.id, id);
  assert.equal(saved.title, newTask.title);
  assert.equal(saved.plannedDate, originalDate);
  assert.equal(saved.completed, false);
  assert.deepEqual((await phone('GET', '/api/tasks')).tasks, [saved]);

  const retriedCreate = (await desktop('POST', '/api/tasks', newTask)).task;
  assert.equal(retriedCreate.id, id);
  assert.equal((await phone('GET', '/api/tasks')).tasks.length, 1);

  await Promise.all([
    desktop('PATCH', taskPath, { plannedDate: movedDate }),
    phone('PATCH', taskPath, { completed: true }),
  ]);

  const updated = (await desktop('GET', '/api/tasks')).tasks[0];
  assert.equal(updated.id, id);
  assert.equal(updated.title, newTask.title);
  assert.equal(updated.plannedDate, movedDate);
  assert.equal(updated.completed, true);
  assert.ok(typeof updated.completedAt === 'string' && Number.isFinite(Date.parse(updated.completedAt)));
  assert.deepEqual((await phone('GET', '/api/tasks')).tasks, [updated]);
  assert.equal((await phone('PATCH', taskPath, { completed: true })).task.completedAt, updated.completedAt);

  await otherAccount('POST', '/api/register', { username: 'separate.pilot', password });
  assert.deepEqual((await otherAccount('GET', '/api/tasks')).tasks, []);

  await phone('POST', '/api/logout', {});
  assert.deepEqual(await phone('GET', '/api/me'), { user: null });
  assert.equal((await desktop('GET', '/api/me')).user.username, username);

  await server.stop();
  server = startServer();
  const afterRestart = deviceAt(await server.ready);
  await afterRestart('POST', '/api/login', { username, password });
  const persisted = (await afterRestart('GET', '/api/tasks')).tasks[0];
  assert.equal(persisted.id, id);
  assert.equal(persisted.plannedDate, movedDate);
  assert.equal(persisted.completed, true);
  assert.equal(persisted.completedAt, updated.completedAt);

  console.log('双端同步验证通过：独立登录、任务传递、并行改期与完成、重复请求、账号隔离、重启持久化。');
} finally {
  await server.stop();
  await removeTestData();
}
