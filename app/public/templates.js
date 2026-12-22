const templatesPath = "/api/templates";
const templatePath = (id) => `${templatesPath}/${encodeURIComponent(id)}`;
const priorityLabel = { high: "高优先级", medium: "中优先级" };

function node(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label !== undefined) element.textContent = label;
  return element;
}

function snapshot(task) {
  return {
    title: task.title,
    notes: task.notes ?? "",
    list: task.list ?? "",
    priority: task.priority ?? "normal",
    estimateMinutes: task.estimateMinutes ?? null,
    checklist: (task.checklist ?? []).map(({ title }) => ({ title })),
  };
}

function templateSummary(task) {
  return [
    task.list,
    priorityLabel[task.priority],
    task.estimateMinutes && `预计 ${task.estimateMinutes} 分钟`,
    task.checklist?.length && `${task.checklist.length} 项检查步骤`,
    task.notes && "含备注",
  ].filter(Boolean).join(" · ") || "普通任务";
}

export function installTemplates({ api, newId, useTemplate }) {
  const mount = document.getElementById("templates-entry");
  const entry = mount.tagName === "BUTTON" ? mount : node("button", "secondary-button");
  if (entry !== mount) mount.append(entry);
  entry.type = "button";
  entry.textContent = "任务模板";
  entry.setAttribute("aria-haspopup", "dialog");
  entry.setAttribute("aria-controls", "templates-dialog");

  const dialog = node("dialog", "task-dialog templates-dialog");
  dialog.id = "templates-dialog";
  dialog.setAttribute("aria-labelledby", "templates-heading");
  dialog.innerHTML = `
    <div class="panel-heading templates-heading">
      <h2 id="templates-heading">任务模板</h2>
      <button type="button" class="text-button" id="templates-close">关闭</button>
    </div>
    <section id="templates-manager">
      <p class="templates-muted">选择一个模板填入新任务，可再修改内容和安排日期；保存任务前不会创建记录。</p>
      <div class="templates-tools">
        <button type="button" class="secondary-button" id="templates-create">从任务新建模板</button>
        <button type="button" class="text-button" id="templates-refresh" hidden>重新加载</button>
      </div>
      <p class="templates-muted" id="templates-source-empty" hidden>创建新模板需要来源任务，请先新建一项任务。</p>
      <p class="templates-muted" id="templates-empty" hidden></p>
      <ul class="templates-list" id="templates-active"></ul>
      <details class="templates-archive" id="templates-archive" hidden>
        <summary id="templates-archive-heading">已归档模板</summary>
        <ul class="templates-list" id="templates-archived"></ul>
      </details>
    </section>
    <form id="templates-form" hidden>
      <div class="field" id="templates-source-field">
        <label for="templates-source">来源任务</label>
        <select id="templates-source" required></select>
        <small>只保留任务名称、备注、清单、优先级、预计用时和检查步骤，不复制日期、目标、重复安排或完成记录。</small>
      </div>
      <div class="field">
        <label for="templates-name">模板名称</label>
        <input id="templates-name" type="text" maxlength="100" required autocomplete="off" placeholder="例如：课程复习">
      </div>
      <div class="templates-preview" id="templates-preview" hidden>
        <p id="templates-preview-title"></p>
        <span class="templates-muted" id="templates-preview-summary"></span>
      </div>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="templates-back">返回</button>
        <button type="submit" class="primary-button" id="templates-save">保存模板</button>
      </div>
    </form>
    <p class="templates-status" id="templates-status" role="status"></p>`;
  document.body.append(dialog);

  const byId = (key) => dialog.querySelector(`#templates-${key}`);
  const manager = byId("manager");
  const form = byId("form");
  const sourceSelect = byId("source");
  const nameInput = byId("name");
  const close = byId("close");
  const create = byId("create");
  const archive = byId("archive");
  const status = byId("status");
  let context = { user: null, visible: false, tasks: [] };
  let templates = null;
  let reading = null;
  let writing = null;
  let editor = null;
  let loadError = "";
  let listKey = null;
  let sourceKey = null;

  const canAct = () => Boolean(context.user && context.visible && dialog.open && !writing);

  function announce(message, error = false) {
    status.textContent = message;
    status.classList.toggle("templates-status-error", error);
  }

  function actionRow(template) {
    const item = node("li", "templates-row");
    const info = node("div", "templates-row-info");
    info.append(node("h3", "", template.name), node("p", "templates-muted", template.task.title),
      node("p", "templates-muted", templateSummary(template.task)));
    const actions = node("div", "templates-row-actions");
    function button(action, text, className, handler) {
      const control = node("button", className, text);
      control.type = "button";
      control.dataset.templateAction = action;
      control.dataset.templateId = template.id;
      control.setAttribute("aria-label", `${text}「${template.name}」`);
      control.addEventListener("click", handler);
      actions.append(control);
    }
    if (!template.archived) button("use", "使用", "secondary-button templates-use", () => {
      if (!canAct()) return;
      dialog.close();
      // The main editor will assign a new ID to the draft and each checklist item.
      useTemplate(snapshot(template.task));
    });
    button("rename", "重命名", "text-button", () => {
      if (canAct()) showEditor(template);
    });
    button(template.archived ? "restore" : "archive", template.archived ? "恢复" : "归档", "text-button", async () => {
      const changed = await persist(templatePath(template.id), "PATCH", { archived: !template.archived });
      if (changed && canAct()) {
        announce(template.archived ? "模板已恢复。" : "模板已归档。");
      }
    });
    item.append(info, actions);
    return item;
  }

  function paintList() {
    const active = (templates ?? []).filter((item) => !item.archived);
    const archived = (templates ?? []).filter((item) => item.archived);
    byId("source-empty").hidden = Boolean(context.tasks.length);
    byId("refresh").hidden = !loadError;
    byId("refresh").disabled = Boolean(reading || writing);
    const empty = byId("empty");
    empty.hidden = Boolean(active.length);
    empty.textContent = templates === null
      ? (loadError ? "暂时无法加载任务模板。" : "正在加载任务模板…")
      : archived.length ? "暂无在用模板，可恢复已归档模板或创建新模板。" : "暂无在用模板，可从已有任务创建。";
    create.disabled = !canAct() || !context.tasks.length;
    const key = JSON.stringify(templates);
    if (key !== listKey) {
      listKey = key;
      const focused = document.activeElement?.dataset;
      byId("active").replaceChildren(...active.map(actionRow));
      byId("archived").replaceChildren(...archived.map(actionRow));
      byId("archive-heading").textContent = `已归档模板（${archived.length}）`;
      archive.hidden = !archived.length;
      if (!archived.length) archive.open = false;
      if (focused?.templateAction && !editor && dialog.open) {
        const previous = [...dialog.querySelectorAll("[data-template-action]")].find(
          (button) => button.dataset.templateId === focused.templateId
            && button.dataset.templateAction === focused.templateAction,
        );
        const fallback = create.disabled ? close : create;
        (previous && (!previous.closest("details") || archive.open) ? previous : fallback).focus({ preventScroll: true });
      }
    }
    for (const button of dialog.querySelectorAll("[data-template-action]")) button.disabled = !canAct();
  }

  function paintSources() {
    if (!editor || editor.template) return;
    // Keep the selected snapshot even when syncing or removing its original task.
    const tasks = [...context.tasks].sort((a, b) =>
      String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")) || a.title.localeCompare(b.title));
    const key = JSON.stringify(tasks.map((task) => [task.id, task.title, task.list, task.completed, task.archived]));
    if (key !== sourceKey) {
      sourceKey = key;
      const options = [new Option("请选择来源任务", "")];
      for (const task of tasks) {
        const labels = [task.list, task.archived ? "已归档" : task.completed ? "已完成" : ""].filter(Boolean);
        options.push(new Option(labels.length ? `${task.title}（${labels.join(" · ")}）` : task.title, task.id));
      }
      if (editor.sourceId && !tasks.some(({ id }) => id === editor.sourceId)) {
        options.push(new Option(`${editor.task.title}（原任务已不可用，保留选中内容）`, editor.sourceId));
      }
      sourceSelect.replaceChildren(...options);
      sourceSelect.value = editor.sourceId ?? "";
    }
  }

  function paint() {
    mount.hidden = !context.user;
    entry.disabled = !context.user || !context.visible || Boolean(writing);
    if (!dialog.open) return;
    close.disabled = Boolean(writing);
    byId("back").disabled = nameInput.disabled = Boolean(writing);
    byId("save").disabled = Boolean(writing);
    sourceSelect.disabled = Boolean(writing) || Boolean(editor?.template);
    manager.hidden = Boolean(editor);
    form.hidden = !editor;
    if (editor) {
      byId("source-field").hidden = Boolean(editor.template);
      sourceSelect.required = !editor.template;
      paintSources();
      byId("preview").hidden = !editor.task;
      byId("preview-title").textContent = editor.task?.title ?? "";
      byId("preview-summary").textContent = editor.task ? templateSummary(editor.task) : "";
    } else {
      paintList();
    }
  }

  function replaceTemplate(template) {
    templates = [...(templates ?? []).filter(({ id }) => id !== template.id), template]
      .sort((a, b) => Number(a.archived) - Number(b.archived)
        || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async function refresh() {
    if (!context.user || !context.visible || !dialog.open || reading || writing) return;
    const ticket = {};
    reading = ticket;
    if (!editor && loadError && status.textContent === loadError) announce("");
    loadError = "";
    paint();
    try {
      const result = await api(templatesPath);
      if (reading !== ticket) return;
      templates = result.templates;
    } catch (error) {
      if (reading !== ticket) return;
      loadError = error.message || "暂时无法加载模板，请重试。";
      if (!editor && !status.textContent) announce(loadError, true);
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
    reading = null;
    announce("");
    paint();
    try {
      const { template } = await api(path, method, body);
      if (writing !== ticket) return null;
      replaceTemplate(template);
      return template;
    } catch (error) {
      if (writing === ticket) announce(error.message || "暂时无法保存，请重试。", true);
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
    sourceKey = null;
    byId("heading").textContent = "任务模板";
    announce(message);
    form.reset();
    paint();
    if (dialog.open) (create.disabled ? close : create).focus({ preventScroll: true });
  }

  function showEditor(template = null) {
    if (!canAct() || (!template && !context.tasks.length)) return;
    editor = { id: template?.id ?? newId(), template, task: template?.task ?? null, sourceId: null };
    sourceKey = null;
    nameInput.value = template?.name ?? "";
    nameInput.setCustomValidity("");
    byId("heading").textContent = template ? "重命名模板" : "新建任务模板";
    announce("");
    paint();
    (template ? nameInput : sourceSelect).focus();
  }

  entry.addEventListener("click", () => {
    if (!context.user || !context.visible || writing || dialog.open) return;
    dialog.showModal();
    if (editor) {
      paint();
      (editor.template || editor.task ? nameInput : sourceSelect).focus();
    } else showManager();
    void refresh();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (writing) event.preventDefault(); });
  byId("refresh").addEventListener("click", () => {
    announce("");
    void refresh();
  });
  create.addEventListener("click", () => showEditor());
  byId("back").addEventListener("click", () => { if (!writing) showManager(); });
  nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
  sourceSelect.addEventListener("change", () => {
    if (!editor || editor.template || writing) return;
    const task = context.tasks.find(({ id }) => id === sourceSelect.value);
    if (!task && sourceSelect.value === editor.sourceId) return;
    const previousTitle = editor.task?.title.slice(0, 100) ?? "";
    editor.sourceId = task?.id ?? null;
    editor.task = task ? snapshot(task) : null;
    if (!nameInput.value || nameInput.value === previousTitle) {
      nameInput.value = task?.title.slice(0, 100) ?? "";
      nameInput.setCustomValidity("");
    }
    paint();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editor || !canAct()) return;
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.setCustomValidity("请输入模板名称。");
      nameInput.reportValidity();
      return;
    }
    if (!editor.task) {
      announce("请先选择来源任务。", true);
      sourceSelect.focus();
      return;
    }
    const draft = editor;
    const result = draft.template
      ? await persist(templatePath(draft.id), "PATCH", { name })
      : await persist(templatesPath, "POST", { id: draft.id, name, task: draft.task });
    if (editor === draft && result) showManager(draft.template ? "模板已修改。" : "模板已创建。");
  });

  window.addEventListener("focus", () => { void refresh(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });

  return {
    setContext({ user, today, visible, tasks = [] }) {
      const changedAccount = context.user !== user;
      context = { user, today, visible, tasks: user ? tasks : [] };
      if (changedAccount) {
        reading = null;
        writing = null;
        editor = null;
        templates = null;
        listKey = null;
        sourceKey = null;
        loadError = "";
        form.reset();
        sourceSelect.replaceChildren();
        byId("active").replaceChildren();
        byId("archived").replaceChildren();
        byId("preview-title").textContent = "";
        byId("preview-summary").textContent = "";
        byId("heading").textContent = "任务模板";
        archive.open = false;
        announce("");
      }
      if ((changedAccount || !visible) && dialog.open) dialog.close();
      paint();
    },
  };
}
