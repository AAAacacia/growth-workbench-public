const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const everyDay = [1, 2, 3, 4, 5, 6, 7];
const workdays = [1, 2, 3, 4, 5];
const habitPath = (id) => `/api/habits/${id}`;

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

function action(className, label, key, run, busy) {
  const button = element("button", className, label);
  button.type = "button";
  button.dataset.habitAction = key;
  button.setAttribute("aria-disabled", String(busy));
  button.addEventListener("click", run);
  return button;
}

function replaceRows(list, rows, fallback) {
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.habitAction : null;
  list.replaceChildren(...rows);
  if (focused) {
    const restored = [...list.querySelectorAll("[data-habit-action]")].find((button) => button.dataset.habitAction === focused);
    (restored ?? fallback).focus({ preventScroll: true });
  }
}

function recentDates(today) {
  const end = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() + index - 6);
    return date.toISOString().slice(0, 10);
  });
}

function history(dates, marks) {
  const row = element("div", "habit-history");
  const days = element("span", "habit-history-days");
  const descriptions = dates.map((date) => `${date} ${marks.has(date) ? "已打卡" : "无打卡记录"}`);
  days.setAttribute("role", "img");
  days.setAttribute("aria-label", descriptions.join("，"));
  dates.forEach((date, index) => {
    const day = element("span", "habit-history-day", Number(date.slice(-2)));
    day.dataset.checked = String(marks.has(date));
    day.title = descriptions[index];
    days.append(day);
  });
  row.append(days, element("span", "habit-history-count", `近 7 天 ${marks.size} 次`));
  return row;
}

function scheduleLabel(days) {
  if (days.length === 7) return "每天";
  if (days.join() === workdays.join()) return "工作日";
  return days.map((day) => weekdays[day - 1]).join("、");
}

