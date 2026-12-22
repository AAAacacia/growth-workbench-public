const columns = [
  { id: "attention", label: "需要处理", description: "计划已过期，或已到期且未排在今天。", empty: "暂时没有需要处理的任务。" },
  { id: "today", label: "今天", description: "已安排到今天的任务。", empty: "今天还没有安排。" },
  { id: "upcoming", label: "接下来", description: "已安排在未来日期的任务。", empty: "还没有未来的安排。" },
  { id: "inbox", label: "待安排", description: "尚未指定计划日期的任务。", empty: "没有等待安排的任务。" },
  { id: "completed", label: "已完成", description: "已经完成的任务。", empty: "没有已完成的任务。" },
  { id: "archived", label: "已归档", description: "已从日常任务中归档。", empty: "没有归档任务。" },
];

export function taskBoardGroup(task, today) {
  if (task.archived) return "archived";
  if (task.completed) return "completed";
  if (task.plannedDate === today) return "today";
  // Match the Today page's needsAttention predicate, even if a task also
  // matches the catalog's inbox or upcoming filter.
  if ((task.plannedDate && task.plannedDate < today) || (task.dueDate && task.dueDate <= today)) return "attention";
  return task.plannedDate ? "upcoming" : "inbox";
}

// The caller has already applied catalog filters and sort order. Never
// reorder, discard, duplicate or mutate any task while grouping.
export function groupTaskBoard(tasks, today, scope = "open") {
  const groups = columns.map((column) => ({ ...column, tasks: [] }));
  const byId = new Map(groups.map((group) => [group.id, group.tasks]));
  for (const task of tasks) byId.get(taskBoardGroup(task, today)).push(task);
  const showOpenColumns = scope === "open" || scope === "all" && groups.slice(0, 4).some((group) => group.tasks.length);
  return groups.filter((group, index) => group.tasks.length || index < 4 && showOpenColumns);
}

// Calendar arithmetic independent of the computer's time zone and DST.
export function boardTomorrow(today) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function action(label, type, title, className = "task-board-action") {
  const button = node("button", className, label);
  button.type = "button";
  button.dataset.action = type;
  button.setAttribute("aria-label", title);
  return button;
}

function dateLabel(day, today) {
  const [year, month, date] = day.split("-");
  return (year === today.slice(0, 4) ? "" : year + "年") + Number(month) + "月" + Number(date) + "日";
}

const priorities = { high: "高优先级", medium: "中优先级", normal: "普通" };
const moveLabels = { today: "计划到今天", tomorrow: "计划到明天", inbox: "取消计划" };

