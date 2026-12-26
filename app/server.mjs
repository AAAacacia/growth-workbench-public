import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { accessSync, closeSync, constants, fchownSync, lstatSync, mkdirSync, mkdtempSync, openSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isIP, isIPv4 } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createTextInterpreter } from './ai-assistant.mjs';
import { coachEnabled, makeCoach, directCoach, serverCoach } from './coach.mjs';
import { supportsTransfer, exchange, transfer } from './coach-transfer.mjs';
const askCoach = makeCoach();
import { sendWorkspaceExport } from './export-data.mjs';
import { createGoalStore } from './goal-store.mjs';
import { createHabitStore } from './habit-store.mjs';
import { createJournalStore } from './journal-store.mjs';
import { createBudgetStore } from './budget-store.mjs';
import { createTemplateStore } from './template-store.mjs';
import { createStudyStore } from './study-store.mjs';
import { createBlockStore } from './block-store.mjs';
import { createResourceStore } from './resource-store.mjs';
import { createFreeFocusStore } from './free-focus-store.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const mode = selectMode(process.argv.slice(2));
const cloudCoach=serverCoach(mode);
// Keep hosted registration closed by default. A configured invitation takes precedence.
const registrationOpen = !mode.hosted || Boolean(mode.inviteHash) || process.env.WORKBENCH_OPEN_REGISTRATION === '1';
const interpreter = createTextInterpreter(process.env);
const port = Number(process.env.PORT ?? (mode.phone ? 4318 : 4317));
const dataDir = selectDataDir();
const sessionLifetime = mode.trial ? 8 * 3600 : 14 * 24 * 60 * 60;
const sessionCookie = mode.trial ? 'wb_trial_' + port : mode.hosted ? '__Host-workbench_session'
  : mode.phone ? 'workbench_phone_session' : 'workbench_session';
