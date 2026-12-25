function publicGoal(row) {
  return {
    id: row.id,
    title: row.title,
    targetDate: row.target_date,
    archived: row.archived === 1,
    updatedAt: row.updated_at,
  };
}

export function createGoalStore(database, { RequestError, transaction, taskDate, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS goals (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      target_date TEXT,
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
  `));

  const queries = {
    list: database.prepare('SELECT * FROM goals WHERE user_id = ? ORDER BY archived, updated_at DESC, id'),
    get: database.prepare('SELECT * FROM goals WHERE user_id = ? AND id = ?'),
    add: database.prepare('INSERT INTO goals (user_id, id, title, target_date, updated_at) VALUES (?, ?, ?, ?, ?)'),
    update: database.prepare('UPDATE goals SET title = ?, target_date = ?, archived = ?, updated_at = ? WHERE user_id = ? AND id = ?'),
  };

  function goalTitle(value) {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 120) throw new RequestError(400, '目标名称需要 1–120 个字符。');
    return title;
  }

  function isActive(userId, id) {
    return id !== null && queries.get.get(userId, id)?.archived === 0;
  }

  return {
    list(userId) {
      return { goals: queries.list.all(userId).map(publicGoal) };
    },

    create(userId, data, addStages) {
      const id = taskId(data.id, '目标');
      const title = goalTitle(data.title);
      const targetDate = taskDate(data.targetDate ?? null, '目标日期');
      return transaction(() => {
        const existing = queries.get.get(userId, id);
        if (existing) {
          if (existing.title !== title || existing.target_date !== targetDate) {
            throw new RequestError(409, '这项目标已存在，请刷新后编辑。');
          }
          return { created: false, goal: publicGoal(existing) };
        }
        const updatedAt = nextUpdatedAt(null);
        queries.add.run(userId, id, title, targetDate, updatedAt);
        if(addStages)addStages(id,targetDate,updatedAt);
        return { created: true, goal: { id, title, targetDate, archived: false, updatedAt } };
      });
    },

    update(userId, value, data, moveTasks) {
      const id = taskId(value, '目标');
      const fields = {};
      if (Object.hasOwn(data, 'title')) fields.title = goalTitle(data.title);
      if (Object.hasOwn(data, 'targetDate')) fields.targetDate = taskDate(data.targetDate, '目标日期');
      if (Object.hasOwn(data, 'archived')) {
        if (typeof data.archived !== 'boolean') throw new RequestError(400, '请选择有效的目标状态。');
        fields.archived = data.archived;
      }
      if (Object.keys(fields).length === 0) throw new RequestError(400, '还没有填写要修改的目标信息。');
      return transaction(() => {
        const row = queries.get.get(userId, id);
        if (!row) throw new RequestError(404, '找不到这项目标。');
        const previous = publicGoal(row);
        if (data.moves!==undefined) moveTasks(previous,fields.targetDate);
        if (data.moves===undefined && Object.entries(fields).every(([key, value]) => previous[key] === value)) return { goal: previous };
        const goal = { ...previous, ...fields, updatedAt: nextUpdatedAt(previous.updatedAt) };
        queries.update.run(goal.title, goal.targetDate, Number(goal.archived), goal.updatedAt, userId, id);
        return { goal };
      });
    },

    isActive,

    requireAssignable(userId, id) {
      if (id !== null && !isActive(userId, id)) {
        throw new RequestError(409, '这项目标不可用，请刷新后重新选择。');
      }
    },
  };
}