export function installTaskBoard({ openTask, moveTask, toggleTask, focusTask }) {
  const root = document.getElementById("catalog-board");
  root.setAttribute("role", "region");
  root.tabIndex = -1;
  const help = node("p", "task-board-help", "快捷改期会保留原截止时间。已到期的任务改期后，仍可能归入「需要处理」。");
  const status = node("p", "task-board-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-atomic", "true");
  const pending = new Map();
  let working = new Set();
  let taskMap = new Map();
  let currentDay = "";
  let visible = false;
  let visibilityVersion = 0;

  function notice(message, error = false) {
    status.textContent = message;
    status.dataset.state = error ? "error" : "success";
  }

  function busy(id) {
    return pending.has(id) || working.has(id);
  }

  function syncBusy(card, id) {
    const disabled = busy(id);
    card.setAttribute("aria-busy", String(disabled));
    for (const button of card.querySelectorAll("button[data-action]")) {
      // aria-disabled preserves the focused control during writes; delegated
      // handling below also guards against repeated activation.
      if (disabled) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    }
  }

  function taskCard(task, today, tomorrow) {
    const card = node("li", "task-board-card");
    card.dataset.taskId = task.id;
    if (task.completed) card.classList.add("is-completed");
    if (task.archived) card.classList.add("is-archived");
    const header = node("div", "task-board-card-header");
    if (!task.archived && typeof toggleTask === "function") {
      const label = task.completed ? "撤销完成" : "完成";
      const check = action("", "toggle", label + "：" + task.title, "task-board-toggle");
      check.title = label;
      const tick = node("span", "task-board-tick");
      tick.setAttribute("aria-hidden", "true");
      check.append(tick);
      header.append(check);
    }
    const heading = node("h4", "task-board-card-heading");
    const title = action(task.title, "open", "编辑：" + task.title, "task-board-card-title");
    heading.append(title);
    header.append(heading);
    if (!task.archived && !task.completed && typeof focusTask === "function") {
      header.append(action("专注", "focus", "专注：" + task.title, "task-board-focus"));
    }
    card.append(header);

    const labels = node("div", "task-board-labels");
    const priority = Object.hasOwn(priorities, task.priority) ? task.priority : "normal";
    if (priority !== "normal") labels.append(node("span", "task-tag priority-" + priority, priorities[priority]));
    if (task.list) labels.append(node("span", "task-tag", task.list));
    if (task.goalTitle) labels.append(node("span", "task-tag task-goal", "目标 · " + task.goalTitle));
    if (labels.childElementCount) card.append(labels);

    const meta = node("div", "task-board-meta");
    if (task.plannedDate) meta.append(node("span", "", "计划 " + dateLabel(task.plannedDate, today)));
    if (task.dueDate) {
      const deadline = node("span", "", "截止 " + dateLabel(task.dueDate, today) + (task.dueTime ? " " + task.dueTime : ""));
      if (!task.completed && !task.archived && task.dueDate <= today) deadline.dataset.due = task.dueDate < today ? "overdue" : "today";
      meta.append(deadline);
    }
    if (task.estimateMinutes) meta.append(node("span", "", `预计 ${task.estimateMinutes} 分钟`));
    if (meta.childElementCount) card.append(meta);

    if (task.checklist?.length) {
      const done = task.checklist.filter(({ completed }) => completed).length;
      const steps = node("div", "task-board-steps");
      const progress = node("progress", "task-board-progress");
      progress.max = task.checklist.length;
      progress.value = done;
      progress.setAttribute("aria-label", "子任务完成进度");
      steps.append(node("span", "", `子任务 ${done}/${task.checklist.length}`), progress);
      card.append(steps);
    }

    if (!task.archived && !task.completed && typeof moveTask === "function") {
      const controls = node("div", "task-board-actions");
      const candidates = [["today", today], ["tomorrow", tomorrow], ["inbox", null]];
      for (const [type, day] of candidates) {
        if ((task.plannedDate || null) === day) continue;
        const label = moveLabels[type];
        controls.append(action(label, type, label + "：" + task.title));
      }
      if (controls.childElementCount) card.append(controls);
    }
    syncBusy(card, task.id);
    return card;
  }

  function lane(group, today, tomorrow) {
    const section = node("section", "task-board-column");
    section.dataset.group = group.id;
    const header = node("div", "task-board-column-header");
    const heading = node("h3", "task-board-column-title", group.label);
    heading.id = "task-board-heading-" + group.id;
    section.setAttribute("aria-labelledby", heading.id);
    header.append(heading, node("span", "task-board-count", group.tasks.length + " 项"));
    section.append(header, node("p", "task-board-column-description", group.description));
    if (group.tasks.length) {
      const list = node("ul", "task-board-cards");
      list.append(...group.tasks.map((task) => taskCard(task, today, tomorrow)));
      section.append(list);
    } else section.append(node("p", "task-board-empty", group.empty));
    return section;
  }

  function findCard(id) {
    return [...root.querySelectorAll(".task-board-card")].find((card) => card.dataset.taskId === id);
  }

  function restoreFocus(previous) {
    if (!previous || !visible) return;
    const card = findCard(previous.id);
    const buttons = card ? [...card.querySelectorAll("button[data-action]")] : [];
    const target = buttons.find((button) => button.dataset.action === previous.action)
      || buttons.find((button) => button.dataset.action === "open") || root;
    // Keep keyboard focus visible when the operation moves a card to a
    // different lane, without abruptly scrolling a mouse/touch user away.
    target.focus({ preventScroll: !previous.keyboard });
  }

  function render({ tasks = [], today, visible: show, working: activeWrites = new Set(), scope = "open" }) {
    const focused = document.activeElement;
    const previous = root.contains(focused) && focused?.dataset.action
      ? { id: focused.closest(".task-board-card")?.dataset.taskId, action: focused.dataset.action, keyboard: focused.matches(":focus-visible") }
      : null;
    if (visible !== Boolean(show)) visibilityVersion++;
    visible = Boolean(show);
    root.hidden = !visible;
    if (!visible) {
      taskMap = new Map();
      working = new Set();
      root.replaceChildren();
      notice("");
      return;
    }
    working = activeWrites;
    currentDay = today;
    taskMap = new Map(tasks.map((task) => [task.id, task]));
    const grid = node("div", "task-board-grid");
    const groups = groupTaskBoard(tasks, today, scope);
    const tomorrow = boardTomorrow(today);
    grid.append(...groups.map((group) => lane(group, today, tomorrow)));
    if (!groups.length) grid.append(node("p", "task-board-no-matches", "没有符合当前筛选的任务。"));
    root.replaceChildren(help, status, grid);
    restoreFocus(previous);
  }

  async function invoke(task, type) {
    const { id, title } = task;
    const token = Symbol();
    const version = visibilityVersion;
    pending.set(id, token);
    const currentCard = findCard(id);
    if (currentCard) syncBusy(currentCard, id);
    notice("");
    let saved = false;
    let confirmation = "";
    try {
      if (type === "toggle") {
        const completed = !task.completed;
        saved = await toggleTask(id, completed);
        // The shared completion notice already provides feedback and undo.
        confirmation = completed ? "" : `「${title}」已恢复为未完成。`;
      } else {
        const plannedDate = type === "today" ? currentDay : type === "tomorrow" ? boardTomorrow(currentDay) : null;
        saved = await moveTask(id, plannedDate, task.updatedAt);
        confirmation = `「${title}」${type === "today" ? "已安排到今天。" : type === "tomorrow" ? "已安排到明天。" : "已取消计划日期。"}`;
      }
    } catch {
      // The integration normally reports the detailed error through the
      // workspace status. Still recover the board's controls if it rejects.
    } finally {
      if (pending.get(id) === token) pending.delete(id);
      if (visible) {
        const card = findCard(id);
        if (card) syncBusy(card, id);
        if (visibilityVersion === version) notice(saved ? confirmation : "操作未确认，请检查同步提示后重试。", !saved);
      }
    }
  }

  root.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    const card = button?.closest(".task-board-card");
    if (!visible || !card || !root.contains(card)) return;
    const task = taskMap.get(card.dataset.taskId);
    if (!task || busy(task.id)) return;
    const type = button.dataset.action;
    if (type === "open") openTask(task.id);
    else if (type === "focus" && !task.archived && !task.completed && typeof focusTask === "function") focusTask(task.id);
    else if (type === "toggle" && !task.archived && typeof toggleTask === "function") void invoke(task, type);
    else if (Object.hasOwn(moveLabels, type) && !task.archived && !task.completed && typeof moveTask === "function") void invoke(task, type);
  });

  return { render };
}
