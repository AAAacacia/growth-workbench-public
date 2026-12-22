const shortDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const goalsPath = "/api/goals";
const goalPath = (id) => `${goalsPath}/${encodeURIComponent(id)}`;

function node(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label !== undefined) element.textContent = label;
  return element;
}

function countProgress(tasks) {
  const counts = new Map();
  for (const task of tasks) {
    if (!task.goalId || (task.archived && !task.completed)) continue;
    const count = counts.get(task.goalId) ?? { total: 0, completed: 0 };
    count.total++;
    if (task.completed) count.completed++;
    counts.set(task.goalId, count);
  }
  return counts;
}

export function installGoals({ newId, save, viewTasks }) {
  const panel = document.getElementById("goals-panel");
  panel.innerHTML = `
    <details class="goals-disclosure">
      <summary class="goals-summary">
        <span class="goals-title">目标进度</span>
        <span id="goals-count"></span>
      </summary>
      <div class="goals-body">
        <button type="button" class="secondary-button" id="goals-create"
          aria-haspopup="dialog" aria-controls="goals-dialog">新建目标</button>
        <p class="goals-muted" id="goals-empty">暂无进行中的目标。在任务的「关联目标」中选择目标，即可汇总进度。</p>
        <ul class="goals-list" id="goals-active"></ul>
        <details class="goals-archive" id="goals-archive" hidden>
          <summary id="goals-archive-heading">已归档目标</summary>
          <ul class="goals-list" id="goals-archived"></ul>
        </details>
        <p class="goals-muted" id="goals-progress-note" hidden>归档的任务仅在已完成时计入进度。</p>
        <p class="goals-status" id="goals-status" role="status"></p>
      </div>
    </details>
    <dialog class="task-dialog goals-dialog" id="goals-dialog" aria-labelledby="goals-dialog-heading">
      <form>
        <h2 id="goals-dialog-heading"></h2>
        <div class="field">
          <label for="goals-name">目标名称</label>
          <input id="goals-name" type="text" maxlength="120" autocomplete="off" required autofocus>
        </div>
        <div class="field">
          <label for="goals-date">目标日期（可选）</label>
          <input id="goals-date" type="date" min="0001-01-01" max="9999-12-31">
        </div>
        <p class="form-message" id="goals-editor-message" role="alert"></p>
        <div class="dialog-actions">
          <button class="secondary-button" id="goals-cancel" type="button">取消</button>
          <button class="primary-button" id="goals-save" type="submit">保存目标</button>
        </div>
      </form>
    </dialog>`;

  const byId = (name) => panel.querySelector(`#goals-${name}`);
  const disclosure = panel.querySelector(".goals-disclosure");
  const archive = byId("archive");
  const create = byId("create");
  const dialog = byId("dialog");
  const titleInput = byId("name");
  const dateInput = byId("date");
  const editorMessage = byId("editor-message");
  const status = byId("status");
  let context = { user: null, visible: false, goals: [], tasks: [] };
  let editor = null;
  let pending = null;
  let renderedKey = null;

  const canAct = () => Boolean(context.user && context.visible && !pending);
  const actionButton = (id, action) => panel.querySelector(
    `[data-goal-id="${CSS.escape(id)}"][data-goal-action="${action}"]`,
  );

  function openEditor(goal) {
    if (!canAct() || dialog.open) return;
    editor = { id: goal?.id ?? newId(), goal };
    byId("dialog-heading").textContent = goal ? "编辑目标" : "新建目标";
    titleInput.value = goal?.title ?? "";
    titleInput.setCustomValidity("");
    dateInput.value = goal?.targetDate ?? "";
    editorMessage.textContent = "";
    status.textContent = "";
    dialog.showModal();
  }

  function taskRow(goal, count) {
    const item = node("li", "goals-row");
    const details = node("div", "goals-row-details");
    const title = node("h3", "", goal.title);
    details.append(title);
    if (goal.targetDate) {
      const date = new Date(`${goal.targetDate}T00:00:00Z`);
      const format = goal.targetDate.slice(0, 4) === context.today?.slice(0, 4) ? shortDate : fullDate;
      const time = node("time", "", format.format(date));
      time.dateTime = goal.targetDate;
      const dateLine = node("p", "goals-muted", "目标日期 ");
      dateLine.append(time);
      details.append(dateLine);
    }

    if (count?.total) {
      const label = `已完成 ${count.completed} / ${count.total} 项任务`;
      const progress = node("progress", "review-progress goals-progress");
      progress.max = count.total;
      progress.value = count.completed;
      progress.setAttribute("aria-label", `${goal.title} · ${label}`);
      details.append(node("p", "goals-muted goals-progress-label", label), progress);
    } else {
      details.append(node("p", "goals-muted", "暂无计入进度的任务"));
    }

    const actions = node("div", "goals-actions");
    function button(action, label, handler) {
      const control = node("button", "text-button", label);
      control.type = "button";
      control.dataset.goalId = goal.id;
      control.dataset.goalAction = action;
      control.setAttribute("aria-label", `${label}「${goal.title}」`);
      control.addEventListener("click", handler);
      actions.append(control);
    }
    button("tasks", "查看任务", () => {
      if (context.user && context.visible) viewTasks(goal.id);
    });
    button("edit", "编辑", () => openEditor(goal));
    const action = goal.archived ? "restore" : "archive";
    const label = goal.archived ? "恢复" : "归档";
    button(action, label, async () => {
      const result = await persist("PATCH", goalPath(goal.id), { archived: !goal.archived }, `目标已${label}。`, status);
      if (result && document.activeElement === document.body && context.visible) {
        const next = goal.archived && actionButton(goal.id, "archive");
        (next || create).focus();
      }
    });
    item.append(details, actions);
    return item;
  }

  function paint() {
    panel.hidden = !context.user;
    const counts = countProgress(context.tasks);
    const key = JSON.stringify([context.today, context.goals.map((goal) => [
      goal.id, goal.title, goal.targetDate, goal.archived, counts.get(goal.id),
    ])]);
    if (key !== renderedKey) {
      renderedKey = key;
      const focused = document.activeElement?.dataset;
      const active = [];
      const archived = [];
      for (const goal of context.goals) {
        (goal.archived ? archived : active).push(taskRow(goal, counts.get(goal.id)));
      }
      byId("active").replaceChildren(...active);
      byId("archived").replaceChildren(...archived);
      byId("count").textContent = active.length ? `${active.length} 个进行中` : "";
      byId("empty").hidden = Boolean(active.length);
      byId("archive-heading").textContent = `已归档目标（${archived.length}）`;
      archive.hidden = !archived.length;
      if (!archived.length) archive.open = false;
      byId("progress-note").hidden = !counts.size;
      if (focused?.goalAction && context.visible) {
        const control = actionButton(focused.goalId, focused.goalAction);
        if (control?.closest(".goals-archive") && !archive.open) create.focus();
        else (control ?? create).focus();
      }
    }
    create.disabled = !canAct();
    for (const button of panel.querySelectorAll("[data-goal-action]:not([data-goal-action=tasks])")) {
      button.disabled = !canAct();
    }
    titleInput.disabled = dateInput.disabled = byId("save").disabled = byId("cancel").disabled = Boolean(pending);
  }

  function announce(message, error = false) {
    status.textContent = message;
    status.classList.toggle("goals-status-error", error);
  }

  async function persist(method, path, body, notice, errorTarget) {
    if (!canAct()) return false;
    const operation = {};
    pending = operation;
    announce("");
    errorTarget.textContent = "";
    paint();
    try {
      const { goal } = await save(method, path, body);
      if (pending !== operation) return false;
      const current = context.goals.find(({ id }) => id === goal.id);
      if (!current) context.goals = [...context.goals, goal];
      else if (current.updatedAt <= goal.updatedAt) {
        context.goals = context.goals.map((entry) => entry.id === goal.id ? goal : entry);
      }
      announce(notice);
      return true;
    } catch (error) {
      if (pending === operation) {
        const message = error.message || "暂时无法更新目标，请重试。";
        if (errorTarget === status) announce(message, true);
        else errorTarget.textContent = message;
      }
      return false;
    } finally {
      if (pending === operation) {
        pending = null;
        paint();
      }
    }
  }

  create.addEventListener("click", () => openEditor());
  byId("cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open || !editor) return;
    const invoker = editor.goal && actionButton(editor.id, "edit");
    editor = null;
    if (context.visible && disclosure.open) (invoker || create).focus();
  });
  titleInput.addEventListener("input", () => titleInput.setCustomValidity(""));
  dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editor || !dialog.open || !canAct()) return;
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.setCustomValidity("请输入目标名称。");
      titleInput.reportValidity();
      return;
    }
    const draft = editor;
    const targetDate = dateInput.value || null;
    const original = draft.goal ?? context.goals.find(({ id }) => id === draft.id);
    let saved;
    if (original) {
      const fields = {};
      if (title !== original.title) fields.title = title;
      if (targetDate !== original.targetDate) fields.targetDate = targetDate;
      saved = !Object.keys(fields).length
        || await persist("PATCH", goalPath(draft.id), fields, "目标已保存。", editorMessage);
    } else {
      saved = await persist("POST", goalsPath, { id: draft.id, title, targetDate }, "目标已创建。", editorMessage);
    }
    if (saved && editor === draft && dialog.open) dialog.close();
  });

  return {
    setContext({ user, today, visible, goals = [], tasks = [] }) {
      if (context.user !== user) {
        pending = null;
        editor = null;
        titleInput.value = "";
        dateInput.value = "";
        editorMessage.textContent = "";
        disclosure.open = false;
        archive.open = false;
        announce("");
      } else if (!visible && dialog.open) {
        editor = null;
      }
      if (!editor && dialog.open) dialog.close();
      context = { user, today, visible, goals: user ? goals : [], tasks: user ? tasks : [] };
      paint();
    },
  };
}
