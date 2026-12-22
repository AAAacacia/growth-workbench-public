const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const numberFormat = new Intl.NumberFormat("zh-CN");
const svgNamespace = "http://www.w3.org/2000/svg";

function localDay(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
}

function offsetDay(key, offset) {
  const date = new Date(`${key}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return localDay(date);
}

function validMinutes(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function analyzeGrowthTrends(tasks, records, today, length = 7, taskDays = []) {
  const interval = length === 30 ? 30 : 7;
  const days = Array.from({ length: interval }, (_, index) => ({
    day: offsetDay(today, index - interval + 1), completed: 0, taskSessions: 0,
    taskMinutes: 0, freeMinutes: 0, focusRecords: 0,
  }));
  const byDay = new Map(days.map((day) => [day.day, day]));

  // Completion and effort are independent events. The editable actualMinutes total
  // already includes linked sessions and does not carry a calendar date.
  for (const task of tasks) {
    if (!task?.completed || !task.completedAt) continue;
    const completed = new Date(task.completedAt);
    if (!Number.isFinite(completed.getTime())) continue;
    const day = byDay.get(localDay(completed));
    if (!day) continue;
    day.completed += 1;
  }

  for (const record of taskDays) {
    const day = byDay.get(record?.date);
    if (!day || !validMinutes(record.minutes) || !Number.isSafeInteger(record.count) || record.count < 1) continue;
    day.taskMinutes += record.minutes;
    day.taskSessions += record.count;
  }

  // Standalone focus records have their own local calendar date and no task association.
  for (const record of records ?? []) {
    const day = byDay.get(record?.date);
    if (!day || !validMinutes(record.minutes)) continue;
    day.freeMinutes += record.minutes;
    day.focusRecords += 1;
  }

  const totals = { completed: 0, taskSessions: 0, taskMinutes: 0, freeMinutes: 0, focusRecords: 0, activeDays: 0 };
  let longest = { days: 0, start: null, end: null };
  let run = 0;
  for (const [index, day] of days.entries()) {
    for (const key of ["completed", "taskSessions", "taskMinutes", "freeMinutes", "focusRecords"]) totals[key] += day[key];
    if (day.completed || day.focusRecords || day.taskSessions) {
      totals.activeDays += 1;
      run += 1;
      if (run > longest.days) longest = { days: run, start: days[index - run + 1].day, end: day.day };
    } else {
      run = 0;
    }
  }
  return { days, totals, longest, start: days[0].day, end: today };
}

function node(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}

function svgNode(tag, attributes) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes ?? {})) element.setAttribute(name, String(value));
  return element;
}

function shortDate(day) {
  const [, month, date] = day.split("-");
  return `${Number(month)}/${Number(date)}`;
}

const formatNumber = (value) => numberFormat.format(value);
const formatMinutes = (minutes) => minutes < 60 ? `${formatNumber(minutes)} 分钟` : [
  `${formatNumber(Math.floor(minutes / 60))} 小时`, minutes % 60 && `${minutes % 60} 分`,
].filter(Boolean).join(" ");

function makeChart(days, isTime) {
  const max = Math.max(0, ...days.map((day) => isTime ? day.taskMinutes + day.freeMinutes : day.completed));
  const scaleMax = Math.max(1, max);
  const width = 600;
  const height = 82;
  const baseline = height - 2;
  const barHeight = baseline - 3;
  const wrapper = node("div", "trends-chart");
  const heading = node("div", "trends-chart-title");
  heading.append(node("h3", "", isTime ? "每日专注时间" : "每日完成任务"),
    node("span", "trends-small", `单日最多 ${isTime ? formatMinutes(max) : `${formatNumber(max)} 项`}`));

  const visual = node("div", "trends-chart-visual");
  const ticks = node("div", "trends-axis");
  ticks.setAttribute("aria-hidden", "true");
  ticks.append(node("span", "", formatNumber(scaleMax)), node("span", "", "0"));
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  if (isTime) {
    const defs = svgNode("defs");
    const pattern = svgNode("pattern", { id: "growth-trends-focus-pattern", patternUnits: "userSpaceOnUse", width: 6, height: 6, patternTransform: "rotate(45)" });
    pattern.append(svgNode("rect", { width: 6, height: 6, class: "trends-focus-pattern-base" }),
      svgNode("path", { d: "M 0 0 V 6", "stroke-width": 2, class: "trends-focus-pattern-line" }));
    defs.append(pattern);
    svg.append(defs);
  }
  for (const y of [3, (baseline + 3) / 2, baseline]) {
    svg.append(svgNode("line", { x1: 0, x2: width, y1: y, y2: y, class: y === baseline ? "trends-grid-baseline" : "trends-grid-line" }));
  }
  const step = width / days.length;
  const barWidth = step * (days.length === 7 ? .54 : .7);
  days.forEach((day, index) => {
    const x = step * (index + .5) - barWidth / 2;
    const taskValue = isTime ? day.taskMinutes : day.completed;
    const freeValue = isTime ? day.freeMinutes : 0;
    const group = svgNode("g");
    const hover = svgNode("title");
    hover.textContent = isTime
      ? `${day.day} · 任务专注 ${day.taskMinutes} 分钟 · 自由专注 ${day.freeMinutes} 分钟`
      : `${day.day}：完成 ${day.completed} 项任务`;
    group.append(hover);
    const taskHeight = barHeight * taskValue / scaleMax;
    const freeHeight = barHeight * freeValue / scaleMax;
    if (taskValue) group.append(svgNode("rect", { x, y: baseline - taskHeight, width: barWidth, height: taskHeight, class: "trends-task-bar" }));
    if (freeValue) group.append(svgNode("rect", { x, y: baseline - taskHeight - freeHeight, width: barWidth, height: freeHeight, fill: "url(#growth-trends-focus-pattern)" }));
    if (!taskValue && !freeValue) group.append(svgNode("rect", { x, y: baseline - 2, width: barWidth, height: 2, class: "trends-empty-bar" }));
    svg.append(group);
  });
  visual.append(ticks, svg);
  const dates = node("div", `trends-date-axis trends-date-axis-${days.length}`);
  dates.setAttribute("aria-hidden", "true");
  const shown = days.length === 7 ? days : [days[0], days[Math.floor((days.length - 1) / 2)], days.at(-1)];
  for (const day of shown) dates.append(node("span", "", shortDate(day.day)));
  wrapper.append(heading, visual, dates);
  return wrapper;
}

function getInsight({ totals, longest, days }, focusKnown) {
  if (!focusKnown) return {
    label: "任务完成情况",
    text: "专注记录尚未载入，当前仅统计完成任务的日期。",
  };
  if (!totals.activeDays) return {
    label: "从第一条记录开始",
    text: "这段时间还没有完成任务或专注的记录。下次学习时，可以从任务旁的「专注」开始计时。",
  };
  const runDescription = longest.days > 1 ? `最长连续有记录 ${longest.days} 天（${shortDate(longest.start)} 至 ${shortDate(longest.end)}）。`
    : `有 ${totals.activeDays} 天留下了记录。`;
  const focusOnly = days.filter((day) => day.taskSessions && !day.completed).length;
  return {
    label: "观察与下一步",
    text: `${runDescription}${focusOnly ? `其中 ${focusOnly} 天有任务专注记录，虽然当天没有勾选完成，投入的时间依然算在当天。`
      : "可以回看这些日子里的安排方式，挑一项对自己有帮助的做法下次复用。"}`,
  };
}

export function installGrowthTrends({ api }) {
  const panel = document.getElementById("growth-trends");
  panel.classList.add("growth-trends-panel");
  panel.setAttribute("aria-labelledby", "growth-trends-title");
  panel.innerHTML = `
    <header class="trends-heading">
      <div class="trends-title-text">
        <h2 id="growth-trends-title">成长趋势</h2>
        <p class="trends-small" data-trends-range></p>
      </div>
      <div class="trends-switch" role="group" aria-label="趋势时间范围">
        <button type="button" data-trends-length="7" aria-pressed="true">近 7 天</button>
        <button type="button" data-trends-length="30" aria-pressed="false">近 30 天</button>
      </div>
    </header>
    <div class="trends-range-line">
      <p class="trends-small trends-status" data-trends-status role="status"></p>
      <button class="text-button trends-retry" data-trends-retry type="button" hidden>重试</button>
    </div>
    <div class="trends-switch trends-mode" data-trends-mode role="group" aria-label="图表指标">
      <button type="button" data-trends-count></button>
      <button type="button" data-trends-time></button>
    </div>
    <div class="trends-charts" data-trends-charts></div>
    <div class="trends-key" aria-label="专注时间图例" data-trends-key>
      <span><i class="trends-key-task" aria-hidden="true"></i>任务专注（实色）</span>
      <span><i class="trends-key-focus" aria-hidden="true"></i>自由专注（斜纹）</span>
    </div>
    <aside class="trends-observation">
      <p class="trends-observation-label" data-trends-insight-title></p>
      <p data-trends-insight></p>
    </aside>
    <details class="trends-details" data-trends-details>
      <summary>查看每日明细</summary>
      <dl class="trends-metrics">
        <div class="trends-metric"><dt>完成任务</dt><dd data-trends-completed></dd></div>
        <div class="trends-metric"><dt>任务专注用时</dt><dd data-trends-task-minutes></dd><dd data-trends-coverage class="trends-metric-caption"></dd></div>
        <div class="trends-metric"><dt>自由专注用时</dt><dd data-trends-free-minutes></dd><dd data-trends-focus-count class="trends-metric-caption"></dd></div>
        <div class="trends-metric"><dt>有记录天数</dt><dd data-trends-active></dd><dd data-trends-active-caption class="trends-metric-caption"></dd></div>
      </dl>
      <table class="trends-table">
        <caption class="trends-small">按日期排列；用时单位均为分钟。</caption>
        <thead><tr><th scope="col">日期</th><th scope="col">完成任务（项）</th><th scope="col">任务专注</th><th scope="col">自由专注</th></tr></thead>
        <tbody data-trends-rows></tbody>
      </table>
      <p class="trends-small trends-footnote">任务按完成日计数。专注按每轮开始时的本地日期统计，跨午夜也计入开始日。任务没做完或撤销完成，已保存的专注时间都会保留。</p>
    </details>
    <details class="trends-details trends-focus-details" data-trends-focus-details>
      <summary data-trends-focus-summary>查看最近自由专注记录</summary>
      <p class="trends-small" data-trends-focus-empty></p>
      <ul class="trends-focus-list" data-trends-focus-list></ul>
    </details>
    <details class="trends-details" data-trends-undated hidden>
      <summary>查看无日期用时（全部历史）</summary>
      <p class="trends-small" data-trends-undated-text></p>
      <p class="trends-small">补记部分按每项任务的实际用时超过该任务所有专注记录的差额计算。两类用时都保留在账户中，不分配到具体日期，也不计入上方统计。</p>
    </details>`;

  const select = (name) => panel.querySelector(`[data-trends-${name}]`);
  let metric = null;
  for (const name of ["count", "time"]) {
    select(name).addEventListener("click", () => {
      metric = name;
      render();
    });
  }
  const switches = [...panel.querySelectorAll("[data-trends-length]")];
  const status = select("status");
  const retry = select("retry");
  const details = select("details");
  let user = null;
  let today = null;
  let visible = false;
  let length = 7;
  let tasks = [];
  let snapshot = null;
  let loadFailed = false;
  let reading = null;

  function canRead() {
    return Boolean(user && visible && today && dayPattern.test(today) && !document.hidden);
  }

  function render() {
    panel.hidden = !user;
    if (!user || !visible || !today || !dayPattern.test(today)) return;
    const records = snapshot?.records;
    const data = analyzeGrowthTrends(tasks, records, today, length, snapshot?.taskDays);
    const { totals, days } = data;
    const focusKnown = snapshot !== null;
    for (const button of switches) button.setAttribute("aria-pressed", String(Number(button.dataset.trendsLength) === length));
    select("range").textContent = `${data.start} — ${data.end}`;
    const nextStatus = loadFailed ? (focusKnown ? "专注更新失败，当前显示上次记录。" : "专注记录暂时无法读取，当前仅显示完成情况。")
      : focusKnown ? "" : "正在读取专注记录…";
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    status.classList.toggle("trends-status-error", loadFailed);
    retry.hidden = !loadFailed;
    select("completed").textContent = `${formatNumber(totals.completed)} 项`;
    select("task-minutes").textContent = focusKnown ? formatMinutes(totals.taskMinutes) : "—";
    select("coverage").textContent = focusKnown ? `${totals.taskSessions} 条任务专注记录` : "";
    select("free-minutes").textContent = focusKnown ? formatMinutes(totals.freeMinutes) : "—";
    select("focus-count").textContent = focusKnown ? `${totals.focusRecords} 条自由专注记录` : "";
    select("active").textContent = `${totals.activeDays} / ${length} 天`;
    select("active-caption").textContent = focusKnown ? "完成任务或记录专注" : "当前仅按完成任务统计";
    const minutes = totals.taskMinutes + totals.freeMinutes;
    const hasData = totals.activeDays > 0;
    const time = focusKnown && (metric ? metric === "time" : !totals.completed);
    select("count").textContent = `完成 ${totals.completed} 项`;
    select("time").textContent = focusKnown ? `专注 ${formatMinutes(minutes)}` : "专注 —";
    select("time").disabled = !focusKnown;
    select("count").setAttribute("aria-pressed", String(!time));
    select("time").setAttribute("aria-pressed", String(time));
    select("mode").hidden = details.hidden = select("charts").hidden = !hasData;
    select("charts").replaceChildren(...(hasData ? [
      (time ? minutes : totals.completed) ? makeChart(days, time)
        : node("p", "trends-small", time ? "这段时间没有专注记录。" : "这段时间没有完成任务。")
    ] : []));
    select("key").hidden = !time || !minutes;
    panel.classList.toggle("trends-empty", !hasData);
    status.parentElement.hidden = !nextStatus && !loadFailed;
    const { legacyMinutes = 0, extraMinutes = 0 } = snapshot?.undated ?? {};
    select("undated").hidden = !(legacyMinutes || extraMinutes);
    select("undated-text").textContent = focusKnown ? `旧版任务专注 ${formatMinutes(legacyMinutes)} · 任务补记 ${formatMinutes(extraMinutes)}` : "";
    const insight = getInsight(data, focusKnown);
    select("insight-title").textContent = insight.label;
    select("insight").textContent = insight.text;
    const rows = days.map((day) => {
      const row = node("tr");
      const date = node("th", "", shortDate(day.day));
      date.scope = "row";
      date.setAttribute("aria-label", day.day);
      row.append(date, node("td", "", formatNumber(day.completed)), node("td", "", focusKnown ? formatNumber(day.taskMinutes) : "—"),
        node("td", "", focusKnown ? formatNumber(day.freeMinutes) : "—"));
      return row;
    });
    select("rows").replaceChildren(...rows);
    const includedDates = new Set(days.map((day) => day.day));
    const recent = (records ?? []).filter((record) => includedDates.has(record?.date) && validMinutes(record.minutes))
      .sort((first, second) => second.date.localeCompare(first.date)
        || String(second.createdAt ?? "").localeCompare(String(first.createdAt ?? ""))).slice(0, 5);
    select("focus-summary").textContent = focusKnown
      ? `查看最近自由专注记录（显示 ${recent.length} / ${totals.focusRecords} 条）`
      : "查看最近自由专注记录";
    const focusEmpty = select("focus-empty");
    focusEmpty.hidden = Boolean(recent.length);
    select("focus-details").hidden = !recent.length;
    focusEmpty.textContent = focusKnown ? "这段时间没有自由专注记录。" : loadFailed ? "暂时无法读取自由专注记录，可点击重试。" : "正在读取自由专注记录…";
    select("focus-list").replaceChildren(...recent.map((record) => {
      const item = node("li", "trends-focus-row");
      item.append(node("span", "trends-focus-title", record.title || "自由专注"),
        node("span", "trends-small trends-focus-meta", `${shortDate(record.date)} · ${formatMinutes(record.minutes)}`));
      return item;
    }));
  }

  function clearRecords() {
    // A stale request must not be able to repaint another date range or account.
    reading = null;
    snapshot = null;
    loadFailed = false;
  }

  function clearAccountContent() {
    metric = null;
    select("count").textContent = select("time").textContent = "";
    details.open = false;
    select("focus-details").open = false;
    select("undated").open = false;
    select("undated").hidden = true;
    select("undated-text").textContent = "";
    for (const button of switches) button.setAttribute("aria-pressed", String(Number(button.dataset.trendsLength) === 7));
    select("rows").replaceChildren();
    select("charts").replaceChildren();
    select("focus-list").replaceChildren();
    select("focus-summary").textContent = "查看最近自由专注记录";
    select("focus-empty").textContent = "";
    for (const name of ["range", "status", "completed", "task-minutes", "coverage", "free-minutes", "focus-count", "active", "active-caption", "insight-title", "insight"]) select(name).textContent = "";
    status.classList.remove("trends-status-error");
    retry.hidden = true;
  }

  async function readFocus(force = false) {
    if (!canRead() || (!force && reading)) return;
    const ticket = {};
    reading = ticket;
    const start = offsetDay(today, 1 - length);
    const end = today;
    try {
      const result = await api(`/api/focus/trends?start=${start}&end=${end}`);
      if (reading !== ticket) return;
      if (!Array.isArray(result?.records) || !Array.isArray(result?.taskDays) || !result.undated) throw new Error("invalid focus records");
      const changed = loadFailed || JSON.stringify(result) !== JSON.stringify(snapshot);
      snapshot = result;
      loadFailed = false;
      if (changed) render();
    } catch {
      if (reading !== ticket) return;
      if (!loadFailed) {
        loadFailed = true;
        render();
      }
    } finally {
      if (reading === ticket) reading = null;
    }
  }

  for (const button of switches) button.addEventListener("click", () => {
    const next = Number(button.dataset.trendsLength);
    if (!user || length === next) return;
    length = next;
    clearRecords();
    render();
    void readFocus();
  });
  retry.addEventListener("click", () => void readFocus(true));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) reading = null;
    else void readFocus();
  });
  window.addEventListener("focus", () => void readFocus());
  window.setInterval(() => void readFocus(), 15000);
  panel.hidden = true;

  return {
    setContext(context) {
      const accountChanged = user !== context.user;
      const dateChanged = today !== context.today;
      const entered = !visible && context.visible;
      const tasksChanged = tasks !== context.tasks;
      user = context.user;
      today = context.today;
      visible = Boolean(context.visible);
      tasks = Array.isArray(context.tasks) ? context.tasks : [];
      if (accountChanged || dateChanged) clearRecords();
      if (accountChanged) {
        length = 7;
        clearAccountContent();
      }
      if (!user) panel.hidden = true;
      if (!visible) reading = null;
      if (accountChanged || dateChanged || entered || tasksChanged) render();
      if (accountChanged || dateChanged || entered) void readFocus();
    },
    refresh: () => readFocus(true),
  };
}
