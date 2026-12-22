import { resourceInfo } from "./resources.js";

const normalize = (value) => String(value ?? "").normalize("NFKC").toLocaleLowerCase().trim();
const labels = { all: "全部", task: "任务", goal: "目标", resource: "资料", study: "复习", action: "功能" };
const pageSize = 10;
export function taskSearchFields(task,today){
  const next=new Date(today+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const tomorrow=Number.isNaN(+next)?'':next.toISOString().slice(0,10);
  const days=[task.plannedDate,task.dueDate].filter(Boolean);
  const open=!task.completed&&!task.archived;
  return [task.notes,task.list,...days,task.dueTime,task.slot?.startTime,
    task.archived?'已归档':task.completed?'已完成':'未完成 待办',
    days.includes(today)?'今天 今日':'',days.includes(tomorrow)?'明天 明日':'',
    open&&task.dueDate&&task.dueDate<today?'逾期 过期':'',
    task.priority==='high'?'重要 高优先级':'',...(task.checklist||[]).map(c=>c.title)];
}
const kindOrder = { action: 0, task: 1, goal: 2, resource: 3, study: 4 };

function matchScore(query, title, content) {
  const text = normalize(title);
  const all = normalize([title, ...content].join(" "));
  if (!query.split(/\s+/).every((word) => all.includes(word))) return -1;
  if (text === query) return 4;
  if (text.startsWith(query)) return 3;
  if (text.includes(query)) return 2;
  return 1;
}

export function quickResults(queryValue, { tasks = [], goals = [], resources = [], study = [], today }, actions = [], limit = pageSize, scope = "all") {
  const query = normalize(queryValue);
  if (!query && (scope === "all" || scope === "action")) return actions.slice(0, limit).map((action) => ({ ...action, kind: "action" }));
  const include = (kind) => scope === "all" || scope === kind;
  const goalNames = new Map(goals.map(({ id, title }) => [id, title]));
  const entries = [];
  for (const task of include("task") ? tasks : []) {
    const score = matchScore(query, task.title, [...taskSearchFields(task,today), goalNames.get(task.goalId)]);
    if (score < 0) continue;
    const status = task.archived ? "已归档" : task.completed ? "已完成" : "未完成";
    entries.push({ kind: "task", id: task.id, title: task.title, score, archived: Boolean(task.archived),
      hint: [status, task.list, task.plannedDate && `计划 ${task.plannedDate}`,task.slot?.startTime,task.dueDate&&'截止 '+task.dueDate,task.dueTime].filter(Boolean).join(" · ") });
  }
  for (const goal of include("goal") ? goals : []) {
    const score = matchScore(query, goal.title, ["目标", goal.targetDate]);
    if (score >= 0) entries.push({ kind: "goal", id: goal.id, title: goal.title, score, archived: Boolean(goal.archived),
      hint: [goal.archived ? "已归档" : "目标", goal.targetDate && `目标日 ${goal.targetDate}`].filter(Boolean).join(" · ") });
  }
  for (const resource of include("resource") ? resources : []) {
    const score = matchScore(query, resource.title, [resource.url, resource.note, resource.tag]);
    if (score < 0) continue;
    const type = resource.url ? "网页" : "笔记";
    entries.push({ kind: "resource", id: resource.id, title: resource.title, score, archived: resource.archived,
      hint: [resource.archived && "已归档", resource.tag, type, resource.note?.slice(0, 60)].filter(Boolean).join(" · ") });
  }
  for (const item of include("study") ? study : []) {
    // Keep recall answers out of both the search index and the result snippets.
    const score = matchScore(query, item.title, [item.cue]);
    if (score < 0) continue;
    const status = item.archived ? "已归档" : item.nextDate <= today ? "待复习" : "下次复习";
    entries.push({ kind: "study", id: item.id, title: item.title, score, archived: item.archived,
      hint: [`${status} · ${item.nextDate}`, item.cue?.slice(0, 60)].filter(Boolean).join(" · ") });
  }
  for (const action of include("action") ? actions : []) {
    const score = matchScore(query, action.title, [action.hint, action.keywords]);
    if (score >= 0) entries.push({ ...action, kind: "action", score });
  }
  // Interleave equally ranked matches so a long task list cannot crowd out other kinds.
  const counts = new Map();
  const ranked = entries.map((entry) => {
    const key = `${entry.score}:${Boolean(entry.archived)}:${entry.kind}`;
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    return { entry, index };
  });
  return ranked.sort(({ entry: a, index: i }, { entry: b, index: j }) =>
    b.score - a.score || Number(Boolean(a.archived)) - Number(Boolean(b.archived))
    || i - j || kindOrder[a.kind] - kindOrder[b.kind]
  ).slice(0, limit).map(({ entry }) => entry);
}

export function installQuickFinder({ data, api, openTask, openGoal, openStudy, useResource, actions }) {
  const opener = document.getElementById("quick-open");
  const dialog = document.createElement("dialog");
  dialog.id = "quick-dialog";
  dialog.className = "task-dialog quick-dialog";
  dialog.setAttribute("aria-labelledby", "quick-title");
  dialog.innerHTML = `
    <div class="panel-heading">
      <h2 id="quick-title">快速查找</h2>
      <button type="button" class="text-button" id="quick-close">关闭</button>
    </div>
    <div class="quick-search">
      <div class="field quick-field">
        <input id="quick-query" type="search" aria-label="搜索任务、目标、资料、复习或功能" autocomplete="off" maxlength="240" placeholder="输入关键词，空格分隔">
      </div>
      <div class="quick-scopes" role="group" aria-label="搜索范围"></div>
      <div class="quick-feedback">
        <p class="quick-status" id="quick-status" role="status"></p>
        <button type="button" class="text-button" id="quick-retry" hidden>重试</button>
      </div>
      <ul class="quick-results" id="quick-results" aria-label="查找结果"></ul>
      <button type="button" class="text-button" id="quick-more" hidden>显示更多</button>
      <p class="quick-help">用空格组合关键词，或用方向键选择、回车打开。</p>
    </div>
    <section class="quick-preview" hidden>
      <div class="quick-info"></div>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" id="quick-back">返回结果</button>
        <button type="button" class="primary-button" id="quick-task">转为任务</button>
      </div>
    </section>
  `;
  document.body.append(dialog);
  const query = dialog.querySelector("#quick-query");
  query.placeholder="试试：明天 高数、逾期、未完成";
  const results = dialog.querySelector("#quick-results");
  const status = dialog.querySelector("#quick-status");
  const heading = dialog.querySelector("#quick-title");
  const search = dialog.querySelector(".quick-search");
  const preview = dialog.querySelector(".quick-preview");
  const info = preview.querySelector(".quick-info");
  const back = preview.querySelector("#quick-back");
  const convert = preview.querySelector("#quick-task");
  const more = dialog.querySelector("#quick-more");
  const retry = dialog.querySelector("#quick-retry");
  const scopes = dialog.querySelector(".quick-scopes");
  let scope = "all";
  let limit = pageSize;
  let session = null;
  let selected = null;
  let active = 0;
  let current = [];
  let currentUser = null;
  let listKey = "";

  for (const [kind, label] of Object.entries(labels)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.scope = kind;
    button.addEventListener("click", () => {
      scope = kind;
      paint({ reset: true });
      query.focus({ preventScroll: true });
    });
    scopes.append(button);
  }

  // Load on demand, reuse until close or explicit retry. Never send keywords.
  const sources = { resource: ["/api/resources", "resources"], study: ["/api/study", "items"] };
  async function load(kind, ticket) {
    const [path, field] = sources[kind];
    ticket[kind] = "loading";
    try {
      const response = await api(path);
      if (ticket !== session || !dialog.open || currentUser !== data().user) return;
      ticket[kind] = response[field];
    } catch {
      if (ticket !== session || !dialog.open || currentUser !== data().user) return;
      ticket[kind] = "failed";
    }
    paint();
  }

  function updateActive(index, focus = false) {
    if (!current.length) return;
    active = Math.max(0, Math.min(index, current.length - 1));
    for (const [i, item] of results.querySelectorAll("button").entries()) {
      item.classList.toggle("is-highlighted", i === active);
      if (i === active && focus) item.focus();
    }
  }

  function choose(entry) {
    if (!entry || data().user !== currentUser) return;
    if (entry.kind === "resource") {
      selected = session.resource.find((item) => item.id === entry.id);
      if (!selected) return;
      heading.textContent = selected.archived ? "已归档资料" : "资料详情";
      info.replaceChildren(resourceInfo(selected));
      search.hidden = true;
      preview.hidden = false;
      convert.hidden = selected.archived;
      back.focus({ preventScroll: true });
      dialog.scrollTop = 0;
      return;
    }
    const item = entry.kind === "study" && session.study.find((item) => item.id === entry.id);
    dialog.close();
    if (entry.kind === "task") openTask(entry.id);
    else if (entry.kind === "goal") openGoal(entry.id);
    else if (entry.kind === "study") openStudy(item);
    else entry.run();
  }

  function paint({ reset = false } = {}) {
    if (!dialog.open || !currentUser || selected) return;
    if (reset) {
      active = 0;
      limit = pageSize;
      results.scrollTop = 0;
    }
    for (const button of scopes.children) button.setAttribute("aria-pressed", String(button.dataset.scope === scope));
    const blank = !normalize(query.value);
    const needed = Object.keys(sources).filter((kind) => scope === kind || (scope === "all" && !blank));
    for (const kind of needed) if (!session[kind]) void load(kind, session);
    const failed = needed.filter((kind) => session[kind] === "failed");
    const busy = needed.some((kind) => session[kind] === "loading");
    const matches = quickResults(query.value, {
      ...data(), resources: Array.isArray(session.resource) ? session.resource : [],
      study: Array.isArray(session.study) ? session.study : [],
    }, actions, Infinity, scope);
    const next = matches.slice(0, limit);
    const message = blank && scope === "all" ? "常用功能"
      : matches.length ? `共 ${matches.length} 项`
      : busy || failed.length ? "" : blank ? `暂无${labels[scope]}内容` : "未找到匹配项，试试更短的关键词。";
    const summary = [message, busy && "正在查找…", failed.length && `${failed.map((kind) => labels[kind]).join("、")}加载失败`].filter(Boolean).join(" · ");
    if (status.textContent !== summary) status.textContent = summary;
    retry.hidden = !failed.length;
    more.hidden = matches.length <= limit;
    more.textContent = `显示更多（还有 ${Math.max(0, matches.length - limit)} 项）`;
    const key = JSON.stringify(next.map(({ id, title, kind, hint }) => [id, title, kind, hint]));
    if (key === listKey) { updateActive(active); return; }
    const focused = results.contains(document.activeElement);
    if (focused && !reset) {
      const old = current[active];
      active = next.findIndex((item) => item.kind === old?.kind && item.id === old.id);
      if (active < 0) {
        query.focus();
        active = 0;
      }
    }
    current = next;
    listKey = key;
    const rows = current.map((entry, index) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quick-result";
      const badge = document.createElement("span");
      badge.className = "quick-kind";
      badge.dataset.kind = entry.kind;
      badge.textContent = labels[entry.kind];
      const body = document.createElement("span");
      body.className = "quick-result-body";
      const title = document.createElement("strong");
      title.textContent = entry.title;
      const hint = document.createElement("small");
      hint.textContent = entry.hint ?? "";
      body.append(title, hint);
      const arrow = document.createElement("span");
      arrow.className = "quick-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↗";
      button.append(badge, body, arrow);
      button.addEventListener("click", () => choose(entry));
      button.addEventListener("focus", () => updateActive(index));
      li.append(button);
      return li;
    });
    results.replaceChildren(...rows);
    updateActive(active, focused && document.activeElement !== query);
    if (!current.length && focused) query.focus();
  }

  function open() {
    const user = data().user;
    if (!user || dialog.open || document.querySelector("dialog[open]")) return;
    currentUser = user;
    session = {};
    scope = "all";
    selected = null;
    search.hidden = false;
    preview.hidden = true;
    heading.textContent = "快速查找";
    query.value = "";
    active = 0;
    listKey = "";
    dialog.showModal();
    paint({ reset: true });
    query.focus();
  }

  function reset() {
    session = null;
    selected = null;
    info.replaceChildren();
    currentUser = null;
    current = [];
    active = 0;
    listKey = "";
    query.value = "";
    status.textContent = "";
    results.replaceChildren();
    if (dialog.open) dialog.close();
  }

  opener.addEventListener("click", open);
  dialog.addEventListener("close", () => { if (!dialog.open) reset(); });
  back.addEventListener("click", () => {
    selected = null;
    info.replaceChildren();
    heading.textContent = "快速查找";
    search.hidden = false;
    preview.hidden = true;
    paint();
    updateActive(active, true);
    if (!current.length) query.focus();
  });
  convert.addEventListener("click", () => {
    if (!selected || selected.archived || data().user !== currentUser) return;
    dialog.close();
    useResource(selected);
  });
  more.addEventListener("click", () => {
    const offset = current.length;
    limit += pageSize;
    paint();
    updateActive(offset, true);
  });
  retry.addEventListener("click", () => {
    for (const kind of Object.keys(sources)) if (session[kind] === "failed") delete session[kind];
    paint();
    query.focus();
  });
  dialog.querySelector("#quick-close").addEventListener("click", () => dialog.close());
  query.addEventListener("input", () => paint({ reset: true }));
  dialog.addEventListener("keydown", (event) => {
    if (event.isComposing || !current.length || selected || (document.activeElement !== query && !results.contains(document.activeElement))) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (document.activeElement === query) updateActive(event.key === "ArrowDown" ? active : current.length - 1, true);
      else if (event.key === "ArrowUp" && active === 0) query.focus();
      else updateActive(active + (event.key === "ArrowDown" ? 1 : -1), true);
    } else if (event.key === "Enter" && document.activeElement === query) {
      event.preventDefault();
      choose(current[active]);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (!event.repeat && !event.isComposing && (event.ctrlKey || event.metaKey) && !event.altKey
        && event.key.toLowerCase() === "k" && data().user && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      open();
    }
  });
  return { reset, refresh: () => {
    if (dialog.open && currentUser !== data().user) reset();
    else paint();
  } };
}
