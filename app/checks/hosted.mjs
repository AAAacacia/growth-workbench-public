import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = await realpath(tmpdir());
const dataPrefix = 'growth-workbench-hosted-';
const dataDirectory = await mkdtemp(join(temporaryRoot, dataPrefix));
const origin = new URL('https://workbench.example.test');
const inviteCode = randomUUID();
const credentials = { username: 'hosted.pilot', password: 'hosted-check-password-37' };

function startHosted(registrationInvite, railwayProfile, open = false) {
  const env = {
    ...process.env,
    PORT: '0',
    WORKBENCH_OPEN_REGISTRATION: open ? '1' : '0',
    WORKBENCH_BIND_HOST: '127.0.0.1',
    WORKBENCH_DATA_DIR: dataDirectory,
  };
  for (const key of ['WORKBENCH_PUBLIC_ORIGIN', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_PUBLIC_DOMAIN', 'RAILWAY_VOLUME_MOUNT_PATH']) {
    delete env[key];
  }
  if (railwayProfile) Object.assign(env, railwayProfile);
  else env.WORKBENCH_PUBLIC_ORIGIN = origin.origin;
  if (registrationInvite) env.WORKBENCH_INVITE_CODE = registrationInvite;
  else delete env.WORKBENCH_INVITE_CODE;

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: projectDirectory, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const closed = new Promise((done) => child.once('close', done));
  let messages = '';
  const ready = new Promise((resolvePort, rejectReady) => {
    const timeout = setTimeout(() => {
      rejectReady(new Error(`Hosted server readiness timed out.\n${messages}`));
    }, 10_000);
    child.stdout.on('data', (chunk) => {
      messages = (messages + chunk).slice(-6000);
      const match = messages.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
        clearTimeout(timeout);
        resolvePort(Number(match[1]));
      }
    });
    child.stderr.on('data', (chunk) => {
      messages = (messages + chunk).slice(-6000);
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      rejectReady(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      rejectReady(new Error(`Hosted server stopped before startup (${code}).\n${messages}`));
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

function testDevice(port, publicOrigin = origin, host = publicOrigin.host) {
  const cookies = new Map();
  return {
    async request(method, pathname, expectedStatus, payload, requestOrigin = publicOrigin.origin) {
      const headers = { Host: host, 'X-Forwarded-Proto': 'https' };
      const json = payload === undefined ? undefined : JSON.stringify(payload);
      if (json !== undefined) {
        headers.Origin = requestOrigin;
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(json);
      }
      if (cookies.size) headers.Cookie = [...cookies.values()].join('; ');

      // CI connects only to TCP loopback and simulates the request from the HTTPS reverse proxy.
      const result = await new Promise((resolveResponse, rejectResponse) => {
        const outgoing = request({
          hostname: '127.0.0.1', port, method, path: pathname, headers,
          signal: AbortSignal.timeout(6000),
        }, (incoming) => {
          let text = '';
          incoming.setEncoding('utf8');
          incoming.on('data', (chunk) => { text += chunk; });
          incoming.on('error', rejectResponse);
          incoming.once('end', () => {
            resolveResponse({ status: incoming.statusCode, headers: incoming.headers, text });
          });
        });
        outgoing.on('error', rejectResponse);
        outgoing.end(json);
      });

      assert.equal(result.status, expectedStatus, `${method} ${pathname}: ${result.text}`);
      for (const setCookie of result.headers['set-cookie'] ?? []) {
        const pair = setCookie.split(';', 1)[0];
        const equals = pair.indexOf('=');
        const name = pair.slice(0, equals);
        if (pair.slice(equals + 1)) cookies.set(name, pair);
        else cookies.delete(name);
      }
      if (result.headers['content-type']?.startsWith('application/json') && result.text) {
        return { ...result, body: JSON.parse(result.text) };
      }
      return result;
    },
    setPort(newPort) { port = newPort; },
  };
}

function secureSession(result) {
  const cookie = result.headers['set-cookie']?.[0];
  assert.ok(cookie, 'Expected a session cookie');
  assert.match(cookie, /(?:^|;\s*)Secure(?:;|$)/i);
  assert.match(cookie, /(?:^|;\s*)HttpOnly(?:;|$)/i);
  assert.match(cookie, /(?:^|;\s*)SameSite=(?:Lax|Strict)(?:;|$)/i);
  return cookie.split(';', 1)[0];
}

async function removeTestData() {
  const actual = await realpath(dataDirectory);
  if (resolve(actual) !== resolve(dataDirectory) || dirname(actual) !== temporaryRoot
      || !basename(actual).startsWith(dataPrefix)) {
    throw new Error('Refusing to remove data outside the owned test directory.');
  }
  await rm(actual, { recursive: true });
}

let server = startHosted();
try {
  const closedSignup = testDevice(await server.ready);
  await closedSignup.request('GET', '/healthz', 200);
  await closedSignup.request('HEAD', '/healthz', 200);
  assert.match((await closedSignup.request('GET', '/', 200)).text, /id="auth-form"/);
  const closedStatus = await closedSignup.request('GET', '/api/me', 200);
  assert.deepEqual(closedStatus.body, { user: null, registrationOpen: false, inviteRequired: false });
  await closedSignup.request('POST', '/api/register', 403, credentials);

  await server.stop();
  server = startHosted(null, null, true);
  const signupPort = await server.ready;
  const visitor = testDevice(signupPort);
  assert.deepEqual((await visitor.request('GET', '/api/me', 200)).body,
    {user:null, registrationOpen:true, inviteRequired:false});
  const member = {...credentials, username:'open.pilot'};
  await visitor.request('POST', '/api/register', 201, member);
  assert.equal((await visitor.request('GET', '/api/me', 200)).body.user.username, member.username);
  const otherVisitor = testDevice(signupPort);
  await otherVisitor.request('POST', '/api/register', 409, member);
  await otherVisitor.request('POST', '/api/register', 201, {...member, username:'open.other'});
  assert.equal((await otherVisitor.request('GET', '/api/me', 200)).body.user.username, 'open.other');

  await server.stop();
  server = startHosted(inviteCode);
  const port = await server.ready;
  const desktop = testDevice(port);
  const phone = testDevice(port);
  const anonymous = await phone.request('GET', '/api/me', 200);
  assert.deepEqual(anonymous.body, { user: null, registrationOpen: true, inviteRequired: true });
  assert.match(anonymous.headers['cache-control'], /\bno-store\b/);
  await phone.request('POST', '/api/register', 403, credentials);
  const registered = await desktop.request('POST', '/api/register', 201, { ...credentials, inviteCode });
  const signedIn = await phone.request('POST', '/api/login', 200, credentials);
  assert.equal(registered.body.user.username, credentials.username);
  assert.equal(signedIn.body.user.username, credentials.username);
  assert.notEqual(secureSession(registered), secureSession(signedIn));

  const id = randomUUID();
  const title = '整理三道电路题';
  const plannedDate = '2026-12-04';
  const movedDate = '2026-12-07';
  const taskPath = `/api/tasks/${id}`;
  const saved = (await desktop.request('POST', '/api/tasks', 201, { id, title, plannedDate })).body.task;
  assert.equal(saved.id, id);
  assert.equal(saved.title, title);
  assert.equal(saved.plannedDate, plannedDate);
  assert.equal(saved.completed, false);
  assert.deepEqual((await phone.request('GET', '/api/tasks', 200)).body.tasks, [saved]);

  await Promise.all([
    desktop.request('PATCH', taskPath, 200, { plannedDate: movedDate }),
    phone.request('PATCH', taskPath, 200, { completed: true }),
  ]);
  const updated = (await desktop.request('GET', '/api/tasks', 200)).body.tasks[0];
  assert.equal(updated.id, id);
  assert.equal(updated.plannedDate, movedDate);
  assert.equal(updated.completed, true);
  assert.ok(Number.isFinite(Date.parse(updated.completedAt)));
  assert.deepEqual((await phone.request('GET', '/api/tasks', 200)).body.tasks, [updated]);

  const separateAccount = testDevice(port);
  await separateAccount.request('GET', '/api/tasks', 401);
  await separateAccount.request('POST', '/api/register', 201, {
    ...credentials, username: 'hosted.separate', inviteCode,
  });
  assert.deepEqual((await separateAccount.request('GET', '/api/tasks', 200)).body.tasks, []);

  await server.stop();
  server = startHosted(inviteCode);
  const restartedPort = await server.ready;
  desktop.setPort(restartedPort);
  phone.setPort(restartedPort);
  await phone.request('GET', '/healthz', 200);
  assert.deepEqual((await desktop.request('GET', '/api/tasks', 200)).body.tasks, [updated]);
  const loggedOut = await phone.request('POST', '/api/logout', 200, {});
  secureSession(loggedOut);
  assert.equal((await phone.request('GET', '/api/me', 200)).body.user, null);
  assert.equal((await desktop.request('GET', '/api/me', 200)).body.user.username, credentials.username);

  const railwayOrigin = new URL('https://growth-workbench-fixture.up.railway.app');
  const railwayVolume = join(dataDirectory, 'railway-volume');
  await mkdir(railwayVolume);
  const railwayProfile = {
    RAILWAY_ENVIRONMENT_ID: 'fixture',
    RAILWAY_PUBLIC_DOMAIN: railwayOrigin.host,
  };

  await server.stop();
  server = startHosted(inviteCode, railwayProfile);
  await assert.rejects(server.ready, /RAILWAY_VOLUME_MOUNT_PATH/);
  await server.stop();

  railwayProfile.RAILWAY_VOLUME_MOUNT_PATH = railwayVolume;
  server = startHosted(inviteCode, railwayProfile);
  const railwayPort = await server.ready;
  const healthcheck = testDevice(railwayPort, railwayOrigin, 'healthcheck.railway.app');
  assert.equal((await healthcheck.request('GET', '/healthz', 200)).text, 'ok\n');
  assert.equal((await healthcheck.request('HEAD', '/healthz', 200)).text, '');
  await healthcheck.request('GET', '/', 403);

  const railwayDevice = testDevice(railwayPort, railwayOrigin);
  assert.match((await railwayDevice.request('GET', '/', 200)).text, /id="auth-form"/);
  assert.deepEqual((await railwayDevice.request('GET', '/api/me', 200)).body, {
    user: null, registrationOpen: true, inviteRequired: true,
  });
  await railwayDevice.request('POST', '/api/register', 403, { ...credentials, inviteCode }, `http://${railwayOrigin.host}`);
  secureSession(await railwayDevice.request('POST', '/api/register', 201, { ...credentials, inviteCode }));
  const railwayTask = (await railwayDevice.request('POST', '/api/tasks', 201, { id, title, plannedDate })).body.task;
  assert.ok((await stat(join(railwayVolume, 'growth-workbench', 'workbench.sqlite'))).isFile());

  await server.stop();
  server = startHosted(inviteCode, railwayProfile);
  railwayDevice.setPort(await server.ready);
  assert.deepEqual((await railwayDevice.request('GET', '/api/tasks', 200)).body.tasks, [railwayTask]);

  console.log('托管模式验证通过：健康检查、邀请注册、安全登录会话、账号隔离、双端同步与重启持久化，含 Railway 持久卷。');
} finally {
  await server.stop();
  await removeTestData();
}