const passwordLength = 64;
const hashPassword = promisify(scrypt);
const missingUserSalt = randomBytes(16);
const missingUserHash = randomBytes(passwordLength);
const authWindowMs = 60_000;
const authHitsByClient = new Map();
let authWindowStart = 0;
let authHits = 0;
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/guide', ['guide.html', 'text/html; charset=utf-8']],
  ['/guide.css', ['guide.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/coach.js', ['coach.js', 'text/javascript; charset=utf-8']],
  ['/lists.js', ['lists.js', 'text/javascript; charset=utf-8']],
  ['/planner.mjs', ['planner.mjs', 'text/javascript; charset=utf-8']],
  ['/planning.js', ['planning.js', 'text/javascript; charset=utf-8']],
  ['/task-details.js', ['task-details.js', 'text/javascript; charset=utf-8']],
  ['/review.js', ['review.js', 'text/javascript; charset=utf-8']],
  ['/review.css', ['review.css', 'text/css; charset=utf-8']],
  ['/focus.js', ['focus.js', 'text/javascript; charset=utf-8']],
  ['/habits.js', ['habits.js', 'text/javascript; charset=utf-8']],
  ['/habits.css', ['habits.css', 'text/css; charset=utf-8']],
  ['/goals.js', ['goals.js', 'text/javascript; charset=utf-8']],
  ['/goals.css', ['goals.css', 'text/css; charset=utf-8']],
  ['/journal.js', ['journal.js', 'text/javascript; charset=utf-8']],
  ['/journal.css', ['journal.css', 'text/css; charset=utf-8']],
  ['/bulk-tasks.js', ['bulk-tasks.js', 'text/javascript; charset=utf-8']],
  ['/bulk-tasks.css', ['bulk-tasks.css', 'text/css; charset=utf-8']],
  ['/time-budget.js', ['time-budget.js', 'text/javascript; charset=utf-8']],
  ['/time-budget.css', ['time-budget.css', 'text/css; charset=utf-8']],
  ['/templates.js', ['templates.js', 'text/javascript; charset=utf-8']],
  ['/templates.css', ['templates.css', 'text/css; charset=utf-8']],
  ['/study-review.js', ['study-review.js', 'text/javascript; charset=utf-8']],
  ['/study-review.css', ['study-review.css', 'text/css; charset=utf-8']],
  ['/time-blocks.js', ['time-blocks.js', 'text/javascript; charset=utf-8']],
  ['/time-blocks.css', ['time-blocks.css', 'text/css; charset=utf-8']],
  ['/resources.js', ['resources.js', 'text/javascript; charset=utf-8']],
  ['/resources.css', ['resources.css', 'text/css; charset=utf-8']],
  ['/quick-finder.js', ['quick-finder.js', 'text/javascript; charset=utf-8']],
  ['/quick-finder.css', ['quick-finder.css', 'text/css; charset=utf-8']],
  ['/premium.css', ['premium.css', 'text/css; charset=utf-8']],
  ['/task-board.js', ['task-board.js', 'text/javascript; charset=utf-8']],
  ['/task-board.css', ['task-board.css', 'text/css; charset=utf-8']],
  ['/focus-enhancements.css', ['focus-enhancements.css', 'text/css; charset=utf-8']],
  ['/trends.js', ['trends.js', 'text/javascript; charset=utf-8']],
  ['/trends.css', ['trends.css', 'text/css; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

function isPrivateIPv4(address) {
  if (!isIPv4(address)) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 10 || first === 172 && second >= 16 && second <= 31
    || first === 192 && second === 168;
}

function ipv4Number(address) {
  return address.split('.').reduce((number, octet) => number * 256 + Number(octet), 0);
}

function samePrivateSubnet(address, entry) {
  if (!isPrivateIPv4(address)) return false;
  const mask = ipv4Number(entry.netmask);
  return (ipv4Number(address) & mask) === (ipv4Number(entry.address) & mask);
}

function configError(message) {
  console.error(message);
  process.exit(1);
}

function selectHostedMode(args, input, railway) {
  if (args.length) configError('公网模式不能与手机试用模式同时使用。');
  const address = process.env.WORKBENCH_BIND_HOST ?? (railway ? '0.0.0.0' : '127.0.0.1');
  if (address !== '127.0.0.1' && address !== '0.0.0.0') {
    configError('WORKBENCH_BIND_HOST 必须为 127.0.0.1，或为隔离容器网络指定 0.0.0.0。');
  }
  let origin;
  try {
    origin = new URL(input);
  } catch {
    configError('WORKBENCH_PUBLIC_ORIGIN 必须是完整的 HTTPS 域名地址。');
  }
  const dnsName = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/.test(input) || origin.protocol !== 'https:'
    || !dnsName.test(origin.hostname) || isIP(origin.hostname) || origin.hostname.length > 253) {
    configError('WORKBENCH_PUBLIC_ORIGIN 必须是 HTTPS 域名地址，且不能包含路径、查询参数或凭据。');
  }
  const invite = process.env.WORKBENCH_INVITE_CODE ?? '';
  if (invite && (invite.length < 16 || invite.length > 128 || /\s/.test(invite))) {
    configError('WORKBENCH_INVITE_CODE 需要 16–128 个非空白字符，留空可关闭注册。');
  }
  return { hosted: true, railway, phone: false, address, origin, inviteHash: invite ? inviteDigest(invite) : null };
}

function selectMode(args) {
  const publicDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const trial = process.env.WORKBENCH_HTTP_TRIAL_ORIGIN;
  if (trial !== undefined) {
    const address = /^http:\/\/(\d+\.\d+\.\d+\.\d+):(\d+)$/.exec(trial);
    if (!address || isIP(address[1]) !== 4 || address[2] !== process.env.PORT ||
        +address[2] < 1024 || +address[2] > 65535 || String(+address[2]) !== address[2] ||
        args.length || publicDomain || process.env.RAILWAY_ENVIRONMENT_ID || process.env.WORKBENCH_PUBLIC_ORIGIN ||
        !process.env.WORKBENCH_DATA_DIR) configError('HTTP 试用必须单独指定 IPv4、相同端口和独立数据目录。');
    const invite = process.env.WORKBENCH_INVITE_CODE || '';
    if (invite && !/^\S{16,128}$/.test(invite)) configError('请使用 16 至 128 位邀请码。');
    return { trial:true, hosted:true, railway:false, phone:false, address:'0.0.0.0',
      origin:new URL(trial), inviteHash:invite ? inviteDigest(invite) : null };
  }
  const railway = publicDomain !== undefined || process.env.RAILWAY_ENVIRONMENT_ID !== undefined;
  const publicOrigin = process.env.WORKBENCH_PUBLIC_ORIGIN ?? (publicDomain && `https://${publicDomain}`);
  if (railway && !publicOrigin) configError('请先在 Railway 生成公网域名，或配置 WORKBENCH_PUBLIC_ORIGIN。');
  if (publicOrigin !== undefined) return selectHostedMode(args, publicOrigin, railway);
  if (args.length === 0) return { phone: false, address: '127.0.0.1' };
  if (args[0] !== '--phone-preview' || args.length > 2) {
    configError('用法：node server.mjs [--phone-preview [本机私有 IPv4 地址]]');
  }
  if (process.env.WORKBENCH_DATA_DIR !== undefined) {
    configError('手机试用使用独立的临时数据，请清除 WORKBENCH_DATA_DIR 后重试。');
  }

  const privateInterfaces = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    entries.filter((entry) => !entry.internal && isPrivateIPv4(entry.address)
      && isIPv4(entry.netmask) && entry.netmask !== '0.0.0.0')
      .map((entry) => ({ ...entry, name })));

  const selectedAddress = args[1];
  if (selectedAddress !== undefined) {
    const selected = privateInterfaces.find(({ address }) => address === selectedAddress);
    if (!selected) configError('手机试用地址必须是已连接的本机私有 IPv4 地址。');
    return { phone: true, ...selected };
  }

  const wifiInterfaces = privateInterfaces.filter(({ name }) =>
    /wi[ -]?fi|wlan|wireless|无线/i.test(name)
    && !/vmware|virtual|vethernet|tailscale|wireguard|vpn|tap|tunnel|wsl|docker/i.test(name));
  if (wifiInterfaces.length === 1) return { phone: true, ...wifiInterfaces[0] };
  if (wifiInterfaces.length > 1) {
    const addresses = wifiInterfaces.map(({ address }) => address).join('、');
    configError(`检测到多个 Wi-Fi 私有地址（${addresses}）。请用 node server.mjs --phone-preview 私有地址 指定一个。`);
  }
  configError('当前 Wi-Fi 没有适用于此试验的私有 IPv4 地址。可让电脑和手机连接同一个可信的家用 Wi-Fi，或让电脑连接手机热点，然后重新启动试用。');
}

function selectDataDir() {
  if (mode.phone) return mkdtempSync(join(tmpdir(), 'growth-workbench-phone-'));
  if (!mode.railway) {
    return resolve(process.env.WORKBENCH_DATA_DIR ?? join(root, mode.hosted ? '.hosted-data' : '.data'));
  }

  const mount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
  if (!mount || !isAbsolute(mount) || !lstatSync(mount, { throwIfNoEntry: false })?.isDirectory()) {
    configError('Railway 需要已挂载的持久卷，请检查 RAILWAY_VOLUME_MOUNT_PATH。');
  }
  return join(mount, 'growth-workbench');
}

function prepareDataDir() {
  if (!mode.railway) {
    mkdirSync(dataDir, { recursive: true });
    return;
  }

  try {
    mkdirSync(dataDir, { mode: 0o700, recursive: true });
    if (!lstatSync(dataDir).isDirectory()) throw new Error('数据目录必须为真实目录。');
    if (process.getuid?.() === 0) {
      // On Railway the platform mounts the volume as root; only prepare our own subdirectory.
      const directory = openSync(dataDir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try {
        fchownSync(directory, 1000, 1000);
      } finally {
        closeSync(directory);
      }
      process.setgroups([]);
      process.setgid(1000);
      process.setuid(1000);
    }
    accessSync(dataDir, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch (error) {
    configError('无法使用 Railway 持久卷，请检查数据子目录和上级目录权限。' + (error.code ? `（${error.code}）` : ''));
  }
}

prepareDataDir();
const database = new DatabaseSync(join(dataDir, 'workbench.sqlite'));
const taskDetailsDefaults = {
  notes: '', list: '', priority: 'normal', checklist: [], actualMinutes: null, archived: false, repeat: 'none', goalId: null,
};
const millisecondsPerDay = 86_400_000;
const maxTaskBody = 131_072;
database.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
`);

function transaction(work, { readOnly = false } = {}) {
  database.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    throw error;
  }
}

transaction(() => {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT COLLATE NOCASE NOT NULL UNIQUE,
      salt BLOB NOT NULL,
      password_hash BLOB NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      planned_date TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS task_lists (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
      renamed_to TEXT,
      PRIMARY KEY (user_id, name)
    );

    CREATE TABLE IF NOT EXISTS plan_batches (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      undo_entries TEXT NOT NULL,
      undone INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS focus_records (
      user_id INTEGER NOT NULL,
      id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      date TEXT,
      minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 180),
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, task_id) REFERENCES tasks (user_id, id) ON DELETE CASCADE
    );
  `);
  // Existing timers didn't record a day. A completion timestamp isn't a session date.
  if (!database.prepare('PRAGMA table_info(focus_records)').all().some(({ name }) => name === 'date')) {
    database.exec('ALTER TABLE focus_records ADD COLUMN date TEXT');
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS task_focus_day ON focus_records(user_id, date);
    CREATE INDEX IF NOT EXISTS task_focus_task ON focus_records(user_id, task_id);
  `);
  const columns = new Set(database.prepare('PRAGMA table_info(tasks)').all().map(({ name }) => name));
  const migrations = {
    due_date: 'TEXT',
    due_time: 'TEXT CHECK (due_time IS NULL OR due_date IS NOT NULL)',
    estimate_minutes: 'INTEGER CHECK (estimate_minutes BETWEEN 1 AND 720)',
    notes: "TEXT NOT NULL DEFAULT ''",
    list_name: "TEXT NOT NULL DEFAULT ''",
    priority: "TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('high', 'medium', 'normal'))",
    checklist: "TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(checklist) AND json_type(checklist) = 'array')",
    actual_minutes: 'INTEGER CHECK (actual_minutes BETWEEN 1 AND 1440)',
    archived: 'INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))',
    repeat_rule: "TEXT NOT NULL DEFAULT 'none' CHECK (repeat_rule IN ('none', 'daily', 'weekdays', 'weekly', 'monthly'))",
    repeat_source_id: 'TEXT',
    repeat_anchor_date: 'TEXT',
    repeat_anchor_day: 'INTEGER CHECK (repeat_anchor_day BETWEEN 1 AND 31)',
    repeat_relabel_at: 'TEXT',
    goal_id: 'TEXT',
  };
  for (const [name, definition] of Object.entries(migrations)) {
    if (!columns.has(name)) database.exec(`ALTER TABLE tasks ADD COLUMN ${name} ${definition}`);
  }
  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS task_repeat_successor ON tasks (user_id, repeat_source_id)
    WHERE repeat_source_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS task_list_name ON tasks (user_id, list_name);

    INSERT INTO task_lists (user_id, name)
    SELECT DISTINCT user_id, list_name FROM tasks WHERE list_name <> ''
    ON CONFLICT (user_id, name) DO NOTHING;
  `);
});

const queries = {
  addUser: database.prepare(`
    INSERT INTO users (username, salt, password_hash) VALUES (?, ?, ?)
    ON CONFLICT (username) DO NOTHING
  `),
  getUser: database.prepare('SELECT id, username, salt, password_hash FROM users WHERE username = ?'),
  addSession: database.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
  getSessionUser: database.prepare(`
    SELECT users.id, users.username FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires_at > ?
  `),
  removeSession: database.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  pruneSessions: database.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  addTask: database.prepare(`
    INSERT INTO tasks (user_id, id, title, planned_date, due_date, due_time, estimate_minutes, created_at, updated_at,
      notes, list_name, priority, checklist, actual_minutes, archived, repeat_rule, goal_id,
      repeat_source_id, repeat_anchor_date, repeat_anchor_day)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, id) DO NOTHING
  `),
  getTask: database.prepare('SELECT * FROM tasks WHERE user_id = ? AND id = ?'),
  getSuccessor: database.prepare('SELECT * FROM tasks WHERE user_id = ? AND repeat_source_id = ?'),
  listTasks: database.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC, id'),
  getList: database.prepare('SELECT removed, renamed_to FROM task_lists WHERE user_id = ? AND name = ?'),
  listNames: database.prepare('SELECT name FROM task_lists WHERE user_id = ? AND removed = 0 ORDER BY name'),
  activateList: database.prepare(`
    INSERT INTO task_lists (user_id, name) VALUES (?, ?)
    ON CONFLICT (user_id, name) DO UPDATE SET removed = 0, renamed_to = NULL WHERE removed = 1
  `),
  retireList: database.prepare('UPDATE task_lists SET removed = 1, renamed_to = ? WHERE user_id = ? AND name = ?'),
  getListTasks: database.prepare('SELECT * FROM tasks WHERE user_id = ? AND list_name = ?'),
  setTaskList: database.prepare(`
    UPDATE tasks SET list_name = ?, updated_at = ?, repeat_relabel_at = CASE
      WHEN repeat_source_id IS NOT NULL AND (updated_at = created_at OR updated_at = repeat_relabel_at) THEN ?
    END WHERE user_id = ? AND id = ?
  `),
  patchTask: database.prepare(`
    UPDATE tasks SET title = ?, planned_date = ?, completed_at = ?, due_date = ?, due_time = ?,
      estimate_minutes = ?, updated_at = ?, notes = ?, list_name = ?, priority = ?, checklist = ?,
      actual_minutes = ?, archived = ?, repeat_rule = ?, goal_id = ?
    WHERE user_id = ? AND id = ?
  `),
  moveTask: database.prepare(`
    UPDATE tasks SET planned_date = ?, estimate_minutes = ?, updated_at = ? WHERE user_id = ? AND id = ?
  `),
  setActualMinutes: database.prepare('UPDATE tasks SET actual_minutes = ?, updated_at = ? WHERE user_id = ? AND id = ?'),
  removeTask: database.prepare('DELETE FROM tasks WHERE user_id = ? AND id = ?'),
  getFocusRecord: database.prepare('SELECT task_id, minutes, date FROM focus_records WHERE user_id = ? AND id = ?'),
  addFocusRecord: database.prepare('INSERT INTO focus_records (user_id, id, task_id, minutes, date) VALUES (?, ?, ?, ?, ?)'),
  focusDays: database.prepare(`
    SELECT date, SUM(minutes) AS minutes, COUNT(*) AS count FROM focus_records
    WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date ORDER BY date
  `),
  // Compare against ALL timed minutes per task, including sessions outside the visible period.
  undatedFocus: database.prepare(`
    SELECT COALESCE(SUM(legacy), 0) AS legacyMinutes,
           COALESCE(SUM(MAX(0, COALESCE(actual_minutes, 0) - timed)), 0) AS extraMinutes
    FROM (
      SELECT t.actual_minutes, COALESCE(SUM(f.minutes), 0) AS timed,
             SUM(CASE WHEN f.date IS NULL THEN COALESCE(f.minutes, 0) ELSE 0 END) AS legacy
      FROM tasks t LEFT JOIN focus_records f ON f.user_id = t.user_id AND f.task_id = t.id
      WHERE t.user_id = ? GROUP BY t.id
    )
  `),
  getBatch: database.prepare('SELECT * FROM plan_batches WHERE user_id = ? AND id = ?'),
  addBatch: database.prepare('INSERT INTO plan_batches (user_id, id, request_hash, undo_entries) VALUES (?, ?, ?, ?)'),
  markBatchUndone: database.prepare('UPDATE plan_batches SET undone = 1 WHERE user_id = ? AND id = ?'),
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const habitStore = createHabitStore(database, { RequestError, writeTransaction: transaction, taskDate, taskId, nextUpdatedAt });
const journalStore = createJournalStore(database, { RequestError, writeTransaction: transaction, taskDate, nextUpdatedAt });
const goalStore = createGoalStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt });
const budgetStore = createBudgetStore(database, { RequestError, transaction, taskDate, nextUpdatedAt });
const templateStore = createTemplateStore(database, { RequestError, transaction, taskId, nextUpdatedAt });
const studyStore = createStudyStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt });
const blockStore = createBlockStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt });
database.exec('CREATE INDEX IF NOT EXISTS block_task_lookup ON time_blocks(user_id, task_id, date)');
const taskSlot = database.prepare('SELECT start_time AS startTime, end_time AS endTime FROM time_blocks WHERE user_id=? AND task_id=? AND date=? AND archived=0 ORDER BY start_time LIMIT 1');
const resourceStore = createResourceStore(database, { RequestError, transaction, taskId, nextUpdatedAt });
const freeFocusStore = createFreeFocusStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt });

