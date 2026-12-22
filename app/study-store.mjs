const intervals = [1, 3, 7, 14, 30];

function publicItem(row) {
  return {
    id: row.id,
    title: row.title,
    cue: row.cue,
    reference: row.reference,
    nextDate: row.next_date,
    step: row.step,
    archived: row.archived === 1,
    updatedAt: row.updated_at,
  };
}

export function createStudyStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS study_items (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      cue TEXT NOT NULL,
      reference TEXT NOT NULL,
      next_date TEXT NOT NULL,
      step INTEGER NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 5),
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS study_events (
      user_id INTEGER NOT NULL,
      id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      date TEXT NOT NULL,
      result TEXT NOT NULL CHECK (result IN ('remembered', 'practice')),
      expected_updated_at TEXT NOT NULL,
      next_date TEXT NOT NULL,
      step INTEGER NOT NULL CHECK (step BETWEEN 0 AND 5),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, item_id) REFERENCES study_items(user_id, id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS study_due ON study_items(user_id, archived, next_date, id);
    CREATE INDEX IF NOT EXISTS study_item_events ON study_events(user_id, item_id, updated_at);
  `));

  const queries = {
    list: database.prepare('SELECT * FROM study_items WHERE user_id = ? ORDER BY archived, next_date, id'),
    get: database.prepare('SELECT * FROM study_items WHERE user_id = ? AND id = ?'),
    create: database.prepare(`INSERT INTO study_items (user_id, id, title, cue, reference, next_date, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`),
    edit: database.prepare(`UPDATE study_items SET title = ?, cue = ?, reference = ?, archived = ?, updated_at = ?
      WHERE user_id = ? AND id = ?`),
    advance: database.prepare(`UPDATE study_items SET next_date = ?, step = ?, updated_at = ?
      WHERE user_id = ? AND id = ?`),
    event: database.prepare('SELECT * FROM study_events WHERE user_id = ? AND id = ?'),
    saveEvent: database.prepare(`INSERT INTO study_events (user_id, id, item_id, date, result, expected_updated_at, next_date, step, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  };

  function studyText(value, label, limit, required = false) {
    if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
      throw new RequestError(400, required ? `${label}需要 1–${limit} 个字符。` : `${label}最多可填写 ${limit} 个字符。`);
    }
    return value.trim();
  }

  function studyDate(value, label) {
    const date = taskDate(value, label);
    if (!date) throw new RequestError(400, `请选择有效的${label}。`);
    return date;
  }

  function version(value) {
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
      throw new RequestError(400, '学习项的版本无效，请刷新后重试。');
    }
    return value;
  }

  function requireItem(userId, id) {
    const row = queries.get.get(userId, id);
    if (!row) throw new RequestError(404, '找不到这项学习内容。');
    return row;
  }

  function ensureVersion(row, expected) {
    if (expected !== row.updated_at) throw new RequestError(409, '学习项已有更新，请刷新后重试。');
  }

  function addDays(date, days) {
    const next = new Date(`${date}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + days);
    if (next.getUTCFullYear() > 9999) throw new RequestError(400, '下次复习日期超出支持范围。');
    return next.toISOString().slice(0, 10);
  }

  return {
    list(userId) {
      return { items: queries.list.all(userId).map(publicItem) };
    },

    create(userId, body) {
      const id = taskId(body.id, '学习项');
      const title = studyText(body.title, '学习项名称', 120, true);
      const cue = studyText(Object.hasOwn(body, 'cue') ? body.cue : '', '回忆提示', 500);
      const reference = studyText(Object.hasOwn(body, 'reference') ? body.reference : '', '参考答案', 1000);
      const nextDate = studyDate(body.nextDate, '首次复习日期');
      return transaction(() => {
        const previous = queries.get.get(userId, id);
        if (previous) {
          if (previous.title !== title || previous.cue !== cue || previous.reference !== reference
            || previous.next_date !== nextDate || previous.archived || previous.step !== 0) {
            throw new RequestError(409, '这项学习内容已存在，请刷新后编辑。');
          }
          return { item: publicItem(previous) };
        }
        queries.create.run(userId, id, title, cue, reference, nextDate, nextUpdatedAt(null));
        return { item: publicItem(requireItem(userId, id)) };
      });
    },

    update(userId, value, body) {
      const id = taskId(value, '学习项');
      const fields = {};
      if (Object.hasOwn(body, 'title')) fields.title = studyText(body.title, '学习项名称', 120, true);
      if (Object.hasOwn(body, 'cue')) fields.cue = studyText(body.cue, '回忆提示', 500);
      if (Object.hasOwn(body, 'reference')) fields.reference = studyText(body.reference, '参考答案', 1000);
      if (Object.hasOwn(body, 'archived')) {
        if (typeof body.archived !== 'boolean') throw new RequestError(400, '请选择有效的归档状态。');
        fields.archived = body.archived;
      }
      if (!Object.keys(fields).length) throw new RequestError(400, '还没有填写要修改的学习项信息。');
      const expected = Object.hasOwn(body, 'expectedUpdatedAt') ? version(body.expectedUpdatedAt) : null;
      return transaction(() => {
        const row = requireItem(userId, id);
        const previous = publicItem(row);
        // A retry of a change that is already applied is a no-op; never overwrite newer content.
        if (Object.entries(fields).every(([key, field]) => previous[key] === field)) return { item: previous };
        if (expected !== null) ensureVersion(row, expected);
        const item = { ...previous, ...fields, updatedAt: nextUpdatedAt(row.updated_at) };
        queries.edit.run(item.title, item.cue, item.reference, Number(item.archived), item.updatedAt, userId, id);
        return { item };
      });
    },

    rate(userId, value, body) {
      const itemId = taskId(value, '学习项');
      const id = taskId(body.id, '复习记录');
      const date = studyDate(body.date, '复习日期');
      const { result } = body;
      if (result !== 'remembered' && result !== 'practice') throw new RequestError(400, '请选择有效的复习结果。');
      const expected = version(body.expectedUpdatedAt);
      return transaction(() => {
        const row = requireItem(userId, itemId);
        const existing = queries.event.get(userId, id);
        if (existing) {
          if (existing.item_id !== itemId || existing.date !== date || existing.result !== result
            || existing.expected_updated_at !== expected) {
            throw new RequestError(409, '这次复习编号已有不同的记录，请刷新后重试。');
          }
          // The exact retry returns today's persisted item, even if there have been later
          // edits or reviews; a replay can never move its schedule backwards.
          return { item: publicItem(row) };
        }
        ensureVersion(row, expected);
        if (row.archived) throw new RequestError(409, '这项学习内容已归档，请先恢复。');
        if (date < row.next_date) throw new RequestError(409, `这项学习内容将在 ${row.next_date} 到期，请到时再复习。`);
        const delay = result === 'practice' ? 1 : intervals[Math.min(row.step, intervals.length - 1)];
        const nextDate = addDays(date, delay);
        const step = result === 'practice' ? 0 : Math.min(row.step + 1, intervals.length);
        const updatedAt = nextUpdatedAt(row.updated_at);
        queries.advance.run(nextDate, step, updatedAt, userId, itemId);
        queries.saveEvent.run(userId, id, itemId, date, result, expected, nextDate, step, updatedAt);
        return { item: { ...publicItem(row), nextDate, step, updatedAt } };
      });
    },
  };
}
