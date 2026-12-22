function publicBlock(row) {
  return {
    id: row.id,
    ...(row.task_id && { taskId: row.task_id }),
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    title: row.title,
    archived: row.archived === 1,
    updatedAt: row.updated_at,
  };
}

export function createBlockStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS time_blocks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL CHECK (start_time < end_time),
      title TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      updated_at TEXT NOT NULL,
      previous_updated_at TEXT,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS time_blocks_date_idx ON time_blocks(user_id, date, start_time, end_time);
  `));

  transaction(() => {
    const columns = database.prepare('PRAGMA table_info(time_blocks)').all();
    if (!columns.some(c => c.name === 'task_id')) database.exec('ALTER TABLE time_blocks ADD COLUMN task_id TEXT');
  });
  const queries = {
    reserve: database.prepare('INSERT INTO time_blocks (user_id, id, date, start_time, end_time, title, updated_at, task_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    release: database.prepare('DELETE FROM time_blocks WHERE user_id = ? AND id = ? AND updated_at = ? AND task_id = ?'),
    list: database.prepare('SELECT * FROM time_blocks WHERE user_id = ? AND date = ? ORDER BY start_time, end_time, id'),
    get: database.prepare('SELECT * FROM time_blocks WHERE user_id = ? AND id = ?'),
    add: database.prepare(`INSERT INTO time_blocks (user_id, id, date, start_time, end_time, title, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`),
    update: database.prepare(`UPDATE time_blocks SET date = ?, start_time = ?, end_time = ?, title = ?, archived = ?,
      updated_at = ?, previous_updated_at = ? WHERE user_id = ? AND id = ?`),
  };

  function blockDate(value) {
    const date = taskDate(value, '日程日期');
    if (date === null) throw new RequestError(400, '请选择有效的日程日期。');
    return date;
  }

  function blockTime(value, label) {
    if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new RequestError(400, `请选择有效的${label}。`);
    }
    return value;
  }

  function titleText(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 240) {
      throw new RequestError(400, '日程名称需要 1–240 个字符。');
    }
    return value.trim();
  }

  function validateRange(fields) {
    if (fields.startTime >= fields.endTime) {
      throw new RequestError(400, '结束时间必须晚于开始时间；跨天日程请分两段安排。');
    }
  }

  function validateVersion(value) {
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
      throw new RequestError(400, '日程版本无效，请重新读取后重试。');
    }
  }

  return {
    // These two operations run inside the plan batch's BEGIN IMMEDIATE transaction.
    reserve(userId, task, slot, id, allowOverlap=false) {
      const date = blockDate(task.planned_date);
      const start = blockTime(slot.startTime, '开始时间');
      const end = blockTime(slot.endTime, '结束时间');
      const minutes = t => Number(t.slice(0,2))*60 + Number(t.slice(3));
      if (!task.estimate_minutes || minutes(end) - minutes(start) !== task.estimate_minutes) {
        throw new RequestError(400, '日程长度必须等于预估用时。');
      }
      if (task.due_date && (date > task.due_date || (date === task.due_date && task.due_time && end > task.due_time))) {
        throw new RequestError(400, '建议时段超过了任务截止时间。');
      }
      const conflict = queries.list.all(userId, date).some(b => !b.archived &&
        (b.task_id === task.id || (!allowOverlap && b.start_time < end && start < b.end_time)));
      if (conflict) throw new RequestError(409, '日程已变化或时段冲突，本次安排未保存。请刷新空档。');
      const updatedAt = nextUpdatedAt(null);
      queries.reserve.run(userId, id, date, start, end, task.title, updatedAt, task.id);
      return { id, updatedAt };
    },
    release(userId, entry) {
      if (!queries.release.run(userId, entry.block.id, entry.block.updatedAt, entry.id).changes) {
        throw new RequestError(409, '关联日程已修改，无法撤销整次安排。');
      }
    },
    list(userId, value) {
      const date = blockDate(value);
      return { date, blocks: queries.list.all(userId, date).map(publicBlock) };
    },

    create(userId, body) {
      const id = taskId(body.id, '日程');
      const date = blockDate(body.date);
      const startTime = blockTime(body.startTime, '开始时间');
      const endTime = blockTime(body.endTime, '结束时间');
      const title = titleText(body.title);
      const fields = { date, startTime, endTime, title };
      validateRange(fields);
      return transaction(() => {
        const row = queries.get.get(userId, id);
        if (row) {
          const block = publicBlock(row);
          if (block.archived || !Object.entries(fields).every(([key, value]) => block[key] === value)) {
            throw new RequestError(409, '这项日程已存在或已有更新，请重新读取。');
          }
          return { created: false, block };
        }
        const updatedAt = nextUpdatedAt(null);
        queries.add.run(userId, id, date, startTime, endTime, title, updatedAt);
        return { created: true, block: { id, ...fields, archived: false, updatedAt } };
      });
    },

    update(userId, value, body) {
      const id = taskId(value, '日程');
      const expected = body.expectedUpdatedAt;
      validateVersion(expected);
      const fields = {};
      if (Object.hasOwn(body, 'date')) fields.date = blockDate(body.date);
      if (Object.hasOwn(body, 'startTime')) fields.startTime = blockTime(body.startTime, '开始时间');
      if (Object.hasOwn(body, 'endTime')) fields.endTime = blockTime(body.endTime, '结束时间');
      if (Object.hasOwn(body, 'title')) fields.title = titleText(body.title);
      if (Object.hasOwn(body, 'archived')) {
        if (typeof body.archived !== 'boolean') throw new RequestError(400, '请选择有效的日程状态。');
        fields.archived = body.archived;
      }
      if (!Object.keys(fields).length) throw new RequestError(400, '还没有填写要修改的日程信息。');
      return transaction(() => {
        const row = queries.get.get(userId, id);
        if (!row) throw new RequestError(404, '找不到这项日程。');
        const previous = publicBlock(row);
        // A retry of the latest successful write may be an exact no-op; never apply stale changes.
        const identical = Object.entries(fields).every(([key, field]) => previous[key] === field);
        if (identical && (expected === previous.updatedAt || expected === row.previous_updated_at)) return { block: previous };
        if (expected !== previous.updatedAt) throw new RequestError(409, '这项日程已在其他设备更新，请重新读取。');
        const block = { ...previous, ...fields, updatedAt: nextUpdatedAt(previous.updatedAt) };
        validateRange(block);
        // Overlapping plans are intentionally allowed. The daily list highlights them without blocking saves.
        queries.update.run(block.date, block.startTime, block.endTime, block.title, Number(block.archived),
          block.updatedAt, previous.updatedAt, userId, id);
        return { block };
      });
    },
  };
}
