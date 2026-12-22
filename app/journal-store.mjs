import { randomUUID } from 'node:crypto';

export function createJournalStore(database, { RequestError, writeTransaction, taskDate, nextUpdatedAt }) {
  writeTransaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS daily_journal (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      text TEXT NOT NULL,
      next_step TEXT NOT NULL,
      next_step_task_id TEXT,
      updated_at TEXT NOT NULL,
      previous_updated_at TEXT,
      PRIMARY KEY (user_id, date)
    );
  `));

  const select = database.prepare('SELECT * FROM daily_journal WHERE user_id = ? AND date = ?');
  const upsert = database.prepare(`
    INSERT INTO daily_journal (user_id, date, text, next_step, next_step_task_id, updated_at, previous_updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, date) DO UPDATE SET text = excluded.text, next_step = excluded.next_step,
      next_step_task_id = excluded.next_step_task_id, updated_at = excluded.updated_at,
      previous_updated_at = excluded.previous_updated_at
  `);

  function journalDate(value) {
    const date = taskDate(value, '复盘日期');
    if (date === null) throw new RequestError(400, '请选择有效的复盘日期。');
    return date;
  }

  function journalText(value, label, limit) {
    if (typeof value !== 'string' || value.length > limit) {
      throw new RequestError(400, `${label}最多可填写 ${limit} 个字符。`);
    }
    return value;
  }

  function publicEntry(row) {
    return row ? {
      text: row.text, nextStep: row.next_step, nextStepTaskId: row.next_step_task_id, updatedAt: row.updated_at,
    } : null;
  }

  function get(userId, value) {
    const date = journalDate(value);
    return { date, entry: publicEntry(select.get(userId, date)) };
  }

  function save(userId, value, body) {
    const date = journalDate(value);
    const text = journalText(body.text, '复盘笔记', 2000);
    const nextStep = journalText(body.nextStep, '下一步', 240);
    const expected = body.expectedUpdatedAt;
    if (expected !== null && (typeof expected !== 'string'
      || !Number.isFinite(Date.parse(expected)) || new Date(expected).toISOString() !== expected)) {
      throw new RequestError(400, '复盘笔记的版本无效，请刷新后重试。');
    }

    return writeTransaction(() => {
      const row = select.get(userId, date);
      const current = row?.updated_at ?? null;
      const sameContent = row && row.text === text && row.next_step === nextStep;
      // The previous version accepts only an exact retry of the most recent write.
      if (sameContent && (expected === current || expected === row.previous_updated_at)) {
        return { date, entry: publicEntry(row) };
      }
      if (expected !== current) {
        throw new RequestError(409, '这一天的笔记已有更新，请对照已保存的版本。');
      }
      const updatedAt = nextUpdatedAt(current);
      const nextStepTaskId = nextStep.trim()
        ? (row?.next_step.trim() === nextStep.trim() ? row.next_step_task_id : randomUUID())
        : null;
      // Keep a versioned row even when both fields are cleared.
      upsert.run(userId, date, text, nextStep, nextStepTaskId, updatedAt, current);
      return { date, entry: { text, nextStep, nextStepTaskId, updatedAt } };
    });
  }

  return { get, save };
}