function reply(response, status, data) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.writeHead(status).end(JSON.stringify(data));
}

async function bodyObject(request, limit = 8192) {
  const type = request.headers['content-type']?.split(';', 1)[0].trim();
  if (type !== 'application/json') {
    throw new RequestError(415, '请以 JSON 格式发送数据。');
  }

  let length = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) {
      request.resume();
      throw new RequestError(413, '提交的内容太长。');
    }
    chunks.push(chunk);
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, '提交的数据格式有误。');
  }
  if (body === null || Array.isArray(body) || typeof body !== 'object') {
    throw new RequestError(400, '提交的数据格式有误。');
  }
  return body;
}

function credentials({ username, password }) {
  if (typeof username !== 'string' || !/^[a-z\d][a-z\d._-]{2,31}$/i.test(username.trim())) {
    throw new RequestError(400, '账号需要 3–32 位英文字母、数字或 . _ -，并以字母或数字开头。');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new RequestError(400, '密码需要 8–128 个字符。');
  }
  return { username: username.trim(), password };
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionHash(request) {
  const cookie = request.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`));
  const token = cookie?.slice(sessionCookie.length + 1);
  return token && /^[a-f\d]{64}$/.test(token) ? tokenHash(token) : null;
}

function currentUser(request) {
  const hash = sessionHash(request);
  return hash ? queries.getSessionUser.get(hash, Date.now()) ?? null : null;
}

function setSessionCookie(response, token, maxAge) {
  const secure = mode.hosted && !mode.trial ? '; Secure' : '';
  response.setHeader('Set-Cookie', `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function startSession(request, response, user) {
  const previous = sessionHash(request);
  if (previous) queries.removeSession.run(previous);

  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  queries.pruneSessions.run(now);
  queries.addSession.run(tokenHash(token), user.id, now + sessionLifetime * 1000);
  setSessionCookie(response, token, sessionLifetime);
}

function inviteDigest(code) {
  return createHash('sha256').update(code).digest();
}

function limitHostedAuth(request, response, username) {
  const now = performance.now();
  if (now - authWindowStart >= authWindowMs) {
    authWindowStart = now;
    authHits = 0;
    authHitsByClient.clear();
  }
  // A managed proxy may share a socket address across visitors. No request header identifies the client here.
  const bucket = `${request.socket.remoteAddress ?? ''}/${username.toLowerCase()}`;
  const hits = authHitsByClient.get(bucket) ?? 0;
  if (hits >= 12 || authHits >= 60) {
    response.setHeader('Retry-After', Math.ceil((authWindowStart + authWindowMs - now) / 1000));
    throw new RequestError(429, '尝试次数较多，请稍等再试。');
  }
  authHits += 1;
  authHitsByClient.set(bucket, hits + 1);
}

async function signIn(request, response, register) {
  if (register && !registrationOpen) {
    throw new RequestError(403, '当前未开放注册。');
  }
  const body = await bodyObject(request);
  const { username, password } = credentials(body);
  if (mode.hosted) limitHostedAuth(request, response, username);
  if (register && mode.inviteHash && (typeof body.inviteCode !== 'string'
    || body.inviteCode.length > 128 || !timingSafeEqual(inviteDigest(body.inviteCode), mode.inviteHash))) {
    throw new RequestError(403, '请输入有效的试用邀请码。');
  }
  let user;

  if (register) {
    const salt = randomBytes(16);
    const passwordHash = await hashPassword(password, salt, passwordLength);
    const result = queries.addUser.run(username, salt, passwordHash);
    if (result.changes === 0) throw new RequestError(409, '这个账号已存在，可以直接登录。');
    user = { id: result.lastInsertRowid, username };
  } else {
    user = queries.getUser.get(username);
    const passwordHash = await hashPassword(password, user?.salt ?? missingUserSalt, passwordLength);
    if (!timingSafeEqual(passwordHash, user?.password_hash ?? missingUserHash) || !user) {
      throw new RequestError(401, '账号或密码不正确。');
    }
  }

  startSession(request, response, user);
  reply(response, register ? 201 : 200, { user: { username: user.username } });
}

function taskId(value, label = '任务') {
  if (typeof value !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)) {
    throw new RequestError(400, `${label}编号无效。`);
  }
  return value.toLowerCase();
}

function taskTitle(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 240) {
    throw new RequestError(400, '任务名称需要 1–240 个字符。');
  }
  return value.trim();
}

