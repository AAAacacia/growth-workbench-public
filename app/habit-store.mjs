function publicHabit(row) {
  return {
    id: row.id,
    title: row.title,
    days: JSON.parse(row.days),
    archived: row.archived === 1,
  };
}

export function createHabitStore(database, { RequestError, writeTransaction, taskDate, taskId, nextUpdatedAt }) {
  writeTransaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS habits (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      days TEXT NOT NULL CHECK (json_valid(days) AND json_type(days) = 'array'),
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS habit_checkins (
      user_id INTEGER NOT NULL,
      habit_id TEXT NOT NULL,
      date TEXT NOT NULL,
      checked INTEGER NOT NULL CHECK (checked IN (0, 1)),
      PRIMARY KEY (user_id, habit_id, date),
      FOREIGN KEY (user_id, habit_id) REFERENCES habits(user_id, id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS habit_recent_checkins ON habit_checkins(user_id, date, habit_id)
      WHERE checked = 1;
  `));

  const queries = {
    list: database.prepare('SELECT id, title, days, archived FROM habits WHERE user_id = ? ORDER BY archived, created_at, id'),
    get: database.prepare('SELECT id, title, days, archived FROM habits WHERE user_id = ? AND id = ?'),
    insert: database.prepare('INSERT INTO habits (user_id, id, title, days, created_at) VALUES (?, ?, ?, ?, ?)'),
    update: database.prepare('UPDATE habits SET title = ?, days = ?, archived = ? WHERE user_id = ? AND id = ?'),
    marks: database.prepare(`SELECT habit_id AS habitId, date FROM habit_checkins
      WHERE user_id = ? AND checked = 1 AND date BETWEEN ? AND ? ORDER BY date, habit_id`),
    mark: database.prepare('SELECT checked FROM habit_checkins WHERE user_id = ? AND habit_id = ? AND date = ?'),
    setMark: database.prepare(`INSERT INTO habit_checkins (user_id, habit_id, date, checked) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, habit_id, date) DO UPDATE SET checked = excluded.checked`),
  };

  function habitDate(value) {
    const date = taskDate(value, '打卡日期');
    if (!date) throw new RequestError(400, '请选择有效的打卡日期。');
    return date;
  }

  function habitTitle(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
      throw new RequestError(400, '习惯名称需要 1–100 个字符。');
    }
    return value.trim();
  }

  function habitDays(value) {
    if (!Array.isArray(value) || !value.length || value.length > 7
      || !value.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)
      || new Set(value).size !== value.length) {
      throw new RequestError(400, '请为每周选择至少一个有效的重复日。');
    }
    return JSON.stringify([...value].sort((first, second) => first - second));
  }

  function requireHabit(userId, id) {
    const row = queries.get.get(userId, id);
    if (!row) throw new RequestError(404, '找不到这项习惯。');
    return row;
  }

  return {
    list(userId, value) {
      const date = habitDate(value);
      const first = new Date(`${date}T00:00:00Z`);
      first.setUTCDate(first.getUTCDate() - 6);
      const start = first.getUTCFullYear() < 1 ? '0001-01-01' : first.toISOString().slice(0, 10);
      return writeTransaction(() => ({
        habits: queries.list.all(userId).map(publicHabit),
        marks: queries.marks.all(userId, start, date).map(({ habitId, date: day }) => ({ habitId, date: day })),
      }), { readOnly: true });
    },

    create(userId, body) {
      const id = taskId(body.id, '习惯');
      const title = habitTitle(body.title);
      const days = habitDays(body.days);
      return writeTransaction(() => {
        const existing = queries.get.get(userId, id);
        if (existing && (existing.title !== title || existing.days !== days || existing.archived)) {
          throw new RequestError(409, '这项习惯已存在，请刷新后编辑。');
        }
        if (!existing) queries.insert.run(userId, id, title, days, nextUpdatedAt(null));
        return { habit: publicHabit(existing ?? queries.get.get(userId, id)) };
      });
    },

    update(userId, value, body) {
      const id = taskId(value, '习惯');
      const title = Object.hasOwn(body, 'title') ? habitTitle(body.title) : null;
      const days = Object.hasOwn(body, 'days') ? habitDays(body.days) : null;
      const setsArchived = Object.hasOwn(body, 'archived');
      if (setsArchived && typeof body.archived !== 'boolean') {
        throw new RequestError(400, '请选择有效的习惯状态。');
      }
      return writeTransaction(() => {
        const row = requireHabit(userId, id);
        const archived = setsArchived ? Number(body.archived) : row.archived;
        queries.update.run(title ?? row.title, days ?? row.days, archived, userId, id);
        return { habit: publicHabit(queries.get.get(userId, id)) };
      });
    },

    check(userId, value, body) {
      const id = taskId(value, '习惯');
      const date = habitDate(body.date);
      const { checked } = body;
      if (typeof checked !== 'boolean') throw new RequestError(400, '请选择有效的打卡状态。');
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
      return writeTransaction(() => {
        const habit = requireHabit(userId, id);
        const previous = queries.mark.get(userId, id, date)?.checked === 1;
        if (checked === previous) return { checked };
        if (checked && (habit.archived || !JSON.parse(habit.days).includes(weekday))) {
          throw new RequestError(409, '这项习惯在该日期没有安排，请刷新后查看。');
        }
        queries.setMark.run(userId, id, date, Number(checked));
        return { checked };
      });
    },
  };
}
