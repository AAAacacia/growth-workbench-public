const resourcesPath = "/api/resources";
const resourcePath = (id) => `${resourcesPath}/${encodeURIComponent(id)}`;

function node(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label !== undefined) element.textContent = label;
  return element;
}

export function taskShortcut(notes){
  return taskLinks(notes)[0]||'';
}
export function taskLinks(notes){
  return [...new Set(String(notes||'').split(/\r?\n/).map(line=>
    safeLink(line.trim().replace(/^来源：/,'').trim())).filter(Boolean))];
}

function safeLink(value) {
  if (!value) return "";
  try {
    if (!/^https?:\/\/[^/?#]/i.test(value) || /[\s\x00-\x1f\x7f\\]/.test(value)) return "";
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.hostname && !url.username && !url.password
      ? url.href : "";
  } catch {
    return "";
  }
}

function searchText(value) {
  return String(value ?? "").toLocaleLowerCase();
}

// Use the same validated, click-only links in the folder and finder previews.
export function resourceInfo(resource) {
  const info = node("div", "resources-row-info");
  const heading = node("div", "resources-row-heading");
  heading.append(node("h3", "", resource.title));
  if (resource.tag) heading.append(node("span", "resources-tag", resource.tag));
  info.append(heading);
  if (resource.url) {
    const verified = safeLink(resource.url);
    if (verified) {
      const link = node("a", "resources-link", resource.url);
      link.href = verified;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.referrerPolicy = "no-referrer";
      link.setAttribute("aria-label", `在新标签页打开「${resource.title}」：${resource.url}`);
      info.append(link);
    } else info.append(node("p", "resources-muted", resource.url));
  }
  if (resource.note) info.append(node("p", "resources-note", resource.note));
  return info;
}

export function installResources({ tasks=()=>[], api, newId, useResource }) {
  const mount = document.getElementById("resources-entry");
  const entry = mount.tagName === "BUTTON" ? mount : node("button", "secondary-button");
  if (entry !== mount) mount.append(entry);
  entry.type = "button";
  entry.textContent = "资料夹";
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-controls", "resources-dialog");

  const dialog = node("dialog", "task-dialog resources-dialog");
  dialog.id = "resources-dialog";
  dialog.setAttribute("aria-labelledby", "resources-heading");
  dialog.innerHTML = `
    <div class="panel-heading resources-heading">
      <h2 id="resources-heading">工具中心 · 资料夹</h2>
      <button type="button" class="text-button" id="resources-close">关闭</button>
    </div>
    <section id="resources-manager">
      <p class="resources-muted">收藏课程链接、文章和笔记；不必为每条资料创建任务。需要行动时再转为任务草稿。</p>
      <details id="resources-links"><summary>任务中的网址</summary><div></div></details><div class="resources-tools">
        <button type="button" class="primary-button" id="resources-create">添加资料</button>
        <button type="button" class="text-button" id="resources-refresh">刷新</button>
      </div>
      <div class="resources-filters">
        <div class="field">
          <label for="resources-search">搜索资料</label>
          <input id="resources-search" type="search" autocomplete="off" placeholder="名称、链接、标签或备注">
        </div>
        <div class="field">
          <label for="resources-tag-filter">按标签筛选</label>
          <select id="resources-tag-filter"><option value="">全部标签</option></select>
        </div>
      </div>
      <div class="resources-view-switch" aria-label="资料状态">
        <button type="button" class="secondary-button" id="resources-active" aria-pressed="true">在用资料</button>
        <button type="button" class="secondary-button" id="resources-archived" aria-pressed="false">已归档</button>
      </div>
      <p class="resources-muted" id="resources-results" aria-live="polite"></p>
      <ul id="resources-list" class="resources-list"></ul>
    </section>
    <form id="resources-form" hidden>
      <div class="field">
        <label for="resources-title">资料名称</label>
        <input id="resources-title" type="text" required maxlength="240" autocomplete="off" placeholder="例如：线性代数复习资料">
      </div>
      <div class="field">
        <label for="resources-url">网页链接（选填）</label>
        <input id="resources-url" type="url" maxlength="2048" autocomplete="off" placeholder="https://…" aria-describedby="resources-url-help">
        <small id="resources-url-help">仅保存网址，不自动访问、生成预览或下载网页。</small>
      </div>
      <div class="field">
        <label for="resources-tag">标签（选填）</label>
        <input id="resources-tag" type="text" maxlength="80" autocomplete="off" placeholder="例如：数学">
      </div>
      <div class="field">
        <label for="resources-note">备注（选填）</label>
        <textarea id="resources-note" maxlength="2000" rows="4" placeholder="为什么有用、关键内容或阅读进度"></textarea>
      </div>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="resources-back">返回</button>
        <button type="submit" class="primary-button" id="resources-save">保存资料</button>
      </div>
    </form>
    <p class="resources-status" id="resources-status" role="status"></p>`;
  document.body.append(dialog);

  const byId = (key) => dialog.querySelector(`#resources-${key}`);
  const titleInput = byId("title");
  const urlInput = byId("url");
  const tagInput = byId("tag");
  const noteInput = byId("note");
  const tagFilter = byId("tag-filter");
  const searchInput = byId("search");
  const list = byId("list");
  const form = byId("form");
  const close = byId("close");
  const create = byId("create");
  const status = byId("status");
  let context = { user: null, visible: false };
  let resources = null;
  let reading = null;
  let writing = null;
  let editor = null;
  let archiveView = false;
  let loadError = "";
  let listKey = null;
  let tagKey = null;

  const canAct = () => Boolean(context.user && context.visible && dialog.open && !writing);

  function announce(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("resources-status-error", isError);
  }

  function actionRow(resource) {
    const item = node("li", "resources-row");
    const info = resourceInfo(resource);
    const actions = node("div", "resources-row-actions");
    function button(action, label, className, handler) {
      const control = node("button", className, label);
      control.type = "button";
      control.dataset.resourceId = resource.id;
      control.dataset.resourceAction = action;
      control.setAttribute("aria-label", `${label}「${resource.title}」`);
      control.addEventListener("click", handler);
      actions.append(control);
    }
    if (!resource.archived && typeof useResource === "function") {
      button("use", "转为任务", "secondary-button", () => {
        if (!canAct()) return;
        dialog.close();
        useResource({ ...resource });
      });
    }
    button("edit", "编辑", "text-button", () => showEditor(resource));
    button(resource.archived ? "restore" : "archive", resource.archived ? "恢复" : "归档", "text-button", async () => {
      const changed = await persist(resourcePath(resource.id), "PATCH", {
        archived: !resource.archived, expectedUpdatedAt: resource.updatedAt,
      });
      if (changed && canAct()) announce(resource.archived ? "资料已恢复，切换到在用资料即可查看。" : "资料已归档，可在已归档中恢复。");
    });
    item.append(info, actions);
    return item;
  }

  function paintList() {
    const all = resources ?? [];
    const activeCount = all.filter(({ archived }) => !archived).length;
    const activeButton = byId("active");
    const archivedButton = byId("archived");
    activeButton.textContent = `在用资料${resources ? `（${activeCount}）` : ""}`;
    archivedButton.textContent = `已归档${resources ? `（${all.length - activeCount}）` : ""}`;
    activeButton.setAttribute("aria-pressed", String(!archiveView));
    archivedButton.setAttribute("aria-pressed", String(archiveView));

    const tags = [...new Set(all.map(({ tag }) => tag).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "zh-Hans"));
    const newTagKey = JSON.stringify(tags);
    if (newTagKey !== tagKey) {
      tagKey = newTagKey;
      const previous = tagFilter.value;
      tagFilter.replaceChildren(new Option("全部标签", ""), ...tags.map((tag) => new Option(tag, tag)));
      tagFilter.value = tags.includes(previous) ? previous : "";
    }

    const words = searchText(searchInput.value).trim().split(/\s+/).filter(Boolean);
    const tag = tagFilter.value;
    const filtered = all.filter((resource) => {
      if (resource.archived !== archiveView || (tag && resource.tag !== tag)) return false;
      const haystack = searchText([resource.title, resource.url, resource.note, resource.tag].join("\n"));
      return words.every((word) => haystack.includes(word));
    });
    filtered.sort((a,b)=>Number(b.tag==="常用")-Number(a.tag==="常用"));
    let summary;
    if (resources === null) summary = loadError ? "暂时无法加载资料，请刷新重试。" : "正在加载资料…";
    else if (filtered.length) summary = `共 ${filtered.length} 条资料`;
    else if (words.length || tag) summary = "没有符合当前筛选条件的资料。";
    else summary = archiveView ? "暂无已归档的资料。" : "暂无在用资料，点击添加资料开始收藏。";
    if (byId("results").textContent !== summary) byId("results").textContent = summary;

    const newListKey = JSON.stringify(filtered);
    if (listKey !== newListKey) {
      listKey = newListKey;
      const focused = document.activeElement?.dataset;
      list.replaceChildren(...filtered.map(actionRow));
      if (focused?.resourceAction && !editor && dialog.open) {
        const same = [...list.querySelectorAll("[data-resource-action]")].find((button) =>
          button.dataset.resourceId === focused.resourceId && button.dataset.resourceAction === focused.resourceAction);
        (same ?? create).focus({ preventScroll: true });
      }
    }
    for (const control of [create, searchInput, tagFilter, activeButton, archivedButton,
      ...list.querySelectorAll("[data-resource-action]")]) control.disabled = !canAct();
    byId("refresh").disabled = !canAct() || Boolean(reading);
  }

  function paint() {
    mount.hidden = !context.user;
    entry.disabled = !context.user || !context.visible || Boolean(writing);
    if (!dialog.open) return;
    close.disabled = Boolean(writing);
    byId("manager").hidden = Boolean(editor);
    form.hidden = !editor;
    for (const control of form.elements) control.disabled = Boolean(writing);
    paintList();
  }

  function replaceResource(resource) {
    resources = [...(resources ?? []).filter(({ id }) => id !== resource.id), resource]
      .sort((a, b) => Number(a.archived) - Number(b.archived)
        || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async function refresh() {
    if (!context.user || !context.visible || !dialog.open || reading || writing) return;
    const ticket = {};
    reading = ticket;
    if (loadError && status.textContent === loadError) announce("");
    loadError = "";
    paint();
    try {
      const result = await api(resourcesPath);
      if (reading !== ticket) return;
      resources = result.resources;
    } catch (error) {
      if (reading !== ticket) return;
      loadError = error.message || "暂时无法加载资料，请重试。";
      if (resources !== null && !status.textContent) announce(loadError, true);
    } finally {
      if (reading === ticket) {
        reading = null;
        paint();
      }
    }
  }

  async function persist(path, method, body) {
    if (!canAct()) return null;
    const ticket = {};
    writing = ticket;
    // A GET started earlier could include stale data after this write finishes.
    reading = null;
    announce("");
    paint();
    try {
      const { resource } = await api(path, method, body);
      if (writing !== ticket) return null;
      replaceResource(resource);
      return resource;
    } catch (error) {
      if (writing === ticket) {
        const message = error.message || "暂时无法保存，请重试。";
        announce(error.status === 409 && editor ? `${message} 输入仍在表单中；请复制需要保留的修改，再返回查看最新资料。` : message, true);
      }
      return null;
    } finally {
      if (writing === ticket) {
        writing = null;
        paint();
        void refresh();
      }
    }
  }

  function showManager(message = "") {
    editor = null;
    form.reset();
    titleInput.setCustomValidity("");
    urlInput.setCustomValidity("");
    byId("heading").textContent = "工具中心 · 资料夹";
    announce(message);
    paint();
    if (dialog.open) (create.disabled ? close : create).focus({ preventScroll: true });
  }

  function showEditor(resource = null) {
    if (!canAct()) return;
    editor = { id: resource?.id ?? newId(), resource };
    titleInput.value = resource?.title ?? "";
    urlInput.value = resource?.url ?? "";
    tagInput.value = resource?.tag ?? "";
    noteInput.value = resource?.note ?? "";
    titleInput.setCustomValidity("");
    urlInput.setCustomValidity("");
    byId("heading").textContent = resource ? "编辑资料" : "添加资料";
    announce("");
    paint();
    titleInput.focus();
  }

  entry.addEventListener("click", () => {
    if (!context.user || !context.visible || writing || dialog.open) return;
    const links=byId("links"),list=links.querySelector("div"),seen=new Set();
    list.replaceChildren();links.open=false;
    for(const task of tasks())for(const url of taskLinks(task.notes)){
      if(seen.has(url))continue;
      seen.add(url);
      const row=node("p","resources-muted"),a=node("a","resources-link",task.title+" · "+new URL(url).hostname);
      a.href=url;a.target="_blank";a.rel="noopener noreferrer";
      const use=node("button","text-button","用于任务");
      use.type="button";use.onclick=()=>{if(canAct()){dialog.close();useResource({title:task.title,url});}};
      const add=node("button","text-button","收藏");
      add.type="button";add.onclick=()=>{if(canAct()){showEditor();titleInput.value=task.title;urlInput.value=url;tagInput.value="常用";}};
      row.append(a,use,add);list.append(row);
    }
    links.hidden=!seen.size;
    dialog.showModal();
    if (editor) {
      paint();
      titleInput.focus();
    } else showManager();
    void refresh();
  });
  close.addEventListener("click", () => { if (!writing) dialog.close(); });
  dialog.addEventListener("cancel", (event) => { if (writing) event.preventDefault(); });
  create.addEventListener("click", () => showEditor());
  byId("back").addEventListener("click", () => { if (!writing) showManager(); });
  byId("refresh").addEventListener("click", () => { announce(""); void refresh(); });
  titleInput.addEventListener("input", () => titleInput.setCustomValidity(""));
  urlInput.addEventListener("input", () => urlInput.setCustomValidity(""));
  searchInput.addEventListener("input", paintList);
  tagFilter.addEventListener("change", paintList);
  byId("active").addEventListener("click", () => { archiveView = false; paintList(); });
  byId("archived").addEventListener("click", () => { archiveView = true; paintList(); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canAct() || !editor) return;
    const fields = {
      title: titleInput.value.trim(), url: urlInput.value.trim(), tag: tagInput.value.trim(), note: noteInput.value.trim(),
    };
    if (!fields.title) {
      titleInput.setCustomValidity("请输入资料名称。");
      titleInput.reportValidity();
      return;
    }
    if (fields.url && !safeLink(fields.url)) {
      urlInput.setCustomValidity("请输入完整的 http:// 或 https:// 链接（不含登录凭据）。");
      urlInput.reportValidity();
      return;
    }
    const draft = editor;
    const result = draft.resource
      ? await persist(resourcePath(draft.id), "PATCH", { ...fields, expectedUpdatedAt: draft.resource.updatedAt })
      : await persist(resourcesPath, "POST", { id: draft.id, ...fields });
    if (editor !== draft || !result) return;
    if (!draft.resource) {
      archiveView = false;
      searchInput.value = "";
      tagFilter.value = "";
    }
    showManager(draft.resource ? "资料已保存。" : "资料已添加。");
  });

  window.addEventListener("focus", () => { void refresh(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });

  return {
    setContext({ user, visible }) {
      const changedAccount = context.user !== user;
      context = { user, visible };
      if (changedAccount) {
        reading = null;
        writing = null;
        editor = null;
        resources = null;
        archiveView = false;
        loadError = "";
        listKey = null;
        tagKey = null;
        list.replaceChildren();
        searchInput.value = "";
        tagFilter.replaceChildren(new Option("全部标签", ""));
        form.reset();
        titleInput.setCustomValidity("");
        urlInput.setCustomValidity("");
        byId("heading").textContent = "资料夹";
        announce("");
      }
      if ((changedAccount || !visible) && dialog.open) dialog.close();
      paint();
    },
  };
}