function taskDate(value, label = '计划日期') {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    throw new RequestError(400, `请选择有效的${label}。`);
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RequestError(400, `请选择有效的${label}。`);
  }
  return value;
}

function deadlineTime(value) {
  if (value !== null && (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))) {
    throw new RequestError(400, '请选择有效的截止时间。');
  }
  return value;
}

function estimateMinutes(value) {
  if (value !== null && (!Number.isInteger(value) || value < 1 || value > 720)) {
    throw new RequestError(400, '预计用时需要是 1–720 分钟的整数。');
  }
  return value;
}

function schedulingFields(data) {
  const fields = {};
  if (Object.hasOwn(data, 'title')) fields.title = taskTitle(data.title);
  if (Object.hasOwn(data, 'plannedDate')) fields.plannedDate = taskDate(data.plannedDate);
  if (Object.hasOwn(data, 'dueDate')) fields.dueDate = taskDate(data.dueDate, '截止日期');
  if (Object.hasOwn(data, 'dueTime')) fields.dueTime = deadlineTime(data.dueTime);
  if (Object.hasOwn(data, 'estimateMinutes')) fields.estimateMinutes = estimateMinutes(data.estimateMinutes);
  return fields;
}

function taskText(value, label, limit) {
  if (typeof value !== 'string' || value.length > limit) {
    throw new RequestError(400, `${label}最多可填写 ${limit} 个字符。`);
  }
  return value;
}

function taskList(value) {
  return taskText(value, '清单名称', 80).trim();
}

function taskGoal(value) {
  return value === null ? null : taskId(value, '目标');
}

function namedList(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 80) throw new RequestError(400, '清单名称需要 1–80 个字符。');
  return name;
}

function taskOption(value, choices, label) {
  if (!choices.includes(value)) throw new RequestError(400, `${label}无效。`);
  return value;
}

function taskChecklist(value) {
  if (!Array.isArray(value) || value.length > 30) {
    throw new RequestError(400, '检查清单最多可填写 30 项。');
  }
  const items = value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.completed !== 'boolean') {
      throw new RequestError(400, '检查项格式无效。');
    }
    return { id: taskId(item.id, '检查项'), title: taskTitle(item.title), completed: item.completed };
  });
  if (new Set(items.map(({ id }) => id)).size !== items.length) {
    throw new RequestError(400, '检查清单包含重复的检查项。');
  }
  return items;
}

function actualMinutes(value) {
  if (value !== null && (!Number.isInteger(value) || value < 1 || value > 1440)) {
    throw new RequestError(400, '实际用时需要是 1–1440 分钟的整数。');
  }
  return value;
}

function taskDetailsFields(data) {
  const fields = {};
  if (Object.hasOwn(data, 'notes')) fields.notes = taskText(data.notes, '备注', 2000);
  if (Object.hasOwn(data, 'list')) fields.list = taskList(data.list);
  if (Object.hasOwn(data, 'priority')) fields.priority = taskOption(data.priority, ['high', 'medium', 'normal'], '优先级');
  if (Object.hasOwn(data, 'checklist')) fields.checklist = taskChecklist(data.checklist);
  if (Object.hasOwn(data, 'actualMinutes')) fields.actualMinutes = actualMinutes(data.actualMinutes);
  if (Object.hasOwn(data, 'archived')) fields.archived = taskOption(data.archived, [true, false], '归档状态');
  if (Object.hasOwn(data, 'repeat')) fields.repeat = taskOption(data.repeat, ['none', 'daily', 'weekdays', 'weekly', 'monthly'], '重复频率');
  if (Object.hasOwn(data, 'goalId')) fields.goalId = taskGoal(data.goalId);
  return fields;
}

function deadline(fields, row = {}) {
  const dueDate = Object.hasOwn(fields, 'dueDate') ? fields.dueDate : row.due_date ?? null;
  const savedTime = dueDate ? row.due_time ?? null : null;
  const dueTime = Object.hasOwn(fields, 'dueTime') ? fields.dueTime : savedTime;
  if (!dueDate && dueTime !== null) {
    throw new RequestError(400, '请先填写截止日期，再填写截止时间。');
  }
  return { dueDate, dueTime };
}

function newScheduleFields(data) {
  const fields = schedulingFields(data);
  return {
    title: fields.title ?? taskTitle(data.title),
    plannedDate: fields.plannedDate ?? null,
    ...deadline(fields),
    estimateMinutes: fields.estimateMinutes ?? null,
  };
}

function nextUpdatedAt(previous) {
  const timestamp = Date.parse(previous);
  return new Date(Number.isFinite(timestamp) ? Math.max(Date.now(), timestamp + 1) : Date.now()).toISOString();
}