export function installHabits({ api, newId }) {
  const panel = document.getElementById("habits-panel");
  panel.setAttribute("aria-labelledby", "habits-title");
  panel.innerHTML = `
    <div class="panel-heading"><h2 id="habits-title">习惯打卡</h2>
      <button class="text-button" type="button" data-manage aria-haspopup="dialog" aria-controls="habits-dialog">管理</button>
    </div>
    <p class="habit-today-summary" data-summary role="status"></p>
    <ul class="habit-rows" data-today-list></ul>
    <p class="form-message" data-card-message role="status"></p>
    <dialog class="task-dialog habits-dialog" id="habits-dialog" aria-labelledby="habits-dialog-title">
      <div class="panel-heading"><h2 id="habits-dialog-title">管理习惯</h2>
        <button class="text-button" data-close type="button">关闭</button>
      </div>
      <div data-manager>
        <button class="secondary-button" type="button" data-new>新建习惯</button>
        <ul class="habit-rows habit-manager-rows" data-manager-list></ul>
      </div>
      <form class="habit-form" data-editor hidden>
        <div class="field"><label for="habit-name">习惯名称</label>
          <input id="habit-name" name="title" type="text" required maxlength="100" placeholder="例如：阅读 20 分钟">
        </div>
        <fieldset class="habit-repeat">
          <legend>重复日</legend>
          <div class="habit-presets">
            <button class="text-button" type="button" data-daily>每天</button>
            <button class="text-button" type="button" data-workdays>工作日</button>
          </div>
          <div class="habit-days" data-days></div>
        </fieldset>
        <div class="dialog-actions">
          <button class="secondary-button" type="button" data-editor-back>返回</button>
          <button class="primary-button" type="submit" data-save>保存</button>
        </div>
      </form>
      <p class="form-message" data-dialog-message role="status"></p>
    </dialog>`;

  const select = (selector) => panel.querySelector(selector);
  const manage = select("[data-manage]");
  const summary = select("[data-summary]");
  const todayList = select("[data-today-list]");
  const cardMessage = select("[data-card-message]");
  const dialog = select("dialog");
  const dialogTitle = select("#habits-dialog-title");
  const dialogMessage = select("[data-dialog-message]");
  const manager = select("[data-manager]");
  const managerList = select("[data-manager-list]");
  const create = select("[data-new]");
  const form = select("[data-editor]");
  const titleInput = select("#habit-name");
  const repeat = select(".habit-repeat");
  const formBack = select("[data-editor-back]");
  const formSave = select("[data-save]");
  const close = select("[data-close]");
  const dayInputs = weekdays.map((label) => {
    const choice = element("label", "habit-day-choice");
    const input = element("input");
    input.type = "checkbox";
    choice.append(input, element("span", "", label));
    select("[data-days]").append(choice);
    return input;
  });

  let user = null;
  let today = null;
  let visible = false;
  let snapshot = null;
  let reading = null;
  let writing = null;
  let editor = null;
  let loadError = "";
  let checkError = "";

  function render() {
    const habits = snapshot?.habits ?? [];
    const todayWeekday = today ? (new Date(`${today}T00:00:00Z`).getUTCDay() || 7) : null;
    const dates = today ? recentDates(today) : [];
    const marksByHabit = new Map();
    for (const { habitId, date } of snapshot?.marks ?? []) {
      if (!marksByHabit.has(habitId)) marksByHabit.set(habitId, new Set());
      marksByHabit.get(habitId).add(date);
    }
    const scheduled = habits.filter((habit) => !habit.archived && habit.days.includes(todayWeekday));
    const checked = scheduled.filter((habit) => marksByHabit.get(habit.id)?.has(today)).length;
    manage.textContent = snapshot && !habits.length ? "新建" : "管理";
    const summaryText = !snapshot ? (loadError ? "暂时无法加载习惯" : "正在加载习惯…")
      : scheduled.length ? `今天 ${checked}/${scheduled.length} 项已打卡`
      : habits.some((habit) => !habit.archived) ? "今天没有安排打卡。" : "还没有在用的习惯。";
    if (summary.textContent !== summaryText) summary.textContent = summaryText;
    const brief = document.getElementById("habits-brief");
    brief.textContent = loadError ? "读取失败" : !snapshot ? "—" : scheduled.length ? `${checked}/${scheduled.length} 已打卡` : "暂无安排";
    const cardError = checkError || loadError;
    if (cardMessage.textContent !== cardError) cardMessage.textContent = cardError;

    replaceRows(todayList, scheduled.map((habit) => {
      const marks = marksByHabit.get(habit.id) ?? new Set();
      const pressed = marks.has(today);
      const button = action("secondary-button habit-check", pressed ? "✓ 已打卡" : "打卡", habit.id,
        () => void toggle(habit, !pressed), Boolean(writing));
      button.setAttribute("aria-label", `${habit.title}，今日打卡`);
      button.setAttribute("aria-pressed", String(pressed));
      const item = element("li", "habit-row");
      const main = element("div", "habit-row-main");
      main.append(element("span", "habit-name", habit.title), history(dates, marks));
      item.append(main, button);
      return item;
    }), manage);

    close.disabled = Boolean(writing);
    create.disabled = Boolean(writing);
    formBack.disabled = Boolean(writing);
    formSave.disabled = Boolean(writing);
    titleInput.disabled = Boolean(writing);
    repeat.disabled = Boolean(writing);
    if (!dialog.open || editor) return;
    replaceRows(managerList, habits.map((habit) => {
      const row = element("li", "habit-manager-row");
      const main = element("div", "habit-row-main");
      main.append(element("span", "habit-name", habit.title),
        element("span", "habit-schedule", `${habit.archived ? "已归档 · " : ""}${scheduleLabel(habit.days)}`),
        history(dates, marksByHabit.get(habit.id) ?? new Set()));
      const controls = element("div", "habit-manager-controls");
      if (!habit.archived) controls.append(action("text-button", "编辑", `edit-${habit.id}`,
        () => { if (!writing) showEditor(habit); }, Boolean(writing)));
      controls.append(action("text-button", habit.archived ? "恢复" : "归档", `archive-${habit.id}`,
        () => void archive(habit), Boolean(writing)));
      row.append(main, controls);
      return row;
    }), create);
  }

  async function refresh() {
    if (!user || !today || !visible || document.hidden || reading || writing) return;
    const day = today;
    const ticket = {};
    reading = ticket;
    try {
      const result = await api(`/api/habits?date=${day}`);
      if (reading !== ticket) return;
      if (loadError || JSON.stringify(result) !== JSON.stringify(snapshot)) {
        snapshot = result;
        loadError = "";
        render();
      }
    } catch (error) {
      if (reading !== ticket || loadError === error.message) return;
      loadError = error.message;
      render();
    } finally {
      if (reading === ticket) reading = null;
    }
  }

  async function write(path, method, body, target, apply) {
    if (!user || writing) return false;
    const ticket = {};
    writing = ticket;
    reading = null;
    if (target === cardMessage) checkError = "";
    else target.textContent = "";
    render();
    try {
      const result = await api(path, method, body);
      if (writing !== ticket) return false;
      apply(result);
      return true;
    } catch (error) {
      if (writing !== ticket) return false;
      if (target === cardMessage) checkError = error.message;
      else target.textContent = error.message;
      return false;
    } finally {
      if (writing === ticket) {
        writing = null;
        render();
        void refresh();
      }
    }
  }

  function toggle(habit, checked) {
    const date = today;
    return write(`${habitPath(habit.id)}/check`, "PUT", { date, checked }, cardMessage, (result) => {
      if (!snapshot || date !== today) return;
      const marks = snapshot.marks.filter((mark) => mark.habitId !== habit.id || mark.date !== date);
      if (result.checked) marks.push({ habitId: habit.id, date });
      snapshot = { ...snapshot, marks };
    });
  }

  function replaceHabit(habit) {
    if (!snapshot) return;
    const hasHabit = snapshot.habits.some(({ id }) => id === habit.id);
    snapshot = { ...snapshot, habits: hasHabit
      ? snapshot.habits.map((entry) => entry.id === habit.id ? habit : entry)
      : [...snapshot.habits, habit] };
  }

  function archive(habit) {
    return write(habitPath(habit.id), "PATCH", { archived: !habit.archived }, dialogMessage,
      (result) => replaceHabit(result.habit));
  }

  function selectDays(days) {
    dayInputs.forEach((input, index) => { input.checked = days.includes(index + 1); });
  }

  function showEditor(habit = null) {
    editor = { habit, id: habit?.id ?? newId() };
    dialogTitle.textContent = habit ? "编辑习惯" : "新建习惯";
    dialogMessage.textContent = "";
    form.hidden = false;
    manager.hidden = true;
    titleInput.value = habit?.title ?? "";
    selectDays(habit?.days ?? everyDay);
    titleInput.focus();
  }

  function showManager() {
    editor = null;
    dialogTitle.textContent = "管理习惯";
    dialogMessage.textContent = "";
    form.hidden = true;
    manager.hidden = false;
    render();
    (create.disabled ? dialog : create).focus();
  }

  manage.addEventListener("click", () => {
    if (writing || dialog.open) return;
    dialog.showModal();
    showManager();
    if (snapshot && !snapshot.habits.length) showEditor();
  });
  create.addEventListener("click", () => showEditor());
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (writing) event.preventDefault(); });
  formBack.addEventListener("click", showManager);
  select("[data-daily]").addEventListener("click", () => selectDays(everyDay));
  select("[data-workdays]").addEventListener("click", () => selectDays(workdays));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editor || writing) return;
    const title = titleInput.value.trim();
    const days = everyDay.filter((day) => dayInputs[day - 1].checked);
    if (!title || !days.length) {
      dialogMessage.textContent = title ? "请至少选择一天。" : "请填写习惯名称。";
      (title ? dayInputs[0] : titleInput).focus();
      return;
    }
    const { habit, id } = editor;
    const changes = habit ? {
      ...(title !== habit.title && { title }),
      ...(days.join() !== habit.days.join() && { days }),
    } : { id, title, days };
    if (!Object.keys(changes).length) {
      showManager();
      return;
    }
    const saved = await write(habit ? habitPath(id) : "/api/habits", habit ? "PATCH" : "POST", changes, dialogMessage, (result) => {
      replaceHabit(result.habit);
      showManager();
    });
    if (saved && dialog.open && !editor) create.focus();
  });

  document.addEventListener("visibilitychange", () => void refresh());
  window.addEventListener("focus", () => void refresh());
  window.setInterval(() => void refresh(), 5000);

  return {
    setContext(context) {
      if (context.user === user && context.today === today && context.visible === visible) return;
      if (context.user !== user) {
        writing = null;
        editor = null;
        dialog.close();
        dialogMessage.textContent = "";
        form.reset();
        managerList.replaceChildren();
      }
      if (context.user !== user || context.today !== today) {
        reading = null;
        snapshot = null;
        loadError = "";
        checkError = "";
      }
      ({ user, today, visible } = context);
      panel.hidden = !user;
      render();
      void refresh();
    },
  };
}
