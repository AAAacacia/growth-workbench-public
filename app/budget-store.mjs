export function createBudgetStore(database, { RequestError, transaction, taskDate, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS daily_budgets (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      minutes INTEGER CHECK (minutes IS NULL OR (typeof(minutes) = 'integer' AND minutes BETWEEN 0 AND 1440)),
      updated_at TEXT NOT NULL,
      previous_updated_at TEXT,
      PRIMARY KEY (user_id, date)
    );
  `));

  const select = database.prepare('SELECT * FROM daily_budgets WHERE user_id = ? AND date = ?');
  const upsert = database.prepare(`
    INSERT INTO daily_budgets (user_id, date, minutes, updated_at, previous_updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id, date) DO UPDATE SET minutes = excluded.minutes, updated_at = excluded.updated_at,
      previous_updated_at = excluded.previous_updated_at
  `);

  function budgetDate(value) {
    const date = taskDate(value, '可用时间日期');
    if (date === null) throw new RequestError(400, '请选择有效的可用时间日期。');
    return date;
  }

  function publicBudget(date, row) {
    return { date, minutes: row?.minutes ?? null, updatedAt: row?.updated_at ?? null };
  }

  return {
    get(userId, value) {
      const date = budgetDate(value);
      return publicBudget(date, select.get(userId, date));
    },

    save(userId, value, body) {
      const date = budgetDate(value);
      const { minutes, expectedUpdatedAt } = body;
      if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) {
        throw new RequestError(400, '今日可用时间需要填写 0–1440 的整数分钟，或清除设置。');
      }
      if (expectedUpdatedAt !== null && (typeof expectedUpdatedAt !== 'string'
        || !Number.isFinite(Date.parse(expectedUpdatedAt)) || new Date(expectedUpdatedAt).toISOString() !== expectedUpdatedAt)) {
        throw new RequestError(400, '可用时间的版本无效，请刷新后重试。');
      }

      return transaction(() => {
        const row = select.get(userId, date);
        const current = row?.updated_at ?? null;
        // Allow a retry of the latest successful write, but no stale change from another device.
        if (row && row.minutes === minutes && (expectedUpdatedAt === current || expectedUpdatedAt === row.previous_updated_at)) {
          return publicBudget(date, row);
        }
        if (expectedUpdatedAt !== current) {
          throw new RequestError(409, '这一天的可用时间已有更新，请对照已保存的设置。');
        }
        const updatedAt = nextUpdatedAt(current);
        // A clear is also a versioned write; an old device cannot recreate the removed setting.
        upsert.run(userId, date, minutes, updatedAt, current);
        return { date, minutes, updatedAt };
      });
    },
  };
}