function publicTask(row) {
  const slot = row.planned_date && taskSlot.get(row.user_id, row.id, row.planned_date);
  return {
    ...(slot && { slot }),
    id: row.id,
    title: row.title,
    plannedDate: row.planned_date,
    dueDate: row.due_date,
    dueTime: row.due_time,
    estimateMinutes: row.estimate_minutes,
    notes: row.notes,
    list: row.list_name,
    goalId: row.goal_id,
    priority: row.priority,
    checklist: JSON.parse(row.checklist),
    actualMinutes: row.actual_minutes,
    archived: row.archived === 1,
    repeat: row.repeat_rule,
    completed: row.completed_at !== null,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function listNames(userId) {
  return queries.listNames.all(userId).map(({ name }) => name);
}

function registerTaskList(userId, name) {
  if (!name) return;
  const list = queries.getList.get(userId, name);
  // A stale task editor must not restore a list that was deliberately removed or renamed.
  if (list?.removed) throw new RequestError(409, '这份清单已删除或改名，请刷新后重新选择。');
  if (!list) queries.activateList.run(userId, name);
}

function moveListTasks(userId, name, newName) {
  const source = queries.getList.get(userId, name);
  if (source?.removed !== 0) {
    if (!newName || source?.renamed_to === newName) return [];
    throw new RequestError(404, '找不到要改名的清单。');
  }
  if (name === newName) return [];
  if (newName) {
    if (queries.getList.get(userId, newName)?.removed === 0) {
      throw new RequestError(409, '已存在同名清单，请使用其他名称。');
    }
    queries.activateList.run(userId, newName);
  }
  queries.retireList.run(newName || null, userId, name);
  return queries.getListTasks.all(userId, name).map((row) => {
    const updatedAt = nextUpdatedAt(row.updated_at);
    queries.setTaskList.run(newName, updatedAt, updatedAt, userId, row.id);
    return { ...publicTask(row), list: newName, updatedAt };
  });
}

async function changeLists(request, response, userId) {
  const data = await bodyObject(request);
  const name = namedList(data.name);
  const newName = request.method === 'PATCH' ? namedList(data.newName) : '';
  const result = transaction(() => {
    if (request.method === 'POST') {
      queries.activateList.run(userId, name);
      return { lists: listNames(userId) };
    }
    const changedTasks = moveListTasks(userId, name, newName);
    return { lists: listNames(userId), changedTasks };
  });
  reply(response, 200, result);
}

function detailsValues({ notes, list, priority, checklist, actualMinutes, archived, repeat, goalId }) {
  return [notes, list, priority, JSON.stringify(checklist), actualMinutes, Number(archived), repeat, goalId];
}

function insertTask(userId, id, fields, timestamp, recurrence = {}) {
  const { title, plannedDate, dueDate, dueTime, estimateMinutes } = fields;
  const { sourceId = null, anchorDate = null, anchorDay = null } = recurrence;
  const details = { ...taskDetailsDefaults, ...fields };
  const inserted = queries.addTask.run(userId, id, title, plannedDate, dueDate, dueTime, estimateMinutes, timestamp, timestamp,
    ...detailsValues(details), sourceId, anchorDate, anchorDay);
  if (inserted.changes) {
    goalStore.requireAssignable(userId, details.goalId);
    registerTaskList(userId, details.list);
  }
  return inserted;
}

async function createTask(request, response, userId, scheduled = false) {
  const data = await bodyObject(request, maxTaskBody);
  const id = Object.hasOwn(data, 'id') ? taskId(data.id) : randomUUID();
  const fields = { ...newScheduleFields(data), ...taskDetailsFields(data) };
  if (scheduled && (!data.slot || !fields.plannedDate)) throw new RequestError(400, '请选择计划日期和时间。');
  const { inserted, task } = transaction(() => {
    const inserted = insertTask(userId, id, fields, nextUpdatedAt(null)).changes > 0;
    const row = queries.getTask.get(userId, id);
    if (scheduled && inserted) blockStore.reserve(userId, row, data.slot, randomUUID(), data.allowOverlap === true);
    const task = publicTask(row);
    if (scheduled && !inserted && (task.title !== fields.title || task.plannedDate !== fields.plannedDate ||
        !task.slot || task.slot.startTime !== data.slot.startTime || task.slot.endTime !== data.slot.endTime)) {
      throw new RequestError(409, '这项任务已经有其他安排，请刷新后核对。');
    }
    return {inserted,task};
  });
  reply(response, inserted ? 201 : 200, { task });
}

function localCivilDate() {
  const date = new Date();
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function civilDateKey(date) {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0, 10) : null;
}

function monthOccurrence(anchor, months, day) {
  const date = new Date(anchor);
  date.setUTCFullYear(anchor.getUTCFullYear(), anchor.getUTCMonth() + months + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date;
}

function nextOccurrence(anchor, completion, repeat, monthDay) {
  if (repeat === 'monthly') {
    const months = Math.max(1, (completion.getUTCFullYear() - anchor.getUTCFullYear()) * 12
      + completion.getUTCMonth() - anchor.getUTCMonth());
    const occurrence = monthOccurrence(anchor, months, monthDay);
    return occurrence > completion ? occurrence : monthOccurrence(anchor, months + 1, monthDay);
  }
  const days = Math.max(1, (completion - anchor) / millisecondsPerDay + 1);
  const offset = repeat === 'weekly' ? Math.ceil(days / 7) * 7 : days;
  const occurrence = new Date(anchor.getTime() + offset * millisecondsPerDay);
  if (repeat === 'weekdays' && occurrence.getUTCDay() === 6) occurrence.setUTCDate(occurrence.getUTCDate() + 2);
  else if (repeat === 'weekdays' && occurrence.getUTCDay() === 0) occurrence.setUTCDate(occurrence.getUTCDate() + 1);
  return occurrence;
}

function createSuccessor(userId, previous, task, completionDate) {
  const { plannedDate, dueDate, repeat } = task;
  const anchorDate = plannedDate ?? dueDate ?? completionDate;
  const anchor = new Date(`${anchorDate}T00:00:00Z`);
  const completion = new Date(`${completionDate}T00:00:00Z`);
  // A rescheduled occurrence starts from its new date. Otherwise preserve the original day across short months.
  const monthDay = previous.repeat_anchor_date === anchorDate ? previous.repeat_anchor_day : anchor.getUTCDate();
  const next = nextOccurrence(anchor, completion, repeat, monthDay);
  const nextDate = civilDateKey(next);
  const shift = next - anchor;
  const nextDueDate = dueDate && civilDateKey(new Date(Date.parse(`${dueDate}T00:00:00Z`) + shift));
  if (!nextDate || dueDate && !nextDueDate) return undefined;

  const id = randomUUID();
  const fields = {
    ...task,
    plannedDate: plannedDate || !dueDate ? nextDate : null,
    dueDate: nextDueDate,
    goalId: goalStore.isActive(userId, task.goalId) ? task.goalId : null,
    actualMinutes: null,
    checklist: task.checklist.map((item) => ({ ...item, completed: false })),
  };
  const recurrence = { sourceId: task.id };
  if (repeat === 'monthly') Object.assign(recurrence, { anchorDate: nextDate, anchorDay: monthDay });
  if (!insertTask(userId, id, fields, task.updatedAt, recurrence).changes) {
    throw new RequestError(409, '下次任务编号冲突，请重试。');
  }
  return queries.getTask.get(userId, id);
}

async function patchTask(request, response, userId, id) {
  const data = await bodyObject(request, maxTaskBody);
  const fields = { ...schedulingFields(data), ...taskDetailsFields(data) };
  const changesCompletion = Object.hasOwn(data, 'completed');
  if (changesCompletion && typeof data.completed !== 'boolean') {
    throw new RequestError(400, '完成状态无效。');
  }
  if (!changesCompletion && Object.keys(fields).length === 0) {
    throw new RequestError(400, '还没有填写要修改的内容。');
  }
  const comparesActual = Object.hasOwn(data, 'expectedActualMinutes');
  const comparesPlanVersion = Object.hasOwn(data, 'expectedUpdatedAt');
  const expectedPlanVersion = data.expectedUpdatedAt;
  if (comparesPlanVersion && (Object.keys(data).length !== 2 || !Object.hasOwn(fields, 'plannedDate')
    || typeof expectedPlanVersion !== 'string' || !Number.isFinite(Date.parse(expectedPlanVersion))
    || new Date(expectedPlanVersion).toISOString() !== expectedPlanVersion)) {
    throw new RequestError(400, '快速改期版本无效，请重新读取任务。');
  }
  if (comparesActual && !Object.hasOwn(fields, 'actualMinutes')) {
    throw new RequestError(400, '请同时填写新的实际用时。');
  }
  const expectedActual = comparesActual ? actualMinutes(data.expectedActualMinutes) : null;
  const comparesChecklist = Object.hasOwn(data, 'expectedChecklist');
  if (comparesChecklist && !Object.hasOwn(fields, 'checklist')) {
    throw new RequestError(400, '请同时填写新的检查清单。');
  }
  const expectedChecklist = comparesChecklist ? JSON.stringify(taskChecklist(data.expectedChecklist)) : null;
  const comparesList = Object.hasOwn(data, 'expectedList');
  if (comparesList && !Object.hasOwn(fields, 'list')) {
    throw new RequestError(400, '请同时填写新的清单。');
  }
  const expectedList = comparesList ? taskList(data.expectedList) : null;
  const changesGoal = Object.hasOwn(fields, 'goalId');
  const comparesGoal = Object.hasOwn(data, 'expectedGoalId');
  if (comparesGoal && !changesGoal) {
    throw new RequestError(400, '请同时填写新的目标关联。');
  }
  const expectedGoal = comparesGoal ? taskGoal(data.expectedGoalId) : null;
  let completionDate;
  if (Object.hasOwn(data, 'completionDate')) {
    if (data.completed !== true || data.completionDate === null) {
      throw new RequestError(400, '请选择有效的完成日期。');
    }
    completionDate = taskDate(data.completionDate, '完成日期');
  }

  const result = transaction(() => {
    const row = queries.getTask.get(userId, id);
    if (!row) throw new RequestError(404, '找不到这项任务。');
    if (comparesPlanVersion) {
      if (row.archived === 1 || row.completed_at !== null) throw new RequestError(409, '这项任务已完成或归档，请刷新后再操作。');
      if (row.planned_date === fields.plannedDate) return { task: publicTask(row) };
      if (row.updated_at !== expectedPlanVersion) throw new RequestError(409, '这项任务已在其他设备更新，请核对后再调整日期。');
    }
    if (comparesActual && Object.keys(data).length === 2 && row.actual_minutes === fields.actualMinutes) {
      return { task: publicTask(row) };
    }
    if (comparesActual && row.actual_minutes !== expectedActual) {
      throw new RequestError(409, '这项任务的实际用时已变动，请更新后重试。');
    }
    if (comparesChecklist && row.checklist !== expectedChecklist) {
      throw new RequestError(409, '这项任务的检查清单已变动，请重新打开任务后再修改。');
    }
    if (comparesList && Object.keys(data).length === 2 && row.list_name === fields.list) {
      return { task: publicTask(row) };
    }
    if (comparesList && row.list_name !== expectedList) {
      throw new RequestError(409, '这项任务的清单已变动，请重新打开任务后再修改。');
    }
    if (comparesGoal && Object.keys(data).length === 2 && row.goal_id === fields.goalId) {
      return { task: publicTask(row) };
    }
    if (comparesGoal && row.goal_id !== expectedGoal) {
      throw new RequestError(409, '这项任务的目标已变动，请重新打开任务后再修改。');
    }
    if (changesGoal && row.goal_id !== fields.goalId) goalStore.requireAssignable(userId, fields.goalId);
    if (Object.hasOwn(fields, 'list')) registerTaskList(userId, fields.list);

    const updatedAt = nextUpdatedAt(row.updated_at);
    let completedAt = row.completed_at;
    if (changesCompletion) completedAt = data.completed ? completedAt ?? updatedAt : null;
    const task = { ...publicTask(row), ...fields, ...deadline(fields, row), completed: completedAt !== null, completedAt, updatedAt };
    queries.patchTask.run(task.title, task.plannedDate, task.completedAt, task.dueDate, task.dueTime, task.estimateMinutes,
      task.updatedAt, ...detailsValues(task), userId, id);
    if (!changesCompletion) return { task };

    const successor = queries.getSuccessor.get(userId, id);
    if (task.completed) {
      const startsRepeat = row.completed_at === null && !task.archived && task.repeat !== 'none';
      const next = successor ?? (startsRepeat ? createSuccessor(userId, row, task, completionDate ?? localCivilDate()) : undefined);
      return next ? { task, nextTask: publicTask(next) } : { task };
    }
    // Relabeling an entire list does not count as a direct edit of a generated occurrence.
    const unedited = successor && (successor.updated_at === successor.created_at || successor.updated_at === successor.repeat_relabel_at);
    if (row.completed_at !== null && unedited) {
      queries.removeTask.run(userId, successor.id);
      return { task, removedNextTaskId: successor.id };
    }
    return { task };
  });
  reply(response, 200, result);
}

async function logFocus(request, response, userId, id) {
  const data = await bodyObject(request);
  const recordId = taskId(data.id, '专注记录');
  const date = Object.hasOwn(data, 'date') ? taskDate(data.date, '专注日期') : null;
  if (data.date === null) throw new RequestError(400, '请选择有效的专注日期。');
  const { minutes } = data;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
    throw new RequestError(400, '单次专注用时需要是 1–180 分钟的整数。');
  }

  const task = transaction(() => {
    const row = queries.getTask.get(userId, id);
    if (!row) throw new RequestError(404, '找不到这项任务。');
    const saved = queries.getFocusRecord.get(userId, recordId);
    if (saved) {
      if (saved.task_id !== id || saved.minutes !== minutes || saved.date !== date) {
        throw new RequestError(409, '这条专注记录的编号已被使用。');
      }
      return publicTask(row);
    }
    if (row.archived === 1) throw new RequestError(409, '请先恢复这项任务，再记录专注用时。');
    const total = (row.actual_minutes ?? 0) + minutes;
    if (total > 1440) throw new RequestError(409, '实际用时总计不能超过 1440 分钟。');

    const updatedAt = nextUpdatedAt(row.updated_at);
    queries.addFocusRecord.run(userId, recordId, id, minutes, date);
    queries.setActualMinutes.run(total, updatedAt, userId, id);
    return { ...publicTask(row), actualMinutes: total, updatedAt };
  });
  reply(response, 200, { task });
}

function planEntry(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RequestError(400, '建议中的任务格式有误。');
  }
  const id = taskId(input.id);
  if (input.type === 'create') {
    return {
      type: 'create', id, ...newScheduleFields(input),
      ...(Object.hasOwn(input,'checklist') && {checklist:taskChecklist(input.checklist)}),
      ...(Object.hasOwn(input,'notes') && {notes:taskText(input.notes,'备注',2000)}),
      ...(Object.hasOwn(input, 'list') && { list: taskList(input.list) }),
      ...(Object.hasOwn(input, 'goalId') && { goalId: taskGoal(input.goalId) }),
    };
  }
  if (input.type !== 'reschedule') throw new RequestError(400, '建议中含有未知的任务操作。');

  const { expectedUpdatedAt } = input;
  if (typeof expectedUpdatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expectedUpdatedAt)
    || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    throw new RequestError(400, '任务版本无效，请刷新后重试。');
  }
  const entry = { type: 'reschedule', id, plannedDate: taskDate(input.plannedDate), expectedUpdatedAt };
  if (Object.hasOwn(input, 'estimateMinutes')) entry.estimateMinutes = estimateMinutes(input.estimateMinutes);
  return entry;
}

