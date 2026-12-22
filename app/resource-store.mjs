function publicResource(row) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    note: row.note,
    tag: row.tag,
    archived: row.archived === 1,
    updatedAt: row.updated_at,
  };
}

export function createResourceStore(database, { RequestError, transaction, taskId, nextUpdatedAt }) {
  transaction(() => database.exec(`
    CREATE TABLE IF NOT EXISTS resources (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      tag TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
  `));

  const queries = {
    list: database.prepare('SELECT * FROM resources WHERE user_id = ? ORDER BY archived, updated_at DESC, id'),
    get: database.prepare('SELECT * FROM resources WHERE user_id = ? AND id = ?'),
    add: database.prepare(`INSERT INTO resources (user_id, id, title, url, note, tag, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`),
    edit: database.prepare(`UPDATE resources SET title = ?, url = ?, note = ?, tag = ?, archived = ?, updated_at = ?
      WHERE user_id = ? AND id = ?`),
  };

  function resourceText(value, label, limit, required = false) {
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
      throw new RequestError(400, required ? `${label}需要 1–${limit} 个字符。` : `${label}最多可填写 ${limit} 个字符。`);
    }
    return value.trim();
  }

  function resourceUrl(value) {
    const url = resourceText(value, '资料链接', 2048);
    if (!url) return '';
    try {
      // Require an explicit absolute web address; never store script, local-file,
      // credential-bearing or ambiguously escaped addresses as clickable links.
      if (!/^https?:\/\/[^/?#]/i.test(url) || /[\s\x00-\x1f\x7f\\]/.test(url)) throw new Error();
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password
        || parsed.href.length > 2048) throw new Error();
      return parsed.href;
    } catch {
      throw new RequestError(400, '请输入完整的 http:// 或 https:// 链接（不含登录凭据），或留空。');
    }
  }

  function field(body, key) {
    return Object.hasOwn(body, key) ? body[key] : '';
  }

  function version(value) {
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
      throw new RequestError(400, '资料版本无效，请刷新后重试。');
    }
    return value;
  }

  function requireResource(userId, id) {
    const row = queries.get.get(userId, id);
    if (!row) throw new RequestError(404, '找不到这项资料。');
    return row;
  }

  return {
    list(userId) {
      return { resources: queries.list.all(userId).map(publicResource) };
    },

    create(userId, body) {
      const id = taskId(body.id, '资料');
      const title = resourceText(body.title, '资料名称', 240, true);
      const url = resourceUrl(field(body, 'url'));
      const note = resourceText(field(body, 'note'), '备注', 2000);
      const tag = resourceText(field(body, 'tag'), '标签', 80);
      return transaction(() => {
        const existing = queries.get.get(userId, id);
        if (existing) {
          if (existing.title !== title || existing.url !== url || existing.note !== note || existing.tag !== tag) {
            throw new RequestError(409, '这项资料已存在，请刷新后查看。');
          }
          return { created: false, resource: publicResource(existing) };
        }
        queries.add.run(userId, id, title, url, note, tag, nextUpdatedAt(null));
        return { created: true, resource: publicResource(requireResource(userId, id)) };
      });
    },

    update(userId, value, body) {
      const id = taskId(value, '资料');
      const fields = {};
      if (Object.hasOwn(body, 'title')) fields.title = resourceText(body.title, '资料名称', 240, true);
      if (Object.hasOwn(body, 'url')) fields.url = resourceUrl(body.url);
      if (Object.hasOwn(body, 'note')) fields.note = resourceText(body.note, '备注', 2000);
      if (Object.hasOwn(body, 'tag')) fields.tag = resourceText(body.tag, '标签', 80);
      if (Object.hasOwn(body, 'archived')) {
        if (typeof body.archived !== 'boolean') throw new RequestError(400, '请选择有效的归档状态。');
        fields.archived = body.archived;
      }
      if (!Object.keys(fields).length) throw new RequestError(400, '还没有填写要修改的资料。');
      const expected = version(body.expectedUpdatedAt);
      return transaction(() => {
        const row = requireResource(userId, id);
        const previous = publicResource(row);
        // Identical retries must not increment the version; a stale non-identical
        // update must never overwrite another device's newer edit.
        if (Object.entries(fields).every(([key, val]) => previous[key] === val)) return { resource: previous };
        if (row.updated_at !== expected) throw new RequestError(409, '这项资料已有更新，请刷新后重试。');
        const resource = { ...previous, ...fields, updatedAt: nextUpdatedAt(row.updated_at) };
        queries.edit.run(resource.title, resource.url, resource.note, resource.tag, Number(resource.archived),
          resource.updatedAt, userId, id);
        return { resource };
      });
    },
  };
}
