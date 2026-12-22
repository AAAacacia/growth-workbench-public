function publicTemplate(row) {
  return {
    id: row.id,
    name: row.name,
    task: JSON.parse(row.task_json),
    archived: row.archived === 1,
    updatedAt: row.updated_at,
  };
}

export function createTemplateStore(database, { RequestError, transaction, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS task_templates (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      task_json TEXT NOT NULL CHECK (json_valid(task_json) AND json_type(task_json) = 'object'),
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
  `));

  const queries = {
    list: database.prepare('SELECT * FROM task_templates WHERE user_id = ? ORDER BY archived, updated_at DESC, id'),
    get: database.prepare('SELECT * FROM task_templates WHERE user_id = ? AND id = ?'),
    add: database.prepare('INSERT INTO task_templates (user_id, id, name, task_json, updated_at) VALUES (?, ?, ?, ?, ?)'),
    update: database.prepare('UPDATE task_templates SET name = ?, archived = ?, updated_at = ? WHERE user_id = ? AND id = ?'),
  };

  function requiredText(value, label, limit) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
      throw new RequestError(400, `${label}需要 1–${limit} 个字符。`);
    }
    return value.trim();
  }

  function limitedText(value, label, limit) {
    if (typeof value !== 'string' || value.length > limit) {
      throw new RequestError(400, `${label}最多可填写 ${limit} 个字符。`);
    }
    return value;
  }

  function defaultField(object, key, fallback) {
    return Object.hasOwn(object, key) ? object[key] : fallback;
  }

  function taskSnapshot(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new RequestError(400, '任务模板格式无效。');
    }
    const title = requiredText(value.title, '任务名称', 240);
    const notes = limitedText(defaultField(value, 'notes', ''), '备注', 2000);
    const list = limitedText(defaultField(value, 'list', ''), '清单名称', 80).trim();
    const priority = defaultField(value, 'priority', 'normal');
    if (!['high', 'medium', 'normal'].includes(priority)) throw new RequestError(400, '优先级无效。');
    const estimateMinutes = defaultField(value, 'estimateMinutes', null);
    if (estimateMinutes !== null && (!Number.isInteger(estimateMinutes) || estimateMinutes < 1 || estimateMinutes > 720)) {
      throw new RequestError(400, '预计用时需要是 1–720 分钟的整数。');
    }
    const checklist = defaultField(value, 'checklist', []);
    if (!Array.isArray(checklist) || checklist.length > 30) throw new RequestError(400, '检查清单最多可填写 30 项。');
    return {
      title, notes, list, priority, estimateMinutes,
      // Only retain the step labels, never IDs, completed state, dates or time records.
      checklist: checklist.map((step) => {
        if (!step || typeof step !== 'object' || Array.isArray(step)) throw new RequestError(400, '检查项格式无效。');
        return { title: requiredText(step.title, '检查项名称', 240) };
      }),
    };
  }

  return {
    list(userId) {
      return { templates: queries.list.all(userId).map(publicTemplate) };
    },

    create(userId, body) {
      const id = taskId(body.id, '模板');
      const name = requiredText(body.name, '模板名称', 100);
      const task = taskSnapshot(body.task);
      const taskJson = JSON.stringify(task);
      return transaction(() => {
        const existing = queries.get.get(userId, id);
        if (existing) {
          if (existing.name !== name || existing.task_json !== taskJson) {
            throw new RequestError(409, '这项模板已存在，请刷新后查看。');
          }
          return { created: false, template: publicTemplate(existing) };
        }
        const updatedAt = nextUpdatedAt(null);
        queries.add.run(userId, id, name, taskJson, updatedAt);
        return { created: true, template: { id, name, task, archived: false, updatedAt } };
      });
    },

    update(userId, value, body) {
      const id = taskId(value, '模板');
      const fields = {};
      if (Object.hasOwn(body, 'name')) fields.name = requiredText(body.name, '模板名称', 100);
      if (Object.hasOwn(body, 'archived')) {
        if (typeof body.archived !== 'boolean') throw new RequestError(400, '请选择有效的模板状态。');
        fields.archived = body.archived;
      }
      if (!Object.keys(fields).length) throw new RequestError(400, '还没有填写要修改的模板信息。');
      return transaction(() => {
        const row = queries.get.get(userId, id);
        if (!row) throw new RequestError(404, '找不到这项模板。');
        const previous = publicTemplate(row);
        if (Object.entries(fields).every(([key, field]) => previous[key] === field)) return { template: previous };
        const template = { ...previous, ...fields, updatedAt: nextUpdatedAt(previous.updatedAt) };
        queries.update.run(template.name, Number(template.archived), template.updatedAt, userId, id);
        return { template };
      });
    },
  };
}
