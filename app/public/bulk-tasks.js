const MAX_SELECTION = 16;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, style = "secondary-button") {
  const node = element("button", style, label);
  node.type = "button";
  return node;
}

function eligible(task) {
  return !task.completed && !task.archived;
}

function nextDay(today) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function installBulkTasks({ newId, getToday, applyBatch, undoBatch, rerender }) {
  const panel = document.getElementById("bulk-tasks");
  const clear = document.getElementById("catalog-clear");
  const toolbarActions = element("div", "bulk-catalog-actions");
  const toggle = button("批量改期", "text-button");
  toggle.setAttribute("aria-controls", "bulk-task-form");
  clear.before(toolbarActions);
  toolbarActions.append(clear, toggle);

  const form = element("form", "bulk-task-form");
  form.id = "bulk-task-form";
  form.setAttribute("aria-label", "批量改期");
  const count = element("p", "bulk-task-count");
  count.setAttribute("role", "status");
  const controls = element("div", "bulk-task-controls");
  const shortcuts = element("div", "bulk-task-shortcuts");
  shortcuts.setAttribute("role", "group");
  shortcuts.setAttribute("aria-label", "常用计划日期");
  const todayButton = button("今天");
  const tomorrowButton = button("明天");
  const inboxButton = button("待安排");
  shortcuts.append(todayButton, tomorrowButton, inboxButton);
  const dateField = element("label", "bulk-task-date", "计划日期");
  const date = element("input");
  date.type = "date";
  date.min = "0001-01-01";
  date.max = "9999-12-31";
  dateField.append(date);
  const apply = button("应用改期", "primary-button");
  apply.type = "submit";
  controls.append(shortcuts, dateField, apply);
  const notice = element("p", "bulk-task-notice");
  notice.setAttribute("role", "status");
  notice.tabIndex = -1;
  form.append(count, controls, notice);

  const result = element("div", "bulk-task-result");
  const resultText = element("p");
  resultText.setAttribute("role", "status");
  resultText.tabIndex = -1;
  const undo = button("撤销这次改期", "text-button");
  result.append(resultText, undo);
  panel.append(form, result);

  const selected = new Map();
  const checkboxes = new Map();
  let visible = new Map();
  let active = false;
  let busy = false;
  let generation = 0;
  let plannedDate;
  let noticeText = "";
  let noticeError = false;
  let attempt = null;
  let lastApplied = null;

  function changedTasks() {
    return [...selected.values()].filter((task) => task.plannedDate !== plannedDate);
  }

  function hiddenAttempt() {
    return attempt?.entries.some(({ id }) => !visible.has(id));
  }

  function update() {
    const editingLocked = busy || Boolean(attempt);
    const applicable = plannedDate !== undefined && changedTasks().length;
    const today = getToday();
    form.hidden = !active;
    toggle.hidden = !active && !visible.size;
    toggle.textContent = active ? "退出批量改期" : "批量改期";
    toggle.setAttribute("aria-expanded", String(active));
    toggle.disabled = busy;
    const countLabel = !visible.size && !attempt ? "当前没有可改期的任务。" : `已选 ${selected.size} 项（每次最多 ${MAX_SELECTION} 项）`;
    if (count.textContent !== countLabel) count.textContent = countLabel;
    date.disabled = editingLocked;
    for (const [shortcut, target] of [[todayButton, today], [tomorrowButton, nextDay(today)], [inboxButton, null]]) {
      shortcut.disabled = editingLocked;
      shortcut.setAttribute("aria-pressed", String(plannedDate === target));
    }
    apply.disabled = busy || (attempt ? hiddenAttempt() : !applicable);
    apply.textContent = busy && attempt ? "正在改期…" : attempt ? "重试这次改期" : "应用改期";
    const details = !busy && hiddenAttempt()
      ? `结果尚未确认。请调整筛选，显示上次提交的全部 ${attempt.entries.length} 项任务后再重试。`
      : noticeText || (plannedDate !== undefined && selected.size && !applicable ? "已选任务已在所选日期或范围内。" : "");
    if (notice.textContent !== details) notice.textContent = details;
    notice.hidden = !details;
    notice.dataset.state = noticeError ? "error" : "info";
    undo.hidden = !lastApplied;
    undo.disabled = busy || Boolean(attempt);
    undo.textContent = busy && !attempt ? "正在撤销…" : "撤销这次改期";
    for (const [id, input] of checkboxes) {
      input.checked = selected.has(id);
      input.disabled = editingLocked || (!input.checked && selected.size >= MAX_SELECTION);
    }
  }

  function clearDraft() {
    active = false;
    selected.clear();
    plannedDate = undefined;
    date.value = "";
    noticeText = "";
    noticeError = false;
    attempt = null;
  }

  function showResult(text, error = false) {
    resultText.textContent = text;
    result.hidden = !text;
    result.dataset.state = error ? "error" : "success";
  }

  function reset() {
    generation++;
    busy = false;
    lastApplied = null;
    checkboxes.clear();
    visible.clear();
    clearDraft();
    showResult("");
    update();
  }

  function renderVisible(tasks) {
    visible = new Map(tasks.filter(eligible).map((task) => [task.id, task]));
    checkboxes.clear();
    if (!attempt) {
      let removed = false;
      for (const [id, task] of selected) {
        if (visible.get(id)?.updatedAt === task.updatedAt) continue;
        selected.delete(id);
        removed = true;
      }
      if (removed) {
        noticeText = "筛选结果或任务有变化，已取消选择受影响的任务。";
        noticeError = false;
      }
    }
    update();
  }

  function checkbox(task) {
    if (!eligible(task)) return null;
    const input = element("input", "task-checkbox bulk-task-checkbox");
    input.type = "checkbox";
    input.setAttribute("aria-label", `选择改期：${task.title}`);
    input.checked = selected.has(task.id);
    input.disabled = busy || Boolean(attempt) || (!input.checked && selected.size >= MAX_SELECTION);
    input.addEventListener("change", () => {
      if (!busy && !attempt && active && visible.get(task.id) === task) {
        if (!input.checked) selected.delete(task.id);
        else if (selected.size < MAX_SELECTION) selected.set(task.id, task);
        noticeText = "";
        noticeError = false;
      }
      update();
    });
    checkboxes.set(task.id, input);
    return input;
  }

  function setDate(target, updateField = true) {
    if (busy || attempt) return;
    plannedDate = target;
    if (updateField) date.value = target ?? "";
    noticeText = "";
    noticeError = false;
    update();
  }

  toggle.addEventListener("click", () => {
    if (busy) return;
    if (active) clearDraft();
    else active = true;
    rerender();
    if (active) checkboxes.values().next().value?.focus();
  });
  todayButton.addEventListener("click", () => setDate(getToday()));
  tomorrowButton.addEventListener("click", () => setDate(nextDay(getToday())));
  inboxButton.addEventListener("click", () => setDate(null));
  date.addEventListener("input", () => setDate(date.validity.valid && date.value ? date.value : undefined, false));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!active || busy || hiddenAttempt()) return;
    if (!attempt) {
      if (plannedDate === undefined) return;
      const entries = changedTasks().map(({ id, updatedAt }) => ({ type: "reschedule", id, plannedDate, expectedUpdatedAt: updatedAt }));
      if (!entries.length) return;
      attempt = { id: newId(), entries };
    }

    const version = generation;
    const batch = attempt;
    busy = true;
    noticeText = "";
    noticeError = false;
    update();
    try {
      await applyBatch(batch);
      if (version !== generation) return;
      lastApplied = batch.id;
      const [first] = batch.entries;
      showResult(first.plannedDate
        ? `已将 ${batch.entries.length} 项任务的计划日期改为 ${first.plannedDate}。`
        : `已将 ${batch.entries.length} 项任务移至待安排。`);
      clearDraft();
      resultText.focus();
    } catch (error) {
      if (version !== generation) return;
      noticeError = true;
      if (error.status === 409) {
        selected.clear();
        noticeText = "任务已变动，正在同步。请核对后重新勾选任务。";
      } else if (error.status >= 400 && error.status < 500) {
        noticeText = error.message || "改期未成功，请检查后重试。";
      } else {
        noticeText = "结果尚未确认。重试会使用同一批任务和日期。";
      }
      if (error.status >= 400 && error.status < 500) attempt = null;
    } finally {
      if (version === generation) {
        busy = false;
        rerender();
        if (active && !notice.hidden) notice.focus();
      }
    }
  });

  undo.addEventListener("click", async () => {
    if (!lastApplied || busy || attempt) return;
    const version = generation;
    busy = true;
    update();
    try {
      await undoBatch(lastApplied);
      if (version !== generation) return;
      lastApplied = null;
      showResult("已撤销这次改期。");
    } catch (error) {
      if (version !== generation) return;
      if ([404, 409].includes(error.status)) lastApplied = null;
      showResult(error.status === 409 ? "这批任务中有项目已被修改，整批无法撤销。"
        : error.message || "撤销时遇到问题，请重试。", true);
    } finally {
      if (version === generation) {
        busy = false;
        update();
        resultText.focus();
      }
    }
  });

  reset();
  return { get active() { return active; }, reset, renderVisible, checkbox };
}