function applyPlanEntry(userId, entry) {
  const { id, type } = entry;
  if (type === 'create') {
    const updatedAt = nextUpdatedAt(null);
    if (!insertTask(userId, id, entry, updatedAt).changes) {
      throw new RequestError(409, '建议中的新任务已经存在，请刷新后再试。');
    }
    return { id, type, updatedAt };
  }

  const row = queries.getTask.get(userId, id);
  if (!row || row.archived === 1 || row.completed_at !== null || row.updated_at !== entry.expectedUpdatedAt) {
    throw new RequestError(409, '建议中的任务已变动，请刷新后重新生成建议。');
  }
  const updatedAt = nextUpdatedAt(row.updated_at);
  const estimate = Object.hasOwn(entry, 'estimateMinutes') ? entry.estimateMinutes : row.estimate_minutes;
  queries.moveTask.run(entry.plannedDate, estimate, updatedAt, userId, id);
  return { id, type, updatedAt, plannedDate: row.planned_date, estimateMinutes: row.estimate_minutes };
}

async function applyPlan(request, response, userId) {
  const data = await bodyObject(request, 32_768);
  const id = taskId(data.id, '调整批次');
  if (!Array.isArray(data.entries) || data.entries.length < 1 || data.entries.length > 16) {
    throw new RequestError(400, '每次可应用 1–16 项任务。');
  }
  const entries = data.entries.map(input => {
    const entry = planEntry(input);
    if (Object.hasOwn(input, 'slot')) {
      if (!input.slot || typeof input.slot !== 'object' || !entry.plannedDate) {
        throw new RequestError(400, '请先指定计划日期和日程时段。');
      }
      entry.slot = { startTime: input.slot.startTime, endTime: input.slot.endTime };
    }
    return entry;
  });
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new RequestError(400, '同一次调整不能包含重复任务。');
  }
  const digest = tokenHash(JSON.stringify(entries));

  transaction(() => {
    const saved = queries.getBatch.get(userId, id);
    if (saved) {
      if (saved.request_hash !== digest) {
        throw new RequestError(409, '这次调整的编号已被使用，请重新生成建议。');
      }
      return;
    }
    const undoEntries = entries.map(entry => {
      const undo = applyPlanEntry(userId, entry);
      if (entry.slot) {
        const task = queries.getTask.get(userId, entry.id);
        undo.block = blockStore.reserve(userId, task, entry.slot, randomUUID());
      }
      return undo;
    });
    queries.addBatch.run(userId, id, digest, JSON.stringify(undoEntries));
  });
  reply(response, 200, { id });
}

