function publicRecord(row) {
  return { id: row.id, title: row.title, date: row.date, minutes: row.minutes, createdAt: row.created_at };
}

export function createFreeFocusStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS free_focus_records (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      date TEXT NOT NULL,
      minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 180),
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS free_focus_date_idx ON free_focus_records(user_id, date, created_at);
  `));

  const select = database.prepare('SELECT * FROM free_focus_records WHERE user_id = ? AND id = ?');
  const period = database.prepare(`SELECT * FROM free_focus_records WHERE user_id = ? AND date BETWEEN ? AND ?
    ORDER BY date, created_at, id`);
  const insert = database.prepare('INSERT INTO free_focus_records (user_id, id, title, date, minutes, created_at) VALUES (?, ?, ?, ?, ?, ?)');

  function focusDate(value, label) {
    const date = taskDate(value, label);
    if (!date) throw new RequestError(400, `请选择有效的${label}。`);
    return date;
  }

  return {
    record(userId, body) {
      const id = taskId(body.id, '专注记录');
      const date = focusDate(body.date, '专注日期');
      const minutes = body.minutes;
      const rawTitle = Object.hasOwn(body, 'title') ? body.title : '';
      if (typeof rawTitle !== 'string' || rawTitle.trim().length > 120) {
        throw new RequestError(400, '专注名称最多可填写 120 个字符。');
      }
      const title = rawTitle.trim();
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
        throw new RequestError(400, '单次专注用时需要是 1–180 分钟的整数。');
      }
      return transaction(() => {
        const previous = select.get(userId, id);
        if (previous) {
          if (previous.date !== date || previous.title !== title || previous.minutes !== minutes) {
            throw new RequestError(409, '这条专注记录的编号已被使用。');
          }
          return { record: publicRecord(previous), created: false };
        }
        const createdAt = nextUpdatedAt(null);
        insert.run(userId, id, title, date, minutes, createdAt);
        return { record: { id, title, date, minutes, createdAt }, created: true };
      });
    },

    list(userId, startValue, endValue) {
      const start = focusDate(startValue, '开始日期');
      const end = focusDate(endValue, '结束日期');
      if (start > end) throw new RequestError(400, '结束日期不能早于开始日期。');
      return { records: period.all(userId, start, end).map(publicRecord) };
    },
  };
}