async function undoPlan(request, response, userId) {
  const id = taskId((await bodyObject(request)).id, '调整批次');
  transaction(() => {
    const saved = queries.getBatch.get(userId, id);
    if (!saved) throw new RequestError(404, '找不到这次调整。');
    if (saved.undone) return;

    for (const entry of JSON.parse(saved.undo_entries)) {
      if (entry.block) blockStore.release(userId, entry);
      const row = queries.getTask.get(userId, entry.id);
      if (!row || row.updated_at !== entry.updatedAt) {
        throw new RequestError(409, '建议中的任务已变动，无法撤销整次调整。');
      }
      if (entry.type === 'create') queries.removeTask.run(userId, entry.id);
      else queries.moveTask.run(entry.plannedDate, entry.estimateMinutes, nextUpdatedAt(row.updated_at), userId, entry.id);
    }
    queries.markBatchUndone.run(userId, id);
  });
  reply(response, 200, { id });
}

async function interpretPlan(request, response, userId) {
  const data = await bodyObject(request, 24_576);
  try {
    reply(response, 200, await interpreter.interpret(data, userId));
  } catch (error) {
    if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 && error.message) {
      throw new RequestError(error.status, error.message);
    }
    throw error;
  }
}

async function run(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'; img-src 'self' data:");

  const actualPort = request.socket.localPort;
  const host = request.headers.host?.toLowerCase();
  const portSuffix = actualPort === 80 ? '' : `:${actualPort}`;
  const method = request.method;
  const readOnly = method === 'GET' || method === 'HEAD';
  const railwayHealth = mode.railway && host === 'healthcheck.railway.app'
    && readOnly && request.url === '/healthz';
  const addressMatches = mode.hosted
    ? host === mode.origin.host || (!mode.origin.port && host === `${mode.origin.hostname}:443`)
    : host === `${mode.address}${portSuffix}` || (!mode.phone && host === `localhost${portSuffix}`);
  if ((!addressMatches && !railwayHealth) || mode.phone && !samePrivateSubnet(request.socket.remoteAddress ?? '', mode)) {
    const notice = mode.hosted ? '请从工作台的公网地址打开此页面。' : '请从启动窗口显示的试用地址打开工作台。';
    throw new RequestError(403, notice);
  }
  const origin = request.headers.origin;
  const expectedOrigin = mode.hosted ? mode.origin.origin : `http://${host}`;
  if (!readOnly && (mode.hosted || origin) && origin !== expectedOrigin) {
    throw new RequestError(403, '请在工作台页面内进行操作。');
  }
  const { pathname, searchParams } = new URL(request.url, expectedOrigin);
  if (mode.hosted && pathname.startsWith('/api/')) response.setHeader('Cache-Control', 'private, no-store');
  if (pathname === '/healthz' && readOnly) {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Content-Length', 3);
    response.writeHead(200).end(method === 'HEAD' ? undefined : 'ok\n');
    return;
  }

  if (!pathname.startsWith('/api/')) {
    const file = publicFiles.get(pathname);
    if (file && (method === 'GET' || method === 'HEAD')) {
      const [filename, contentType] = file;
      const content = await readFile(join(root, 'public', filename)).catch((error) => {
        if (error.code === 'ENOENT') throw new RequestError(404, '找不到此页面。');
        throw error;
      });
      response.setHeader('Content-Type', contentType);
      response.setHeader('Content-Length', content.length);
      response.writeHead(200).end(method === 'HEAD' ? undefined : content);
      return;
    }
    throw new RequestError(404, '找不到此页面。');
  }

  if (pathname === '/api/coach-transfer' && method === 'POST' && supportsTransfer(mode) && !directCoach(mode)) {
    const data=await bodyObject(request,4096);
    try { return reply(response,200,exchange(null,data)); }
    catch { throw new RequestError(400,'一次码不可用，请重新发起。'); }
  }
  if (pathname === '/api/me' && method === 'GET') {
    const user = currentUser(request);
    const registration = mode.hosted
      ? { registrationOpen, inviteRequired: Boolean(mode.inviteHash) }
      : {};
    reply(response, 200, { user: user ? { username: user.username } : null, ...registration });
    return;
  }
  if ((pathname === '/api/register' || pathname === '/api/login') && method === 'POST') {
    await signIn(request, response, pathname === '/api/register');
    return;
  }
  if (pathname === '/api/logout' && method === 'POST') {
    const expectedAccount = request.headers['x-workbench-account'];
    const active = expectedAccount === undefined ? null : currentUser(request);
    if (expectedAccount !== undefined && active && expectedAccount !== active.username) {
      throw new RequestError(401, '当前浏览器已切换账号，请刷新页面。');
    }
    const hash = sessionHash(request);
    if (hash) queries.removeSession.run(hash);
    setSessionCookie(response, '', 0);
    reply(response, 200, { ok: true });
    return;
  }

  const user = currentUser(request);
  if (!user) throw new RequestError(401, '请先登录工作台。');
  const expectedAccount = request.headers['x-workbench-account'];
  if (expectedAccount !== undefined && expectedAccount !== user.username) {
    throw new RequestError(401, '当前浏览器已切换账号，请重新登录后操作。');
  }
  if ((pathname === '/api/focus/free' || pathname === '/api/focus/trends') && method === 'GET') {
    const start = searchParams.get('start');
    const end = searchParams.get('end');
    const result = freeFocusStore.list(user.id, start, end);
    if (pathname === '/api/focus/trends') {
      result.taskDays = queries.focusDays.all(user.id, start, end);
      result.undated = queries.undatedFocus.get(user.id);
    }
    reply(response, 200, result);
    return;
  }
  if (pathname === '/api/focus/free' && method === 'POST') {
    const { created, record } = freeFocusStore.record(user.id, await bodyObject(request));
    reply(response, created ? 201 : 200, { record });
    return;
  }
  if (pathname === '/api/blocks' && method === 'GET') {
    reply(response, 200, blockStore.list(user.id, searchParams.get('date')));
    return;
  }
  if (pathname === '/api/blocks' && method === 'POST') {
    const { created, block } = blockStore.create(user.id, await bodyObject(request));
    reply(response, created ? 201 : 200, { block });
    return;
  }
  const blockRoute = /^\/api\/blocks\/([^/]+)$/.exec(pathname);
  if (blockRoute && method === 'PATCH') {
    reply(response, 200, blockStore.update(user.id, blockRoute[1], await bodyObject(request)));
    return;
  }
  if (pathname === '/api/resources' && method === 'GET') {
    reply(response, 200, resourceStore.list(user.id));
    return;
  }
  if (pathname === '/api/resources' && method === 'POST') {
    const { created, resource } = resourceStore.create(user.id, await bodyObject(request, 32768));
    reply(response, created ? 201 : 200, { resource });
    return;
  }
  const resourceRoute = /^\/api\/resources\/([^/]+)$/.exec(pathname);
  if (resourceRoute && method === 'PATCH') {
    reply(response, 200, resourceStore.update(user.id, resourceRoute[1], await bodyObject(request, 32768)));
    return;
  }
  const budgetRoute = /^\/api\/budgets\/([^/]+)$/.exec(pathname);
  if (budgetRoute && method === 'GET') {
    reply(response, 200, budgetStore.get(user.id, budgetRoute[1]));
    return;
  }
  if (budgetRoute && method === 'PUT') {
    reply(response, 200, budgetStore.save(user.id, budgetRoute[1], await bodyObject(request)));
    return;
  }
  if (pathname === '/api/templates' && method === 'GET') {
    reply(response, 200, templateStore.list(user.id));
    return;
  }
  if (pathname === '/api/templates' && method === 'POST') {
    const { created, template } = templateStore.create(user.id, await bodyObject(request, maxTaskBody));
    reply(response, created ? 201 : 200, { template });
    return;
  }
  const templateRoute = /^\/api\/templates\/([^/]+)$/.exec(pathname);
  if (templateRoute && method === 'PATCH') {
    reply(response, 200, templateStore.update(user.id, templateRoute[1], await bodyObject(request)));
    return;
  }
  if (pathname === '/api/study' && method === 'GET') {
    reply(response, 200, studyStore.list(user.id));
    return;
  }
  if (pathname === '/api/study' && method === 'POST') {
    reply(response, 201, studyStore.create(user.id, await bodyObject(request, 32768)));
    return;
  }
  const studyRoute = /^\/api\/study\/([^/]+)(\/rate)?$/.exec(pathname);
  if (studyRoute && method === 'PATCH' && !studyRoute[2]) {
    reply(response, 200, studyStore.update(user.id, studyRoute[1], await bodyObject(request, 32768)));
    return;
  }
  if (studyRoute && method === 'POST' && studyRoute[2]) {
    reply(response, 200, studyStore.rate(user.id, studyRoute[1], await bodyObject(request)));
    return;
  }
  if (pathname === '/api/export' && method === 'GET') {
    sendWorkspaceExport({
      request, response, database, transaction, userId: user.id, format: searchParams.get('format') ?? 'json',
      week: searchParams.get('week'), zone: searchParams.get('zone'),
      listTasks: () => queries.listTasks.all(user.id).map(publicTask),
      listGoals: () => goalStore.list(user.id).goals,
      RequestError,
    });
    return;
  }
  if (pathname === '/api/goals' && method === 'GET') {
    reply(response, 200, goalStore.list(user.id));
    return;
  }
  if (pathname === '/api/goals' && method === 'POST') {
    const data=await bodyObject(request);
    const { created, goal } = goalStore.create(user.id, data,(goalId,targetDate,stamp)=>{
      const stages=data.stages??[];
      if(!Array.isArray(stages)||stages.length>5)throw new RequestError(400,'最多安排五个阶段。');
      for(const stage of stages){
        const plannedDate=taskDate(stage?.plannedDate);
        if(!plannedDate||!targetDate||plannedDate>targetDate)throw new RequestError(400,'阶段日期不能晚于目标日期。');
        const fields={title:taskTitle(stage.title),plannedDate,goalId,dueDate:null,dueTime:null,estimateMinutes:null};
        if(!insertTask(user.id,randomUUID(),fields,stamp).changes)throw new RequestError(409,'阶段未保存，请重试。');
      }
    });
    reply(response, created ? 201 : 200, { goal });
    return;
  }
  const goalRoute = /^\/api\/goals\/([^/]+)$/.exec(pathname);
  if (goalRoute && method === 'PATCH') {
    const data=await bodyObject(request,32768);
    reply(response, 200, goalStore.update(user.id, goalRoute[1], data,(goal,end)=>{
      if(!end||!Array.isArray(data.moves)||!data.moves.length||data.moves.length>40)throw new RequestError(400,'请核对目标日期与调整数量。');
      if(goal.archived||goal.updatedAt!==data.expectedUpdatedAt)throw new RequestError(409,'目标已更新，请重新打开。');
      const fixed=database.prepare('SELECT 1 FROM time_blocks WHERE user_id=? AND task_id=? AND archived=0 LIMIT 1');
      for(const move of data.moves){
        const entry=planEntry({id:move?.id,plannedDate:move?.plannedDate,expectedUpdatedAt:move?.expectedUpdatedAt,type:'reschedule'});
        const row=queries.getTask.get(user.id,entry.id);
        if(!row||row.goal_id!==goal.id||row.repeat_rule!=='none'||fixed.get(user.id,entry.id))
          throw new RequestError(409,'任务已变化或绑定日程，请先核对日历。');
        if(!entry.plannedDate||entry.plannedDate>end||row.due_date&&entry.plannedDate>row.due_date)
          throw new RequestError(400,'计划日期不能晚于任务或目标截止日。');
        applyPlanEntry(user.id,entry);
      }
    }));
    return;
  }
  if (pathname === '/api/habits' && method === 'GET') {
    reply(response, 200, habitStore.list(user.id, searchParams.get('date')));
    return;
  }
  if (pathname === '/api/habits' && method === 'POST') {
    reply(response, 201, habitStore.create(user.id, await bodyObject(request)));
    return;
  }
  const habitRoute = /^\/api\/habits\/([^/]+)(\/check)?$/.exec(pathname);
  if (habitRoute && method === 'PATCH' && !habitRoute[2]) {
    reply(response, 200, habitStore.update(user.id, habitRoute[1], await bodyObject(request)));
    return;
  }
  if (habitRoute && method === 'PUT' && habitRoute[2]) {
    reply(response, 200, habitStore.check(user.id, habitRoute[1], await bodyObject(request)));
    return;
  }
  const journalRoute = /^\/api\/journal\/([^/]+)$/.exec(pathname);
  if (journalRoute && method === 'GET') {
    reply(response, 200, journalStore.get(user.id, journalRoute[1]));
    return;
  }
  if (journalRoute && method === 'PUT') {
    reply(response, 200, journalStore.save(user.id, journalRoute[1], await bodyObject(request, 32768)));
    return;
  }
  if (pathname === '/api/coach' && (method === 'GET' || method === 'POST')) {
    const direct=directCoach(mode);
    const enabled = direct || coachEnabled(mode,port);
    const cloud=!direct && Boolean(supportsTransfer(mode));
    if (method === 'GET') return reply(response,200,{enabled,cloud,direct});
    if (!expectedAccount || origin !== expectedOrigin) throw new RequestError(403,'请重新登录。');
    const data = await bodyObject(request,16384);
    if(cloud){
      try {return reply(response,200,exchange(user.id,data));}
      catch {throw new RequestError(400,'请求不存在、已过期或内容为空，请重新发起。');}
    }
    if(!enabled) throw new RequestError(403,'此入口只提供本地建议。');
    if(direct && data.op) throw new RequestError(400,'已启用云端直连，请刷新页面直接使用。');
    if(data.op==='receive'||data.op==='return'){
      try {return reply(response,200,await transfer(data));}
      catch {throw new RequestError(400,'云端连接失败或一次码无效，请从云端重新发起。');}
    }
    try { return reply(response,200,await (direct?cloudCoach:askCoach)(user.id,data)); }
    catch { throw new RequestError(503,'DeepSeek 暂不可用或已达到调用上限，请使用本地建议。'); }
  }
  if (pathname === '/api/plans/options' && method === 'GET') {
    reply(response, 200, { ai: interpreter.enabled });
    return;
  }
  if (pathname === '/api/plans/interpret' && method === 'POST') {
    await interpretPlan(request, response, user.id);
    return;
  }
  if (pathname === '/api/plans/apply' && method === 'POST') {
    await applyPlan(request, response, user.id);
    return;
  }
  if (pathname === '/api/plans/undo' && method === 'POST') {
    await undoPlan(request, response, user.id);
    return;
  }
  if (pathname === '/api/lists' && method === 'GET') {
    reply(response, 200, { lists: listNames(user.id) });
    return;
  }
  if (pathname === '/api/lists' && ['POST', 'PATCH', 'DELETE'].includes(method)) {
    await changeLists(request, response, user.id);
    return;
  }
  if (pathname === '/api/tasks' && method === 'GET') {
    const snapshot = transaction(() => ({
      transferVersion: 3,
      tasks: queries.listTasks.all(user.id).map(publicTask),
      lists: listNames(user.id),
      ...goalStore.list(user.id),
    }), { readOnly: true });
    reply(response, 200, snapshot);
    return;
  }
  if ((pathname === '/api/tasks' || pathname === '/api/tasks/scheduled') && method === 'POST') {
    await createTask(request, response, user.id, pathname.endsWith('/scheduled'));
    return;
  }
  const taskRoute = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
  if (taskRoute && method === 'PATCH') {
    await patchTask(request, response, user.id, taskId(taskRoute[1]));
    return;
  }
  const focusRoute = /^\/api\/tasks\/([^/]+)\/focus$/.exec(pathname);
  if (focusRoute && method === 'POST') {
    await logFocus(request, response, user.id, taskId(focusRoute[1]));
    return;
  }
  throw new RequestError(404, '找不到此操作。');
}

const server = createServer((request, response) => {
  run(request, response).catch((error) => {
    if (!(error instanceof RequestError)) console.error(error);
    if (!response.headersSent && !response.destroyed) {
      reply(response, error.status ?? 500, { error: error.status ? error.message : '工作台暂时无法保存，请重试。' });
    }
  });
});

server.listen(port, mode.address, () => {
  const url = `http://${mode.address}:${server.address().port}`;
  console.log(`${mode.phone ? '手机试用' : '成长工作台'} ${url}`);
  if (mode.hosted) console.log(`公网入口 ${mode.origin.origin}`);
  if (mode.phone) console.log('请在同一可信网络中用手机浏览器打开此地址。请使用新建的试验账号和示例任务，重开后使用新的试验数据。');
});
