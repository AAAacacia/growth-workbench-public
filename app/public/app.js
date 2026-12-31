import { installPlanner } from './planning.js';
import { installTaskDetails } from './task-details.js';
import { renderReview } from './review.js';
import { installFocus } from './focus.js';
import { installLists } from './lists.js';
import { installHabits } from './habits.js';
import { installJournal } from './journal.js';
import { installBulkTasks } from './bulk-tasks.js';
import { installGoals, weekDraft } from './goals.js';
import { installTimeBudget } from './time-budget.js';
import { installTemplates } from './templates.js';
import { installTimeBlocks } from './time-blocks.js';
import { installResources, taskLinks } from './resources.js';
import { installQuickFinder, taskSearchFields } from './quick-finder.js';
import { installTaskBoard } from './task-board.js';
import { installGrowthTrends } from './trends.js';
import { installCoach } from './coach.js';

const byId = (id) => document.getElementById(id);
const dayNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const displayDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const navButtons = [...document.querySelectorAll("[data-view]")];
let planner;
let focus;
let listManager;
let habits;
let journal;
let bulkTasks;
let goalsPanel;
let timeBudget;
let templates;
let timeBlocks;
let resources;
let quickFinder;
let taskBoard;
let growthTrends;
const state = {
  user: null,
  authMode: "login",
  registrationOpen: true,
  inviteRequired: false,
  tasks: [],
  lists: [],
  goals: [],
  view: "today",
  planDay: null,
  calendarMode: "week",
  calendarDay: dateKey(new Date()),
  reviewWeekOffset: 0,
  catalogLimit: 50,
  catalogMode: "list",
  catalogGoal: null,
  editing: null,
  createAttempt: null,
  workingTasks: new Set(),
  writes: 0,
  changes: 0,
  accountVersion: 0,
  reading: false,
  day: dateKey(new Date()),
};

function dateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, "0")).join("-");
}

function dateFromKey(key) {
  return new Date(`${key}T12:00:00`);
}

function plusDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function mondayOf(date) {
  return plusDays(date, -((date.getDay() + 6) % 7));
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function message(id, value) {
  const node = byId(id);
  node.textContent = value;
  node.hidden = !value;
}

function syncStatus(value, kind) {
  const node = byId("sync-status");
  if (node.textContent !== value) node.textContent = value;
  node.dataset.state = kind;
  const alert = byId("connection-alert");
  alert.hidden = kind !== "error";
  alert.textContent = alert.hidden ? "" : value;
  byId("account-menu").querySelector("summary").title = `账号菜单 · ${value}`;
}

function createTaskId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

class RequestError extends Error {
  constructor(status, messageText) {
    super(messageText);
    this.status = status;
  }
}

async function api(path, method = "GET", body) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), path === '/api/coach' ? 28000 : 10000);
  let response;
  let data;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        ...(state.user && { "X-Workbench-Account": state.user.username }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    data = await response.json();
  } catch {
    throw new RequestError(0, "连接暂时不可用，请稍后重试。");
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) throw new RequestError(response.status, data.error || "这次操作没有成功，请重试。");
  return data;
}

function setAuthMode(mode) {
  const signingUp = mode === "register";
  const showInvite = signingUp && state.inviteRequired;
  const invite = byId("invite-code");
  state.authMode = mode;
  byId("auth-title").textContent = signingUp ? "创建账号" : "登录工作台";
  byId("auth-submit").textContent = signingUp ? "创建账号" : "登录";
  byId("auth-toggle").textContent = signingUp ? "已有账号？去登录" : "第一次使用？创建账号";
  byId("auth-toggle").hidden = !state.registrationOpen;
  byId("auth-password").autocomplete = signingUp ? "new-password" : "current-password";
  byId("invite-field").hidden = !showInvite;
  invite.disabled = !showInvite;
  invite.required = showInvite;
  if (!showInvite) invite.value = "";
  message("auth-message", "");
}

function showAuth(notice = "") {
  dismissCompletion();
  byId("account-menu").open = false;
  state.accountVersion++;
  state.user = null;
  delete window.workbenchCalendar;
  delete window.cloudPending;
  delete window.workbenchToday;
  document.dispatchEvent(new Event('coach-reset'));
  state.tasks = [];
  state.lists = [];
  state.goals = [];
  state.createAttempt = null;
  planner?.reset();
  focus?.setAccount(null);
  listManager?.reset();
  bulkTasks?.reset();
  habits?.setContext({ user: null, today: state.day, visible: false });
  journal?.setContext({ user: null, today: state.day, visible: false });
  goalsPanel?.setContext({ user: null, today: state.day, visible: false, goals: state.goals, tasks: state.tasks });
  timeBudget?.setContext({ user: null, today: state.day, visible: false, tasks: [] });
  templates?.setContext({ user: null, today: state.day, visible: false, tasks: [] });
  timeBlocks?.setContext({ user: null, today: state.day, visibleToday: false, visibleCalendar: false });
  resources?.setContext({ user: null, visible: false });
  quickFinder?.reset();
  taskBoard?.render({ tasks: [], today: state.day, visible: false });
  growthTrends?.setContext({ user: null, today: state.day, visible: false, tasks: [] });
  byId("export-dialog").close();
  byId("task-dialog").close();
  byId("workspace").hidden = true;
  byId("auth-view").hidden = false;
  byId("auth-password").value = "";
  byId("task-form").reset();
  setAuthMode("login");
  message("auth-message", notice);
}

function enterWorkspace(user) {
  dismissCompletion();
  state.accountVersion++;
  state.user = user;
  state.tasks = [];
  state.lists = [];
  state.goals = [];
  planner?.reset();
  focus?.setAccount(user.username);
  listManager?.reset();
  bulkTasks?.reset();
  state.day = dateKey(new Date());
  state.planDay = state.day;
  state.calendarDay = state.day;
  state.calendarMode = "week";
  state.reviewWeekOffset = 0;
  state.catalogMode = "list";
  try {
    if (localStorage.getItem(`workbench.catalog.mode.${user.username}`) === "board") state.catalogMode = "board";
  } catch {}
  for (const id of ["completed-tasks-fold", "inbox-tasks-fold", "upcoming-tasks-fold"]) byId(id).open = false;
  for (const fold of document.querySelectorAll(".daily-tools > details, .trends-fold > details")) fold.open = false;
  resetCatalog();
  byId("account-username").textContent = user.username;
  byId("account-avatar").textContent = user.username[0].toUpperCase();
  byId("auth-password").value = "";
  byId("invite-code").value = "";
  byId("auth-view").hidden = true;
  byId("workspace").hidden = false;
  byId("task-date").value = state.day;
  message("workspace-message", "");
  syncStatus("正在同步", "pending");
  showView(/^#coach-[A-F0-9]{12}$/.test(location.hash) ? "review" : "today");
  document.dispatchEvent(new Event('coach-connect'));
  byId("first-tour").hidden=true;
  try{
    if(state.view==="today" && !localStorage.getItem("growth-tour-1") && !/; wv\)/.test(navigator.userAgent)) showTour(0);
  }catch{}
  void refreshTasks();
}

const lessons=[
  ["从一件小事开始","在「今天」写下“读两页书”，点添加。只写标题就够了，时间可以稍后再定。"],
  ["计划有变也没关系","在「任务」搜索标题就能修改安排。「日历」里点日期查看当天计划，完成后打勾。"],
  ["记住今天的收获","打开「复盘」，写下一条收获并保存。需要关联工具时，打开使用手册的进阶指引。"]
];
function showTour(index){
  const card=byId("first-tour"),last=index===lessons.length-1;
  card.hidden=false;
  byId("tour-count").textContent="快速上手   "+(index+1)+" / "+lessons.length;
  byId("tour-heading").textContent=lessons[index][0];
  byId("tour-copy").textContent=lessons[index][1];
  byId("tour-back").hidden=!index;
  byId("tour-back").onclick=()=>showTour(index-1);
  byId("tour-next").textContent=last?"写第一项任务":"下一步";
  byId("tour-next").onclick=()=>{
    if(!last)return showTour(index+1);
    card.hidden=true;byId("task-title").focus();
  };
  try{localStorage.setItem("growth-tour-1","seen");}catch{}
}
byId("tour-skip").onclick=()=>{byId("first-tour").hidden=true;};
byId("replay-tour").onclick=()=>{
  showView("today");showTour(0);byId("first-tour").scrollIntoView({block:"center"});
};

function showView(view) {
  byId("account-menu").open = false;
  const changed = state.view !== view;
  if(changed)message("workspace-message","");
  state.view = view;
  for (const button of navButtons) {
    const active = button.dataset.view === view;
    byId(`${button.dataset.view}-view`).hidden = !active;
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  render();
  if (changed) window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  if(changed && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    const panel=byId(view+'-view');
    panel.getAnimations?.().filter(a=>a.id==='page-in').forEach(a=>a.cancel());
    panel.animate?.([{opacity:.48,transform:'translateY(10px)'},{opacity:1,transform:'none'}],
      {id:'page-in',duration:260,easing:'cubic-bezier(.22,.8,.26,1)'});
  }
}

function completedDay(task) {
  return task.completedAt ? dateKey(new Date(task.completedAt)) : "";
}

function compareTasks(first, second) {
  return (first.plannedDate || "9999").localeCompare(second.plannedDate || "9999")
    || first.createdAt.localeCompare(second.createdAt) || first.id.localeCompare(second.id);
}

const priorityOrder = { high: 0, medium: 1, normal: 2 };
const priorityLabel = { high: "高优先级", medium: "中优先级" };
const repeatLabel = { daily: "每天", weekdays: "工作日", weekly: "每周", monthly: "每月" };

function deadlineOrder(a, b) {
  return (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99")
    || (a.dueTime || "23:59").localeCompare(b.dueTime || "23:59");
}

function priorityOrderByTask(a, b) {
  return (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
}

function todayOrder(a, b) {
  return Number(!(a.dueDate && a.dueDate <= state.day)) - Number(!(b.dueDate && b.dueDate <= state.day))
    || priorityOrderByTask(a, b) || deadlineOrder(a, b) || compareTasks(a, b);
}

function needsAttention(task) {
  return !task.archived && !task.completed && task.plannedDate !== state.day
    && Boolean(task.plannedDate && task.plannedDate < state.day || task.dueDate && task.dueDate <= state.day);
}

function dateLabel(date) {
  return displayDate.format(dateFromKey(date));
}

function deadlineLabel(task) {
  if (!task.dueDate) return "";
  const time = task.dueTime ? " " + task.dueTime : "";
  return "截止 " + dateLabel(task.dueDate) + time;
}

function taskCheckbox(task) {
  const checkbox = element("input", "task-checkbox");
  checkbox.type = "checkbox";
  checkbox.checked = task.completed;
  checkbox.disabled = state.workingTasks.has(task.id);
  checkbox.setAttribute("aria-label", `${task.completed ? "撤销完成" : "完成"}：${task.title}`);
  checkbox.addEventListener("change", () => {
    checkbox.disabled = true;
    void setCompletion(task.id, checkbox.checked);
  });
  return checkbox;
}

function taskRow(task, { includeDate = false, allowFocus = false, selectBatch = false } = {}) {
  const row = element("li", `task-row${task.completed ? " is-completed" : ""}`);
  row.dataset.taskId = task.id;
  const content = element("div", "task-content");
  const name = element(selectBatch ? "span" : "button", "task-name", task.title);
  if (!selectBatch) {
    name.type = "button";
    name.setAttribute("aria-label", `编辑：${task.title}`);
    name.addEventListener("click", () => openEditor(task));
  }
  content.append(name);
  const labels = element("div", "task-labels");
  const shortcuts=selectBatch?[]:taskLinks(task.notes);
  let overflow;
  shortcuts.forEach((href,index)=>{
    if(index===1){
      overflow=element("details","shortcut-more");
      overflow.append(element("summary","","更多 "+(shortcuts.length-1)));
      labels.append(overflow);
    }
    const link=element("a","task-shortcut","打开 · "+new URL(href).host+" ↗");
    link.href=href;
    link.target="_blank";
    link.rel="noopener noreferrer";
    link.title=href;
    link.addEventListener('click',event=>event.stopPropagation());
    (index?overflow:labels).append(link);
  });
  if (priorityLabel[task.priority]) labels.append(element("span", `task-tag priority-${task.priority}`, priorityLabel[task.priority]));
  if (task.list) labels.append(element("span", "task-tag list-tag", task.list));
  const goal = findGoal(task.goalId);
  if (goal) labels.append(element("span", "task-tag task-goal", goal.title));
  if (labels.childElementCount) content.append(labels);
  const details = [];
  if (task.slot) details.push(task.slot.startTime + "–" + task.slot.endTime);
  if (includeDate && task.plannedDate) details.push("计划 " + dateLabel(task.plannedDate));
  if (task.dueDate) details.push(deadlineLabel(task));
  if (task.estimateMinutes) details.push(`预计 ${task.estimateMinutes} 分钟`);
  if (task.actualMinutes) details.push(`已记录 ${task.actualMinutes} 分钟`);
  if (task.checklist?.length) details.push(`步骤 ${task.checklist.filter(({ completed }) => completed).length}/${task.checklist.length}`);
  if (repeatLabel[task.repeat] && !task.completed) details.push(`${repeatLabel[task.repeat]}重复`);
  if (details.length) content.append(element("span", "task-meta", details.join(" · ")));
  if (selectBatch) {
    const selector = bulkTasks.checkbox(task);
    if (selector) row.append(selector);
  } else if (!task.archived) row.append(taskCheckbox(task));
  row.append(content);
  if (!selectBatch && allowFocus && !task.completed && !task.archived) {
    const start = element("button", "task-action start-focus", "专注");
    start.type = "button";
    start.setAttribute("aria-label", `专注：${task.title}`);
    start.addEventListener("click", () => focus.open(task));
    row.append(start);
  }
  if (!selectBatch && task.archived) {
    const restore = element("button", "task-action", "恢复");
    restore.type = "button";
    restore.disabled = state.workingTasks.has(task.id);
    restore.setAttribute("aria-label", `恢复：${task.title}`);
    restore.addEventListener("click", () => void changeArchive(task, false, "workspace-message"));
    row.append(restore);
  }
  return row;
}

function renderTaskList(id, tasks, emptyText, options) {
  const list = byId(id);
  list.replaceChildren(...(tasks.length
    ? tasks.map((task) => taskRow(task, options))
    : [element("li", "empty-state", emptyText)]));
}

const accountMenu = byId("account-menu");
document.addEventListener("click", (event) => {
  if (accountMenu.open && !accountMenu.contains(event.target)) accountMenu.open = false;
});
accountMenu.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !accountMenu.open) return;
  event.preventDefault();
  accountMenu.open = false;
  accountMenu.querySelector("summary").focus();
});
accountMenu.addEventListener("focusout", (event) => {
  if (event.relatedTarget && !accountMenu.contains(event.relatedTarget)) accountMenu.open = false;
});

function shortDay(key) {
  if (!key) return "待安排";
  if (key === state.day) return "今天";
  if (key === dateKey(plusDays(dateFromKey(state.day), 1))) return "明天";
  if (key === dateKey(plusDays(dateFromKey(state.day), -1))) return "昨天";
  return key.slice(0, 4) === state.day.slice(0, 4) ? dateLabel(key) : key;
}

function updateComposerDay() {
  byId("composer-label").textContent = shortDay(byId("task-date").value);
}
byId("task-date").addEventListener("input", updateComposerDay);
byId("task-date").addEventListener("change", updateComposerDay);

function selectPlanDay(key) {
  if (!state.user || key.length !== 10 || key.startsWith("0000") || key === state.planDay) return;
  const direction = key > state.planDay ? 1 : -1;
  state.planDay = key;
  byId("task-date").value = key;
  byId("completed-tasks-fold").open = false;
  if (state.view !== "today") return;
  renderToday();
  if (window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    byId("today-tasks").animate?.([
      { opacity: .64, transform: `translateX(${direction * 6}px)` },
      { opacity: 1, transform: "none" }
    ], { duration: 170, easing: "ease-out" });
  }
}

const dayChoices = byId("day-choices");
function movePlanDay(offset) {
  selectPlanDay(dateKey(plusDays(dateFromKey(state.planDay), offset)));
}
byId("day-prev").addEventListener("click", () => movePlanDay(-7));
byId("day-next").addEventListener("click", () => movePlanDay(7));
byId("day-reset").addEventListener("click", () => {
  selectPlanDay(state.day);
  dayChoices.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
});
byId("open-day-calendar").addEventListener("click", () => {
  state.calendarDay = state.planDay;
  showView("week");
});
dayChoices.addEventListener("click", (event) => {
  const choice = event.target.closest("button[data-date]");
  if (choice) selectPlanDay(choice.dataset.date);
});
dayChoices.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (!step) return;
  event.preventDefault();
  movePlanDay(step);
  dayChoices.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
});

function renderDayChoices() {
  const first = mondayOf(dateFromKey(state.planDay));
  const count = new Map();
  for (const task of state.tasks) {
    if (task.archived || !task.plannedDate) continue;
    count.set(task.plannedDate, (count.get(task.plannedDate) ?? 0) + 1);
  }
  if (dayChoices.firstElementChild?.dataset.date !== dateKey(first)) {
    const choices = Array.from({ length: 7 }, (_, index) => {
      const date = plusDays(first, index);
      const button = element("button", "day-choice");
      button.type = "button";
      button.dataset.date = dateKey(date);
      button.append(element("span", "", dayNames[date.getDay()]), element("strong", "", date.getDate()));
      return button;
    });
    dayChoices.replaceChildren(...choices);
  }
  for (const button of dayChoices.children) {
    const key = button.dataset.date;
    const selected = key === state.planDay;
    const total = count.get(key) ?? 0;
    button.setAttribute("aria-pressed", String(selected));
    if (key === state.day) button.setAttribute("aria-current", "date");
    else button.removeAttribute("aria-current");
    button.tabIndex = selected ? 0 : -1;
    button.classList.toggle("has-plan", total > 0);
    const label = dateLabel(key) + "，" + total + " 项计划";
    button.setAttribute("aria-label", label);
    button.title = label;
  }
}

function renderProgress(onDay, pending, inbox, attention, isToday) {
  const done = onDay.filter((task) => task.completed).length;
  const total = onDay.length;
  const ratio = total ? done / total : 0;
  byId("report-heading").textContent = isToday ? "今日计划" : "当日计划";
  byId("overview-pending").textContent = pending;
  byId("report-secondary-label").textContent = isToday ? "待安排" : "已完成";
  byId("report-secondary-value").textContent = isToday ? inbox : done;
  byId("overview-attention").textContent = attention;
  byId("overview-attention-stat").hidden = !isToday;
  byId("overview-attention-stat").classList.toggle("has-attention", attention > 0);
  const progress = byId("overview-progress");
  progress.max = Math.max(1, total);
  progress.value = done;
  progress.hidden = !total;
  const value = byId("overview-progress-value");
  value.classList.toggle("no-plans", !total);
  if (total) value.replaceChildren(element("strong", "", done), element("span", "", " / " + total));
  else value.textContent = "暂无计划";
  byId("report-caption").textContent = !total ? "从一件小事开始" : done === total ? "计划全部完成" : "已完成计划";
  const percent = Math.round(ratio * 100);
  byId("dial-value").replaceChildren(document.createTextNode(total ? String(percent) : "—"), element("small", "", total ? "%" : ""));
  byId("dial-meter").setAttribute("stroke-dashoffset", String(100 * (1 - ratio)));
  byId("dial-meter").setAttribute("opacity", done ? "1" : "0");
}

function renderToday() {
  const key = state.planDay ?? state.day;
  const selected = dateFromKey(key);
  const isToday = state.day === key;
  const title = shortDay(key);
  const nearby = ["今天", "昨天", "明天"].includes(title);
  byId("today-title").textContent = nearby ? title : dateLabel(key);
  byId("today-date").textContent = (nearby ? displayDate.format(selected) + " · " : key.slice(0,4) !== state.day.slice(0,4) ? key.slice(0,4) + " 年 · " : "") +
    "星期" + dayNames[selected.getDay()].slice(1);
  byId("day-reset").hidden = isToday;
  byId("planner-open").hidden = !isToday;
  byId("open-day-calendar").hidden = isToday;
  byId("today-tasks-title").textContent = isToday ? "今日任务" : "当日任务";
  byId("completed-tasks-title").textContent = isToday ? "今天已完成" : "当日计划已完成";
  byId("today-view").classList.toggle("other-day", !isToday);
  renderDayChoices();
  updateComposerDay();
  const active = state.tasks.filter((task) => !task.completed && !task.archived);
  const onDay = state.tasks.filter((task) => !task.archived && task.plannedDate === key);
  const planned = onDay.filter((task) => !task.completed).sort(todayOrder);
  const finished = (isToday ? state.tasks.filter((task) => task.completed && !task.archived && completedDay(task) === key)
    : onDay.filter((task) => task.completed)).sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const estimated = planned.filter(({ estimateMinutes }) => estimateMinutes);
  const minutes = estimated.reduce((total, task) => total + task.estimateMinutes, 0);
  const attention = isToday ? active.filter(needsAttention).sort(todayOrder) : [];
  const unknown = planned.length - estimated.length;
  byId("day-task-count").textContent = planned.length;
  byId("today-subtitle").textContent = minutes ? "预计 " + minutes + " 分钟" + (unknown ? " · 另 " + unknown + " 项未估时" : "") : "";
  const inbox = active.filter((task) => !task.plannedDate && !needsAttention(task)).sort(todayOrder);
  renderProgress(onDay, planned.length, inbox.length, attention.length, isToday);
  const upcoming = active.filter((task) => task.plannedDate > state.day && !needsAttention(task)).sort(compareTasks);
  byId("completed-fold-count").textContent = finished.length + " 项";
  byId("inbox-fold-count").textContent = inbox.length + " 项";
  byId("upcoming-fold-count").textContent = upcoming.length + " 项";
  byId("completed-tasks-fold").hidden = !finished.length;
  byId("continuation-title").closest("section").hidden = !isToday || (!inbox.length && !upcoming.length);
  byId("inbox-tasks-fold").hidden = !inbox.length;
  byId("upcoming-tasks-fold").hidden = !upcoming.length;
  byId("attention-panel").hidden = attention.length === 0;
  byId("attention-more").hidden = attention.length <= 5;
  byId("attention-title").textContent = "需要处理" + (attention.length > 5 ? "（" + attention.length + "）" : "");
  renderTaskList("attention-tasks", attention.slice(0, 5), "", { includeDate: true });
  renderTaskList("today-tasks", planned, onDay.length ? "这一天的计划都完成了。" : "还没有安排，在上方记下第一件事。", { allowFocus: true });
  renderTaskList("inbox-tasks", inbox.slice(0, 5), "没有待安排的任务。");
  renderTaskList("upcoming-tasks", upcoming.slice(0, 5), "没有已安排的后续任务。", { includeDate: true });
  byId("inbox-more").hidden = inbox.length <= 5;
  byId("upcoming-more").hidden = upcoming.length <= 5;
  renderTaskList("completed-tasks", finished, "还没有完成记录。");
}

const catalogFields = ["catalog-search", "catalog-status", "catalog-list", "catalog-priority", "catalog-sort"];
const catalogTools = byId("catalog-tools");
const catalogFilterToggle = byId("catalog-filter-toggle");

function setCatalogFilters(open) {
  catalogFilterToggle.setAttribute("aria-expanded", String(open));
  byId("catalog-filter-fields").hidden = !open;
}

catalogFilterToggle.addEventListener("click", () => setCatalogFilters(byId("catalog-filter-fields").hidden));
byId("catalog-filter-fields").addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing) return;
  setCatalogFilters(false);
  catalogFilterToggle.focus();
});

// Return dialog focus to the visible trigger, even when a tool is inside the closed disclosure.
function closeCatalogTools() {
  catalogTools.open = false;
  catalogTools.querySelector("summary").focus({ preventScroll: true });
}
catalogTools.addEventListener("click", (event) => {
  if (catalogTools.open && event.target.closest("button")) closeCatalogTools();
}, true);
catalogTools.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && catalogTools.open) closeCatalogTools();
});
for (const name of ["click", "focusin"]) {
  document.addEventListener(name, (event) => {
    if (catalogTools.open && !catalogTools.contains(event.target)) catalogTools.open = false;
  });
}

function taskLists() {
  return [...state.lists].sort((a, b) => a.localeCompare(b, "zh-CN"));
}

function findGoal(id) {
  return id ? state.goals.find((goal) => goal.id === id) : null;
}

function resetCatalog(scope = "open") {
  catalogTools.open = false;
  setCatalogFilters(false);
  byId("catalog-search").value = "";
  byId("catalog-status").value = scope;
  byId("catalog-list").value = "";
  byId("catalog-priority").value = "";
  byId("catalog-sort").value = "deadline";
  state.catalogLimit = 50;
  state.catalogGoal = null;
}

function catalogScope(task, scope) {
  if (scope === "archived") return task.archived;
  if (scope === "all") return !task.archived || Boolean(state.catalogGoal);
  if (task.archived) return false;
  if (scope === "completed") return task.completed;
  if (task.completed) return false;
  if (scope === "attention") return needsAttention(task);
  if (scope === "inbox") return !task.plannedDate;
  if (scope === "upcoming") return task.plannedDate > state.day;
  return true;
}

function renderCatalog() {
  const listSelect = byId("catalog-list");
  const previousList = listSelect.value;
  const listNames = taskLists();
  const listKey = JSON.stringify(listNames);
  if (listSelect.dataset.lists !== listKey) {
    listSelect.replaceChildren(new Option("所有清单", ""), new Option("未分类", "unlisted"),
      ...listNames.map((name) => new Option(name, `list:${name}`)));
    listSelect.value = [...listSelect.options].some(({ value }) => value === previousList) ? previousList : "";
    listSelect.dataset.lists = listKey;
  }
  byId("catalog-list-hint").hidden = listNames.length > 0;
  const selectedGoal = findGoal(state.catalogGoal);
  byId("catalog-goal-filter").hidden = !selectedGoal;
  byId("catalog-goal-label").textContent = selectedGoal ? `目标 · ${selectedGoal.title}` : "";
  const [query, scope, list, priority, sort] = catalogFields.map((id) => byId(id).value);
  const keywords = query.normalize("NFKC").toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const tasks = state.tasks.filter((task) => {
    if (!catalogScope(task, scope) || priority && task.priority !== priority) return false;
    if (selectedGoal && task.goalId !== selectedGoal.id) return false;
    if (list === "unlisted" && task.list || list.startsWith("list:") && task.list !== list.slice(5)) return false;
    const words = [task.title, ...taskSearchFields(task,state.day), findGoal(task.goalId)?.title]
      .filter(Boolean).join(" ").normalize("NFKC").toLocaleLowerCase();
    return keywords.every((keyword) => words.includes(keyword));
  });
  const order = {
    deadline: (a, b) => deadlineOrder(a, b) || priorityOrderByTask(a, b) || compareTasks(a, b),
    priority: (a, b) => priorityOrderByTask(a, b) || deadlineOrder(a, b) || compareTasks(a, b),
    plan: compareTasks,
    created: (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  };
  tasks.sort(order[sort]);
  const count = byId("catalog-count");
  const activeFilters = [
    scope !== "open" && byId("catalog-status").selectedOptions[0].text,
    list && listSelect.selectedOptions[0].text,
    priority && `${byId("catalog-priority").selectedOptions[0].text}优先级`,
    sort !== "deadline" && byId("catalog-sort").selectedOptions[0].text,
  ].filter(Boolean);
  const badge = byId("catalog-filter-number");
  badge.hidden = !activeFilters.length;
  badge.textContent = activeFilters.length ? String(activeFilters.length) : "";
  catalogFilterToggle.title = activeFilters.length ? activeFilters.join(" · ") : "按范围、清单、优先级筛选或排序";
  const total = tasks.length > state.catalogLimit ? `显示 ${state.catalogLimit} 项，共 ${tasks.length} 项` : `${tasks.length} 项`;
  const label = [scope === "open" && "未完成", ...activeFilters, total].filter(Boolean).join(" · ");
  if (count.textContent !== label) count.textContent = label;
  byId("catalog-clear").hidden = !query && !activeFilters.length;
  byId("catalog-more").hidden = tasks.length <= state.catalogLimit;
  const empty = scope === "archived" && !keywords.length && !list && !priority ? "归档任务会出现在这里，可以随时恢复。" : "没有符合当前筛选的任务。";
  const displayed = tasks.slice(0, state.catalogLimit);
  bulkTasks?.renderVisible(displayed);
  const board = state.catalogMode === "board" && !bulkTasks?.active;
  byId("catalog-list-mode").setAttribute("aria-pressed", String(!board));
  byId("catalog-board-mode").setAttribute("aria-pressed", String(board));
  byId("catalog-board-mode").disabled = Boolean(bulkTasks?.active);
  byId("catalog-board-mode").title = bulkTasks?.active ? "退出批量改期后可切换到看板" : "按计划状态分组查看";
  byId("catalog-tasks").hidden = board;
  byId("bulk-tasks").hidden = board;
  byId("catalog-tasks").closest(".catalog-panel").dataset.mode = board ? "board" : "list";
  if (board) {
    byId("catalog-tasks").replaceChildren();
    taskBoard?.render({ tasks: displayed.map((task) => ({ ...task, goalTitle: findGoal(task.goalId)?.title || "" })),
      today: state.day, visible: true, scope, working: state.workingTasks });
  } else {
    taskBoard?.render({ tasks: [], today: state.day, visible: false });
    renderTaskList("catalog-tasks", displayed, empty, { includeDate: true, allowFocus: true, selectBatch: bulkTasks?.active });
  }
}

function setCatalogMode(mode) {
  if (!state.user || state.catalogMode === mode || (mode === "board" && bulkTasks?.active)) return;
  state.catalogMode = mode;
  try { localStorage.setItem(`workbench.catalog.mode.${state.user.username}`, mode); } catch {}
  renderCatalog();
}

function openCatalog(scope, list = "") {
  resetCatalog(scope);
  showView("tasks");
  if (list && taskLists().includes(list)) {
    byId("catalog-list").value = `list:${list}`;
    renderCatalog();
  }
  byId("catalog-search").focus();
}

function openGoalTasks(id) {
  resetCatalog("all");
  state.catalogGoal = id;
  showView("tasks");
  byId("catalog-search").focus();
}

function weekItem(task, day) {
  const item = element("li", `week-item${task.completed ? " is-completed" : ""}`);
  const edit = element("button", "week-task-title", task.title);
  edit.type = "button";
  edit.setAttribute("aria-label", `编辑：${task.title}`);
  edit.addEventListener("click", () => openEditor(task));
  const row = element("div", "week-task-content");
  if(task.slot && task.plannedDate===day)row.append(element("span","task-meta",task.slot.startTime));
  row.append(edit);
  if (task.dueDate === day) row.append(element("span", "task-meta", task.dueTime ? `截止 ${task.dueTime}` : "当天截止"));
  item.append(taskCheckbox(task), row);
  return item;
}

function periodLabel(start, end) {
  return `${displayDate.format(start)} – ${displayDate.format(end)}`;
}

function selectCalendarDay(key) {
  if (key === state.calendarDay || key.length !== 10 || key.startsWith("0000")) return;
  state.calendarDay = key;
  const isMonth = state.calendarMode === "month";
  const grid = byId(isMonth ? "month-days" : "week-days");
  const button = grid.querySelector(`button[data-day="${key}"]`);
  if (!button || button.classList.contains("outside")) {
    renderCalendar();
    return;
  }
  grid.querySelector('button[data-day][aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  if (isMonth) renderMonthDetails();
  else { renderAgenda();syncTimeBlocks(); }
}

function bindCalendarDay(button, key) {
  button.type = "button";
  button.dataset.day = key;
  button.setAttribute("aria-pressed", String(key === state.calendarDay));
  if (key === state.day) button.setAttribute("aria-current", "date");
  button.addEventListener("click", () => selectCalendarDay(key));
}

function renderWeek() {
  const weekStart = mondayOf(dateFromKey(state.calendarDay));
  byId("week-range").textContent = periodLabel(weekStart, plusDays(weekStart, 6));
  const days = Array.from({ length: 7 }, (_, offset) => {
    const day = plusDays(weekStart, offset);
    if (day.getFullYear() > 9999) return element("div", "");
    const key = dateKey(day);
    const column = element("section", `week-day${key === state.day ? " is-today" : ""}`);
    const title = element("h3", "week-day-title");
    const select = element("button", "week-day-select");
    const weekday = dayNames[day.getDay()];
    select.append(element("span", "", weekday), element("strong", "", day.getDate()));
    bindCalendarDay(select, key);
    select.setAttribute("aria-controls", "time-blocks-calendar");
    select.setAttribute("aria-label", `${weekday} ${dateLabel(key)}，查看当天日程`);
    title.append(select);
    const tasks = calendarTasks(key);
    if(tasks.length)select.classList.add("has-plans");
    const list = element("ul", "week-list");
    list.append(...tasks.map((task) => weekItem(task, key)));
    const add = element("button", "week-add");
    add.append(element("span", "", "添加任务"));
    add.title = dateLabel(key) + "添加任务";
    add.type = "button";
    add.setAttribute("aria-label", `${dateLabel(key)}添加任务`);
    add.addEventListener("click", () => createFromEditor(key));
    column.append(title, list, add);
    return column;
  });
  byId("week-days").replaceChildren(...days);
  renderAgenda();
}

function renderAgenda(){
  const key=state.calendarDay;
  const tasks=calendarTasks(key);
  const heading=element("div","panel-heading");
  const add=element("button","text-button","＋ 添加任务");
  add.type="button";add.onclick=()=>createFromEditor(key);
  heading.append(element("strong","",dateLabel(key)),add);
  const list=element("ul","week-list");
  list.append(...tasks.map(t=>weekItem(t,key)));
  byId("mobile-agenda").replaceChildren(heading,tasks.length?list:element("p","review-muted","当天还没有任务"));
}

function calendarTasks(day) {
  return state.tasks.filter((task) => !task.archived && (task.plannedDate === day || task.dueDate === day))
    .sort((a, b) => Number(a.completed) - Number(b.completed) || todayOrder(a, b));
}

function renderMonth() {
  const selected = dateFromKey(state.calendarDay);
  const first = new Date(selected);
  first.setDate(1);
  const end = new Date(first);
  end.setMonth(first.getMonth() + 1, 0);
  const monthStart = mondayOf(first);
  const daysShown = Math.ceil(((first.getDay() + 6) % 7 + end.getDate()) / 7) * 7;
  byId("week-range").textContent = `${selected.getFullYear()} 年 ${selected.getMonth() + 1} 月`;
  const days = Array.from({ length: daysShown }, (_, offset) => {
    const date = plusDays(monthStart, offset);
    if (date.getFullYear() > 9999) return element("div", "month-day outside");
    const key = dateKey(date);
    const tasks = calendarTasks(key);
    const deadlineCount = tasks.filter((task) => !task.completed && task.dueDate === key).length;
    const button = element("button", "month-day");
    bindCalendarDay(button, key);
    button.classList.toggle("outside", date.getMonth() !== first.getMonth());
    button.classList.toggle("is-today", key === state.day);
    button.setAttribute("aria-label", `${dateLabel(key)}，${tasks.length} 项任务${deadlineCount ? `，${deadlineCount} 项截止` : ""}`);
    button.append(element("span", "month-number", String(date.getDate())));
    if (tasks.length) button.append(element("span", deadlineCount ? "month-count has-deadline" : "month-count", `${tasks.length} 项`));
    return button;
  });
  const weekdays = [...dayNames.slice(1), dayNames[0]].map((name) => element("span", "month-weekday", name));
  byId("month-days").replaceChildren(...weekdays, ...days);
  renderMonthDetails();
}

function renderMonthDetails() {
  byId("month-date").textContent = dateLabel(state.calendarDay);
  renderTaskList("month-tasks", calendarTasks(state.calendarDay), "这天还没有计划或截止事项。", { includeDate: true });
  syncTimeBlocks();
}

function syncTimeBlocks() {
  timeBlocks?.setContext({ user: state.user?.username ?? null, today: state.day, calendarDate: state.calendarDay,
    visibleToday: state.view === "today", visibleCalendar: state.view === "week" });
}

function renderCalendar() {
  const isMonth = state.calendarMode === "month";
  const grid = byId(isMonth ? "month-days" : "week-days");
  const focusDate = grid.contains(document.activeElement) && document.activeElement.hasAttribute("data-day");
  byId("week-days").hidden = isMonth;
  byId("month-panel").hidden = !isMonth;
  byId("calendar-week").setAttribute("aria-pressed", String(!isMonth));
  byId("calendar-month").setAttribute("aria-pressed", String(isMonth));
  for (const [id, direction] of [["week-previous", "上"], ["week-next", "下"]]) {
    const control = byId(id);
    control.title = direction + (isMonth ? "一月" : "一周");
    control.setAttribute("aria-label", control.title);
  }
  if (isMonth) renderMonth();
  else { renderWeek(); syncTimeBlocks(); }
  if (focusDate) grid.querySelector('button[data-day][aria-pressed="true"]')?.focus();
}

function render() {
  if (recentCompletion && !canUndoCompletion()) dismissCompletion();
  const context = { user: state.user?.username ?? null, today: state.day };
  habits?.setContext({ ...context, visible: state.view === "today" });
  journal?.setContext({ ...context, visible: state.view === "review" });
  goalsPanel?.setContext({ ...context, visible: state.view === "review", goals: state.goals, tasks: state.tasks });
  timeBudget?.setContext({ ...context, visible: state.view === "today", tasks: state.tasks });
  templates?.setContext({ ...context, visible: state.view === "tasks", tasks: state.tasks });
  if (state.view !== "week") syncTimeBlocks();
  resources?.setContext({ user: context.user, visible: state.view === "tasks" });
  growthTrends?.setContext({ ...context, visible: state.view === "review", tasks: state.tasks });
  if (state.view !== "tasks") taskBoard?.render({ tasks: [], today: state.day, visible: false });
  quickFinder?.refresh();
  if (state.view === "today") renderToday();
  if (state.view === "tasks") renderCatalog();
  if (state.view === "week") renderCalendar();
  if (state.view === "review") renderReview({
    tasks: state.tasks, today: state.day,
    weekOffset: state.reviewWeekOffset,
    onWeekChange: (offset) => { state.reviewWeekOffset = Math.min(0, offset); render(); },
    onOpenTask: (id) => { const task = state.tasks.find((entry) => entry.id === id); if (task) openEditor(task); },
    onTomorrow: date => {
      selectPlanDay(date);
      showView("today");
      byId("task-date").value = date;
      updateComposerDay();
      byId("task-title").focus({preventScroll:true});
    },
    onMove: async (task, date) => {
      if (state.workingTasks.has(task.id)) return;
      const saved = await saveTask(`/api/tasks/${task.id}`, "PATCH",
        {plannedDate: date, expectedUpdatedAt: task.updatedAt}, task.id, "workspace-message");
      if (!saved) void refreshTasks();
    },
  });
}

async function refreshTasks() {
  if (!state.user || state.reading || state.writes || document.hidden) return;
  const version = state.accountVersion;
  const changes = state.changes;
  state.reading = true;
  try {
    const { transferVersion=2, tasks, lists = [...new Set(tasks.map(({ list }) => list).filter(Boolean))], goals = [] } = await api("/api/tasks");
    if (version !== state.accountVersion || changes !== state.changes) return;
    tasks.sort(compareTasks);
    const day = dateKey(new Date());
    if (!window.cloudPending || JSON.stringify(tasks) !== JSON.stringify(state.tasks) || JSON.stringify(lists) !== JSON.stringify(state.lists)
      || JSON.stringify(goals) !== JSON.stringify(state.goals) || day !== state.day) {
      if (state.day !== day && byId("task-date").value === state.day && !byId("task-title").value) {
        byId("task-date").value = day;
      }
      if (state.calendarDay === state.day) state.calendarDay = day;
      if (state.planDay === state.day) state.planDay = day;
      state.day = day;
      state.tasks = tasks;
      const account=state.user?.username;
      window.cloudPending=()=>!account||state.user?.username!==account?null:{
        user:account,transferVersion,
        items:state.tasks.filter(t=>!t.completed&&!t.archived).map(t=>({
          title:t.title,date:t.plannedDate||'',notes:t.notes||'',
          hour:t.slot?.startTime||'',group:t.list||'',
          steps:(t.checklist||[]).map(s=>({name:s.title,done:s.completed}))
        }))
      };
      window.workbenchToday=()=>!account||state.user?.username!==account?null:state.tasks
        .filter(t=>!t.completed&&!t.archived&&(t.plannedDate===state.day||t.dueDate===state.day))
        .map(t=>[t.plannedDate===state.day&&t.slot?.startTime||t.dueDate===state.day&&t.dueTime||"",t.title])
        .sort((a,b)=>(a[0]||"99").localeCompare(b[0]||"99"));
      window.workbenchCalendar=()=>!account||state.user?.username!==account ? null :
        [account,state.tasks.flatMap(t=>{
          if(t.archived||t.completed)return [];
          const slot=t.slot?.startTime&&t.plannedDate;
          const date=slot?t.plannedDate:t.dueDate, time=slot?t.slot.startTime:t.dueTime;
          const mins=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
          return date&&time?[[t.id,t.title,date,time,slot&&t.slot.endTime?mins(t.slot.endTime)-mins(time):t.estimateMinutes||30]]:[];
        })];
      state.lists = lists;
      state.goals = goals;
      focus?.refresh();
      listManager?.refresh();
      render();
    }
    syncStatus("已同步", "connected");
  } catch (error) {
    if (version !== state.accountVersion || changes !== state.changes) return;
    if (error.status === 401) showAuth("登录已过期，请重新登录。");
    else syncStatus("连接中断", "error");
  } finally {
    state.reading = false;
  }
}

async function saveTask(path, method, payload, taskId, errorTarget) {
  const version = state.accountVersion;
  state.changes++;
  state.writes++;
  if (taskId) state.workingTasks.add(taskId);
  if (errorTarget) message(errorTarget, "");
  syncStatus("正在保存", "pending");
  let connectionLost = false;
  try {
    let result;
    try {result=await api(path,method,payload);}
    catch(error){
      if(path!=="/api/tasks/scheduled"||version!==state.accountVersion||error.status!==409||!error.message.includes("时段冲突"))throw error;
      if(!confirm(`${payload.slot.startTime}–${payload.slot.endTime} 已有安排，仍要同时添加「${payload.title}」吗？`))return false;
      result=await api(path,method,{...payload,allowOverlap:true});
    }
    const {task,nextTask,removedNextTaskId}=result;
    if (version !== state.accountVersion) return false;
    const tasks = state.tasks.filter(({ id }) => id !== task.id && id !== nextTask?.id && id !== removedNextTaskId);
    state.tasks = (nextTask ? [...tasks, task, nextTask] : [...tasks, task]).sort(compareTasks);
    if (task.list && !state.lists.includes(task.list)) state.lists = [...state.lists, task.list];
    if (payload.slot) timeBlocks?.refresh();
    focus?.refresh();
    return true;
  } catch (error) {
    if (version !== state.accountVersion) return false;
    if (error.status === 401) showAuth("登录已过期，请重新登录。");
    else if (errorTarget) message(errorTarget, error.message);
    connectionLost = error.status === 0;
    if (!errorTarget) throw error;
    return false;
  } finally {
    state.writes--;
    if (taskId) state.workingTasks.delete(taskId);
    if (version === state.accountVersion) {
      syncStatus(connectionLost ? "连接中断" : state.writes ? "正在保存" : "已同步", connectionLost ? "error" : state.writes ? "pending" : "connected");
      render();
    }
  }
}

async function saveList(method, payload) {
  const version = state.accountVersion;
  const currentFilter = byId("catalog-list").value;
  state.changes++;
  state.writes++;
  syncStatus("正在保存", "pending");
  let connectionLost = false;
  try {
    const { lists, changedTasks = [] } = await api("/api/lists", method, payload);
    if (version !== state.accountVersion) return;
    const changes = new Map(changedTasks.map((task) => [task.id, task]));
    state.tasks = state.tasks.map((task) => changes.get(task.id) ?? task);
    state.lists = lists;
    render();
    if (method === "PATCH" && currentFilter === `list:${payload.name}` && lists.includes(payload.newName)) {
      byId("catalog-list").value = `list:${payload.newName}`;
      renderCatalog();
    }
  } catch (error) {
    if (version === state.accountVersion && error.status === 401) showAuth("登录已过期，请重新登录。");
    connectionLost = error.status === 0;
    throw error;
  } finally {
    state.writes--;
    if (version === state.accountVersion) {
      syncStatus(connectionLost ? "连接中断" : state.writes ? "正在保存" : "已同步", connectionLost ? "error" : state.writes ? "pending" : "connected");
      void refreshTasks();
    }
  }
}

let transferring=false;
window.copyToCloud=async(user,rows)=>{
  if(transferring)return;
  const current=window.cloudPending?.();
  if(!current||current.user!==user)return alert('账号已变化，请重新预览。');
  if(rows.some(t=>t.notes.length>2000||t.title.length>240))return alert('任务名称或备注过长，未复制。');
  const rich=current.transferVersion===3;
  const signature=t=>JSON.stringify([t.title.trim(),t.date,rich?t.hour||'':'']);
  const known=new Set(current.items.map(signature));
  const entries=[];
  for(const t of rows){
    const sig=signature(t);
    if(known.has(sig))return alert('存在重复任务，请重新预览。');
    known.add(sig);
    const entry={id:createTaskId(),type:'create',title:t.title,plannedDate:t.date||null,notes:t.notes};
    if(rich){
      entry.list=t.group||'';
      entry.checklist=(t.steps||[]).map(s=>({id:createTaskId(),title:s.name,completed:s.done}));
      if(entry.list.length>80||entry.checklist.length>30||entry.checklist.some(s=>s.title.length>240))
        return alert('请将清单名缩至 80 字内、步骤缩至 30 条以内，每条最多 240 字。');
      if(t.hour){
        const end=Number(t.hour.slice(0,2))*60+Number(t.hour.slice(3))+30;
        if(!t.date||end>=1440)return alert('「'+t.title+'」需要计划日期和当天完整的 30 分钟时段，请调整后重试。');
        entry.estimateMinutes=30;
        entry.slot={startTime:t.hour,endTime:[Math.floor(end/60),end%60].map(x=>String(x).padStart(2,'0')).join(':')};
      }
    }
    entries.push(entry);
  }
  if(new TextEncoder().encode(JSON.stringify(entries)).length>32500)return alert('本批内容较多，请分批复制。');
  transferring=true;
  try{
    await savePlan('apply',{id:createTaskId(),entries});
    alert('已复制 '+rows.length+' 项到云端');
  }catch(e){alert(e.status===409?'时段冲突，本批未保存。调整时间或取消勾选冲突项后重试。':e.status===400?e.message:'未确认复制结果，请刷新检查后再试。')}
  finally{transferring=false}
};
async function savePlan(action, payload) {
  const version = state.accountVersion;
  state.changes++;
  state.writes++;
  syncStatus("正在保存", "pending");
  try {
    const result = await api(`/api/plans/${action}`, "POST", payload);
    if (version !== state.accountVersion) throw new RequestError(401, "请重新登录后确认安排。");
    timeBlocks?.refresh();
    return result;
  } catch (error) {
    if (version === state.accountVersion && error.status === 401) showAuth("登录已过期，请重新登录。");
    throw error;
  } finally {
    state.writes--;
    if (version === state.accountVersion) void refreshTasks();
  }
}

const notice = byId("completion-notice");
const undoButton = byId("completion-undo");
let recentCompletion = null;
let noticeTimer;

function dismissCompletion() {
  clearTimeout(noticeTimer);
  recentCompletion = null;
  notice.hidden = true;
  byId("completion-text").textContent = "";
}

function canUndoCompletion() {
  return recentCompletion && state.tasks.some((task) => task.id === recentCompletion.id &&
    task.completed && !task.archived && task.updatedAt === recentCompletion.updatedAt);
}

function scheduleDismiss() {
  clearTimeout(noticeTimer);
  if (!notice.matches(":hover, :focus-within")) noticeTimer = setTimeout(dismissCompletion, 8000);
}

function showCompletion(task) {
  recentCompletion = { id: task.id, updatedAt: task.updatedAt };
  undoButton.disabled = false;
  notice.hidden = false;
  byId("completion-text").textContent = "已完成 · " + task.title;
  scheduleDismiss();
}

notice.addEventListener("pointerenter", () => clearTimeout(noticeTimer));
notice.addEventListener("pointerleave", scheduleDismiss);
notice.addEventListener("focusin", () => clearTimeout(noticeTimer));
notice.addEventListener("focusout", () => queueMicrotask(scheduleDismiss));
byId("completion-dismiss").addEventListener("click", dismissCompletion);
undoButton.addEventListener("click", async () => {
  if (!canUndoCompletion()) return dismissCompletion();
  const entry = recentCompletion;
  if (state.workingTasks.has(entry.id)) return;
  undoButton.disabled = true;
  const saved = await setCompletion(entry.id, false);
  if (!saved && entry === recentCompletion) {
    undoButton.disabled = false;
    byId("completion-text").textContent = "未能撤销，请重试";
    scheduleDismiss();
  }
});

// Measure only the visible rows of the current list. The server still decides when a task moves.
function visibleRows() {
  const rows = new Map();
  for (const row of document.querySelectorAll(".view:not([hidden]) .task-list > [data-task-id]")) {
    const rect = row.getBoundingClientRect();
    if (rect.height && rect.bottom > 0 && rect.top < innerHeight) {
      rows.set(row.parentElement.id + "/" + row.dataset.taskId, { row, top: rect.top + scrollY });
    }
  }
  return rows;
}

async function setCompletion(id, completed) {
  if (state.workingTasks.has(id)) return false;
  const view = state.view;
  const day = state.planDay;
  const before = window.matchMedia("(prefers-reduced-motion: no-preference)").matches ? visibleRows() : null;
  const saved = await saveTask(`/api/tasks/${id}`, "PATCH",
    { completed, ...(completed && { completionDate: dateKey(new Date()) }) }, id, "workspace-message");
  if (!saved) {
    void refreshTasks();
    return false;
  }
  const task = state.tasks.find((item) => item.id === id);
  if (completed && task?.completed && !task.archived) showCompletion(task);
  if (before && state.view === view && state.planDay === day) {
    for (const [key, { row, top }] of visibleRows()) {
      const delta = (before.get(key)?.top ?? top) - top;
      const returned = !completed && row.dataset.taskId === id;
      if (!returned && (!delta || Math.abs(delta) > 180)) continue;
      row.animate?.([
        { transform: `translateY(${delta}px)`, opacity: returned ? .15 : 1 },
        { transform: "none", opacity: 1 }
      ], { duration: 290, easing: "cubic-bezier(.22,.84,.26,1)" });
    }
  }
  return true;
}

async function changeArchive(task, archived, errorTarget) {
  if (!task || task.draft || state.workingTasks.has(task.id)) return;
  const saved = await saveTask(`/api/tasks/${task.id}`, "PATCH", { archived }, task.id, errorTarget);
  if (saved && state.editing === task) byId("task-dialog").close();
}

const taskDetails = installTaskDetails({
  newId: createTaskId,
  onArchive: (archived) => changeArchive(state.editing, archived, "edit-message"),
});

const optionsBox=byId("resource-options");
byId("pick-resource").onclick=async()=>{
  if(optionsBox.childNodes.length)return optionsBox.replaceChildren();
  const box=element("div","","正在读取…");
  optionsBox.append(box);
  try{
    const {resources}=await featureApi("/api/resources");
    if(!box.isConnected)return;
    const items=resources.filter(r=>!r.archived&&taskLinks(r.url).length);
    box.textContent=items.length?"":"在任务页的资料夹收藏网址后，就能在这里选用。";
    for(const item of items){
      const url=taskLinks(item.url)[0];
      const btn=element("button","text-button",item.title+" · "+new URL(url).host);
      btn.type="button";
      btn.onclick=()=>{
        const notes=byId("edit-notes");
        const next=[notes.value,url].filter(Boolean).join("\n");
        if(taskLinks(notes.value).includes(url)){btn.textContent="已添加";return;}
        if(next.length>notes.maxLength){btn.textContent="备注空间不足";return;}
        notes.value=next;notes.dispatchEvent(new Event("input",{bubbles:true}));
        btn.textContent="已添加 · "+item.title;
      };
      box.append(btn);
    }
  }catch{box.textContent="读取失败，可直接粘贴网址。";}
};
byId("task-dialog").addEventListener("close",()=>optionsBox.replaceChildren());
function openEditor(task) {
  if (byId("task-dialog").open) return;
  state.editing = task;
  byId("task-dialog-title").textContent = task.draft ? "新建任务" : "编辑任务";
  byId("edit-title").value = task.title;
  byId("edit-date").value = task.plannedDate || "";
  byId("edit-start-field").hidden = !task.draft;
  byId("edit-start").value = task.startTime || "";
  const goalId = task.goalId ?? "";
  const choices = state.goals.filter((goal) => !goal.archived || goal.id === goalId);
  const goalSelect = byId("edit-goal");
  const goalVisible = choices.length > 0;
  byId("edit-goal-field").hidden = !goalVisible;
  goalSelect.disabled = !goalVisible;
  goalSelect.replaceChildren(new Option("未关联目标", ""), ...choices.map((goal) => new Option(
    goal.archived ? `${goal.title}（已归档）` : goal.title, goal.id,
  )));
  goalSelect.value = goalId;
  byId("edit-due").value = task.dueDate || "";
  byId("edit-due-time").value = task.dueTime || "";
  byId("edit-due-time").disabled = !task.dueDate;
  byId("edit-estimate").value = task.estimateMinutes ?? "";
  byId("edit-planning-details").open = Boolean(task.dueDate || task.estimateMinutes);
  taskDetails.open(task, taskLists());
  if (state.view === "tasks") byId("edit-task-details").open = true;
  message("edit-message", "");
  byId("task-dialog").showModal();
}

function createFromEditor(plannedDate = null, list = "", goalId = null) {
  openEditor({ draft: true, id: createTaskId(), title: "", plannedDate, list, goalId });
}

function openPlanning(includeAttention) {
  selectPlanDay(state.day);
  showView("today");
  planner.open({ includeAttention });
}

byId("auth-toggle").addEventListener("click", () => {
  setAuthMode(state.authMode === "register" ? "login" : "register");
  byId("auth-username").focus();
});

byId("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  state.accountVersion++;
  const button = byId("auth-submit");
  button.disabled = true;
  byId("auth-toggle").disabled = true;
  message("auth-message", "");
  try {
    const { user } = await api(`/api/${state.authMode}`, "POST", {
      username: byId("auth-username").value.trim(),
      password: byId("auth-password").value,
      ...(state.authMode === "register" && state.inviteRequired && { inviteCode: byId("invite-code").value.trim() }),
    });
    enterWorkspace(user);
  } catch (error) {
    message("auth-message", error.message);
  } finally {
    button.disabled = false;
    byId("auth-toggle").disabled = false;
  }
});

byId("logout-button").addEventListener("click", async () => {
  try {
    await api("/api/logout", "POST", {});
    showAuth();
  } catch (error) {
    if (error.status === 401) showAuth("当前浏览器已切换账号，请重新登录。");
    else message("workspace-message", error.message);
  }
});

const quickTime = byId("quick-time");
const quickDuration = byId("quick-duration");
function syncQuickTime() {
  quickDuration.hidden = !quickTime.value;
}
quickTime.addEventListener("input", syncQuickTime);
byId("task-form").addEventListener("reset", () => queueMicrotask(syncQuickTime));
byId("quick-detail").addEventListener("click", () => {
  openEditor({draft:true, fromQuick:true, id:createTaskId(), title:byId("task-title").value,
    plannedDate:byId("task-date").value || null, startTime:quickTime.value,
    estimateMinutes:quickTime.value ? Number(quickDuration.value) : null});
});
byId("edit-start").addEventListener("change", () => {
  if (byId("edit-start").value) {
    byId("edit-estimate").value ||= "30";
    byId("edit-planning-details").open = true;
  }
});
function appointment(startTime, plannedDate, estimate, target) {
  if (!startTime) return {};
  const [hour, minute] = startTime.split(":").map(Number);
  const estimateMinutes = estimate || 30;
  const end = hour*60 + minute + estimateMinutes;
  if (!plannedDate || end >= 1440) {
    message(target, !plannedDate ? "设了时间，请同时选择日期。" : "这项安排会跨天，请缩短时长或分两次安排。");
    return null;
  }
  const endTime = [Math.floor(end/60), end%60].map(n=>String(n).padStart(2,"0")).join(":");
  return {estimateMinutes,slot:{startTime,endTime}};
}

byId("task-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const titleInput = byId("task-title");
  const title = titleInput.value.trim();
  const plannedDate = byId("task-date").value || null;
  if (!title) {
    message("workspace-message", "请先写下任务名称。");
    titleInput.focus();
    return;
  }
  const timing = appointment(quickTime.value,plannedDate,Number(quickDuration.value),"workspace-message");
  if (!timing) return;
  const key = JSON.stringify([title, plannedDate,timing]);
  if (state.createAttempt?.key !== key) state.createAttempt = { key, id: createTaskId() };
  const button = byId("task-add");
  if (button.disabled) return;
  const initialDay = state.planDay;
  button.disabled = true;
  byId("quick-detail").disabled = true;
  const saved = await saveTask(timing.slot ? "/api/tasks/scheduled" : "/api/tasks", "POST", { id: state.createAttempt.id, title, plannedDate,...timing }, null, "workspace-message");
  byId("quick-detail").disabled = false;
  button.disabled = false;
  if (saved) {
    if (titleInput.value.trim() === title) titleInput.value = "";
    if (quickTime.value === timing.slot?.startTime) { quickTime.value = ""; syncQuickTime(); }
    state.createAttempt = null;
    if (state.view === "today" && state.planDay === initialDay && !titleInput.value && !document.querySelector("dialog[open]")) {
      if (plannedDate && byId("task-date").value === plannedDate) selectPlanDay(plannedDate);
      if (!plannedDate && !byId("task-date").value) {
        selectPlanDay(state.day);
        byId("inbox-tasks-fold").open = true;
      }
      titleInput.focus({ preventScroll: true });
    }
  }
});

byId("task-edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const task = state.editing;
  if (!task || state.workingTasks.has(task.id)) return;
  const title = byId("edit-title").value.trim();
  if (!title) {
    message("edit-message", "请填写任务名称。");
    return;
  }
  const plannedDate = byId("edit-date").value || null;
  const goalInput = byId("edit-goal");
  const goalId = goalInput.disabled ? task.goalId ?? null : goalInput.value || null;
  const dueDate = byId("edit-due").value || null;
  const dueTime = dueDate ? byId("edit-due-time").value || null : null;
  const estimateInput = byId("edit-estimate");
  const estimateMinutes = estimateInput.value ? Number(estimateInput.value) : null;
  if (estimateMinutes !== null && (!Number.isInteger(estimateMinutes) || estimateMinutes < 1 || estimateMinutes > 720)) {
    message("edit-message", "预计用时请填 1–720 之间的整数分钟。");
    estimateInput.focus();
    return;
  }
  let fields;
  try {
    fields = taskDetails.changes(task);
  } catch (error) {
    message("edit-message", error.message);
    return;
  }
  if (title !== task.title) fields.title = title;
  if (plannedDate !== task.plannedDate) fields.plannedDate = plannedDate;
  if (goalId !== (task.goalId ?? null)) {
    fields.goalId = goalId;
    if (!task.draft) fields.expectedGoalId = task.goalId ?? null;
  }
  if (dueDate !== (task.dueDate ?? null)) fields.dueDate = dueDate;
  if (dueTime !== (task.dueTime ?? null)) fields.dueTime = dueTime;
  if (estimateMinutes !== (task.estimateMinutes ?? null)) fields.estimateMinutes = estimateMinutes;
  if (!task.draft && Object.keys(fields).length === 0) {
    byId("task-dialog").close();
    return;
  }
  const timing = task.draft ? appointment(byId("edit-start").value,plannedDate,estimateMinutes,"edit-message") : {};
  if (!timing) return;
  const button = byId("edit-save");
  button.disabled = true;
  const saved = task.draft
    ? await saveTask(timing.slot ? "/api/tasks/scheduled" : "/api/tasks", "POST", { id: task.id, title, plannedDate, dueDate, dueTime, estimateMinutes, list: task.list, goalId, ...timing,
      notes: task.notes ?? "", priority: task.priority ?? "normal", checklist: task.checklist ?? [], ...fields }, task.id, "edit-message")
    : await saveTask(`/api/tasks/${task.id}`, "PATCH", fields, task.id, "edit-message");
  button.disabled = false;
  if (saved && state.editing === task) {
    byId("task-dialog").close();
    if (task.fromQuick) {
      byId("task-title").value = "";
      quickTime.value = "";
      syncQuickTime();
      if (plannedDate) selectPlanDay(plannedDate);
      else { selectPlanDay(state.day); byId("inbox-tasks-fold").open = true; }
      byId("task-date").value = plannedDate || "";
      updateComposerDay();
    }
    if (task.draft && state.view === "tasks") {
      const savedTask = state.tasks.find(({ id }) => id === task.id);
      resetCatalog();
      state.catalogGoal = savedTask?.goalId ?? null;
      renderCatalog();
      if (savedTask?.list && taskLists().includes(savedTask.list)) {
        byId("catalog-list").value = `list:${savedTask.list}`;
        renderCatalog();
      }
    }
  }
});

byId("edit-cancel").addEventListener("click", () => byId("task-dialog").close());
byId("edit-clear-date")?.addEventListener("click", () => { byId("edit-date").value = ""; });
byId("edit-due").addEventListener("change", () => {
  const hasDate = Boolean(byId("edit-due").value);
  const time = byId("edit-due-time");
  time.disabled = !hasDate;
  if (!hasDate) time.value = "";
});
byId("task-dialog").addEventListener("close", () => { if (!byId("task-dialog").open) state.editing = null; });

for (const button of navButtons) button.addEventListener("click", () => {
  if (button.dataset.view === "today") selectPlanDay(state.day);
  showView(button.dataset.view);
});
for (const id of catalogFields) byId(id).addEventListener(id === "catalog-search" ? "input" : "change", () => {
  state.catalogLimit = 50;
  renderCatalog();
});
byId("catalog-clear").addEventListener("click", () => openCatalog("open"));
byId("catalog-list-mode").addEventListener("click", () => setCatalogMode("list"));
byId("catalog-board-mode").addEventListener("click", () => setCatalogMode("board"));
byId("catalog-goal-clear").addEventListener("click", () => {
  state.catalogGoal = null;
  state.catalogLimit = 50;
  renderCatalog();
  byId("catalog-search").focus();
});
byId("catalog-more").addEventListener("click", () => { state.catalogLimit += 50; renderCatalog(); });
byId("catalog-add").addEventListener("click", () => {
  const list = byId("catalog-list").value;
  const goal = findGoal(state.catalogGoal);
  createFromEditor(null, list.startsWith("list:") ? list.slice(5) : "", goal && !goal.archived ? goal.id : null);
});
byId("export-open").addEventListener("click", () => byId("export-dialog").showModal());
byId("export-close").addEventListener("click", () => byId("export-dialog").close());
byId("inbox-more").addEventListener("click", () => openCatalog("inbox"));
byId("upcoming-more").addEventListener("click", () => openCatalog("upcoming"));
byId("attention-plan").addEventListener("click", () => openPlanning(true));
byId("attention-more").addEventListener("click", () => openCatalog("attention"));
byId("month-add").addEventListener("click", () => createFromEditor(state.calendarDay));

function moveCalendar(offset) {
  const date = dateFromKey(state.calendarDay);
  if (state.calendarMode === "month") {
    const day = date.getDate();
    date.setMonth(date.getMonth() + offset + 1, 0);
    date.setDate(Math.min(day, date.getDate()));
  } else {
    date.setDate(date.getDate() + offset * 7);
  }
  selectCalendarDay(dateKey(date));
}

for (const id of ["week-days", "month-days"]) {
  byId(id).addEventListener("keydown", (event) => {
    if (!event.target.dataset.day || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!days) return;
    event.preventDefault();
    const key = dateKey(plusDays(dateFromKey(event.target.dataset.day), days));
    selectCalendarDay(key);
    if (state.calendarDay === key) byId(id).querySelector(`button[data-day="${key}"]`)?.focus();
  });
}
byId("week-previous").addEventListener("click", () => moveCalendar(-1));
byId("week-next").addEventListener("click", () => moveCalendar(1));
byId("week-current").addEventListener("click", () => selectCalendarDay(dateKey(new Date())));
for (const mode of ["week", "month"]) byId(`calendar-${mode}`).addEventListener("click", () => {
  state.calendarMode = mode;
  renderCalendar();
});

document.addEventListener("visibilitychange", () => void refreshTasks());
window.addEventListener("focus", () => void refreshTasks());
window.setInterval(() => void refreshTasks(), 2500);

planner = installPlanner({
  getTasks: () => state.tasks,
  needsAttention,
  getToday: () => state.day,
  getUser: () => state.user?.username ?? null,
  getBudget: (date) => timeBudget?.getBudget(date) ?? null,
  newId: createTaskId,
  applyBatch: (payload) => savePlan("apply", payload),
  undoBatch: (id) => savePlan("undo", { id }),
  getOptions: () => api("/api/plans/options"),
  getBlocks: async date => (await api("/api/blocks?date=" + encodeURIComponent(date))).blocks,
  interpret: (text, today) => api("/api/plans/interpret", "POST", { text, today }),
});

focus = installFocus({
  getTask: (id) => state.tasks.find((task) => task.id === id),
  getToday: () => dateKey(new Date()),
  newId: createTaskId,
  record: async (id, logId, minutes, date) => {
    if (state.workingTasks.has(id)) throw new Error("任务正在同步，请稍后再试。");
    const saved = await saveTask(`/api/tasks/${id}/focus`, "POST", { id: logId, minutes, date }, id, "focus-message");
    if (!saved) void refreshTasks();
    else growthTrends?.refresh();
    return saved;
  },
  recordFree: async (input) => {
    const version = state.accountVersion;
    await featureApi("/api/focus/free", "POST", input);
    if (version !== state.accountVersion) return false;
    growthTrends?.refresh();
    return true;
  },
});

listManager = installLists({
  getLists: taskLists,
  getTasks: () => state.tasks,
  save: saveList,
  viewList: (name) => openCatalog("open", name),
});

async function featureApi(path, method, body) {
  const version = state.accountVersion;
  try {
    return await api(path, method, body);
  } catch (error) {
    if (version === state.accountVersion && error.status === 401) showAuth("登录已过期，请重新登录。");
    throw error;
  }
}

async function saveGoal(method, path, body) {
  const version = state.accountVersion;
  state.changes++;
  state.writes++;
  syncStatus("正在保存", "pending");
  let connectionLost = false;
  try {
    const result = await featureApi(path, method, body);
    if (version !== state.accountVersion) throw new RequestError(401, "请重新登录后编辑目标。");
    const { goal } = result;
    const position = state.goals.findIndex(({ id }) => id === goal.id);
    state.goals = position < 0 ? [...state.goals, goal]
      : state.goals.map((entry, index) => index === position ? goal : entry);
    return result;
  } catch (error) {
    connectionLost = error.status === 0;
    throw error;
  } finally {
    state.writes--;
    if (version === state.accountVersion) {
      syncStatus(connectionLost ? "连接中断" : state.writes ? "正在保存" : "已同步", connectionLost ? "error" : state.writes ? "pending" : "connected");
      render();
      void refreshTasks();
    }
  }
}

habits = installHabits({ api: featureApi, newId: createTaskId });
journal = installJournal({
  api: featureApi,
  hasTask: (id) => state.tasks.some((task) => task.id === id),
  addTask: async ({ id, title, plannedDate }) => {
    const saved = await saveTask("/api/tasks", "POST", { id, title, plannedDate }, id, null);
    if (!saved) throw new RequestError(401, "请重新登录后添加任务。");
  },
});
bulkTasks = installBulkTasks({
  newId: createTaskId,
  getToday: () => state.day,
  applyBatch: (payload) => savePlan("apply", payload),
  undoBatch: (id) => savePlan("undo", { id }),
  rerender: renderCatalog,
});
goalsPanel = installGoals({ api:featureApi, newId: createTaskId, save: saveGoal, viewTasks: openGoalTasks });
timeBudget = installTimeBudget({ api: featureApi, onBudgetChange: () => planner?.refreshBudget() });
templates = installTemplates({
  api: featureApi, newId: createTaskId,
  useTemplate: (source) => {
    const goalId = state.goals.some((goal) => goal.id === state.catalogGoal && !goal.archived) ? state.catalogGoal : null;
    openEditor({
      draft: true, id: createTaskId(), title: source.title, plannedDate: state.day,
      notes: source.notes, priority: source.priority, estimateMinutes: source.estimateMinutes,
      list: state.lists.includes(source.list) ? source.list : "", goalId,
      checklist: source.checklist.map(({ title }) => ({ id: createTaskId(), title, completed: false })),
    });
  },
});
timeBlocks = installTimeBlocks({ api: featureApi, newId: createTaskId, onCalendarDateChange: selectCalendarDay });
function useResource(resource) {
  const source = resource.url && `来源：${resource.url}`;
  const notes = source && source.length <= 2000
    ? [source, resource.note].filter(Boolean).join("\n\n").slice(0, 2000)
    : resource.note || "";
  openEditor({ draft: true, id: createTaskId(), title: resource.title, plannedDate: state.day, notes, list: "" });
}
resources = installResources({ tasks:()=>state.tasks, api: featureApi, newId: createTaskId, useResource });
function jumpPanel(view, id) {
  if (view === "today") selectPlanDay(state.day);
  showView(view);
  revealTool(byId(view+"-view"),id);
  const panel = byId(id);
  const fold = panel.closest("details") || panel.querySelector("details");
  if (fold) fold.open = true;
  const target = fold || panel;
  target.scrollIntoView({block:"start"});
  target.querySelector("summary,button,input")?.focus({preventScroll:true});
}
byId("task-title").addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    byId("quick-detail").click();
  }
});
quickFinder = installQuickFinder({
  data: () => ({ user: state.user?.username ?? null, tasks: state.tasks, goals: state.goals, today: state.day }),
  api: featureApi,
  useResource,
  openTask: (id) => {
    const task = state.tasks.find((entry) => entry.id === id);
    if (task) openEditor(task);
  },
  openGoal: openGoalTasks,
  actions: [
    { id:"quick-plan", title:"快速安排", hint:"填写任务和时间", keywords:"计划 快捷 任务", run:()=>{showView("today");byId("task-title").focus();} },
    { id: "new", title: "新建任务", hint: "记录一个待办", keywords: "添加 任务 新建", run: () => createFromEditor(state.day, "") },
    { id: "plan", title: "帮我安排", hint: "生成计划草稿", keywords: "智能 排程 安排", run: () => openPlanning(true) },
    { id: "focus", title: "自由专注", hint: "开始不关联任务的计时", keywords: "番茄钟 专注 计时", run: () => focus.openFree() },
    { id: "calendar", title: "打开日历", hint: "查看计划与日程", keywords: "周历 月历 时间 日期 日程", run: () => showView("week") },
    { id: "review", title: "打开复盘", hint: "回看成长记录", keywords: "总结 统计 目标 复盘", run: () => showView("review") },
    {id:"detail-plan",title:"详细安排",hint:"接着补充首页草稿",keywords:"高级 任务 子任务",run:()=>byId("quick-detail").click()},
    ...[["budget-fold","可用时间"],["blocks-fold","今日日程"],["habits-fold","习惯打卡"],
        ["journal-panel","复盘笔记"],["goals-panel","目标进度"],["growth-trends","成长趋势"]].map(([id,title])=>{
      const view = id.endsWith("-fold") ? "today" : "review";
      return {id,title,hint:view==="today"?"今天":"复盘",keywords:title,run:()=>jumpPanel(view,id)};
    }),
    {id:"slots",title:"找空档",hint:"查看连续空闲时间",keywords:"日程",run:()=>{jumpPanel("today","blocks-fold");byId("time-blocks-home-find").click();}},
    {id:"board",title:"任务看板",hint:"按状态查看",keywords:"看板",run:()=>{showView("tasks");byId("catalog-board-mode").click();}},
    {id:"lists",title:"清单管理",hint:"整理分类",keywords:"清单",run:()=>{showView("tasks");byId("list-manager-open").click();}},
    {id:"templates",title:"任务模板",hint:"复用任务",keywords:"模板",run:()=>{showView("tasks");byId("templates-entry").querySelector("button")?.click();}},
    {id:"export",title:"导出记录",hint:"周报和任务明细",keywords:"Excel 下载 备份",run:()=>{showView("review");byId("export-open").click();}},
    { id: "resources", title: "打开资料夹", hint: "查找链接与笔记", keywords: "收藏 资料 笔记 链接", run: () => { showView("tasks"); byId("resources-entry").querySelector("button")?.click(); } },
  ],
});
taskBoard = installTaskBoard({
  openTask: (id) => {
    const task = state.tasks.find((entry) => entry.id === id);
    if (task) openEditor(task);
  },
  focusTask: (id) => {
    const task = state.tasks.find((entry) => entry.id === id);
    if (task && !task.completed && !task.archived) focus.open(task);
  },
  moveTask: async (id, plannedDate, expectedUpdatedAt) => {
    if (state.workingTasks.has(id)) return false;
    const saved = await saveTask(`/api/tasks/${id}`, "PATCH", { plannedDate, expectedUpdatedAt }, id, "workspace-message");
    if (!saved) void refreshTasks();
    return saved;
  },
  toggleTask: setCompletion,
});
growthTrends = installGrowthTrends({ api: featureApi });
installCoach({ state, api:featureApi, savePlan, newId:createTaskId,
  draftTask:title=>openEditor({draft:true,id:createTaskId(),title,plannedDate:null}) });

const initialAccountVersion = state.accountVersion;
const toolSheet=element('dialog','tool-sheet');
toolSheet.setAttribute('aria-label','页面工具');
document.body.append(toolSheet);
let density;
try{density=localStorage.getItem('workbench-density')}catch{}
const narrow=matchMedia('(max-width:760px)');
function layoutMode(){
  const compact=density?density==='simple':narrow.matches;
  byId('workspace').classList.toggle('simple',compact);
  for(const page of document.querySelectorAll('.view')){
    page.classList.toggle('expanded-tools',!compact);
    delete page.dataset.panel;
  }
}
layoutMode();narrow.addEventListener('change',()=>{if(!density)layoutMode()});
function revealTool(page,key){
  if(!byId('workspace').classList.contains('simple'))return;
  page.querySelectorAll('.today-side details').forEach(d=>d.classList.toggle('chosen-tool',d.id===key));
  if(page.id==='today-view'&&key!=='ai-inbox')byId('ai-inbox').open=false;
  page.classList.toggle('expanded-tools',!!key);page.dataset.panel=key;
}
const panelActions={
 today:[
  ['找一段空闲时间','blocks-fold','查看今天的日程和空档'],
  ['给今天留出时间','budget-fold','设定今天能用多少分钟'],
  ['打卡今天的习惯','habits-fold','记录一次完成，查看坚持情况'],
  ['查看还没排期的任务','inbox-tasks-fold'],['看看接下来的安排','upcoming-tasks-fold']],
 tasks:[
  ['打开常用网址','#cloud-tools','从任务里找链接，收藏后可以复用'],
  ['一起调整日期','@bulk','勾选几件事，一次改期'],
  ['切换看板或列表','@board','按进度分栏，或回到任务列表'],
  ['整理清单','#list-manager-open'],['套用任务模板','#templates-entry button']],
 week:[
  ['安排未来七天','#smart-week','按空余时间分配任务，确认后生效'],
  ['看看当天的空档','time-blocks-calendar','查看日程，找到能插入任务的时间']],
 review:[
  ['拆解长期目标','#cloud-goals','定个截止日，可选 AI 生成阶段任务'],
  ['看看这周做了什么','review-week','对照每天的计划和实际完成情况'],
  ['安排明天','review-next','把没做完的事接着排下去'],
  ['看成长趋势','growth-trends'],['对比预计和实际用时','review-time'],['导出复盘记录','#export-open']]
};
function showPageTools(view){
  const page=byId(view+'-view'),compact=byId('workspace').classList.contains('simple');
  toolSheet.replaceChildren();
  const head=element('header'),close=element('button','','关闭');
  head.append(element('strong','',byId(view+'-title').textContent+'工具'),close);
  close.onclick=()=>toolSheet.close();toolSheet.append(head);
  const other=element('details');
  other.append(element('summary','','更多操作'));
  function addChoice(label,run,cls='',hint=''){
    const b=element('button',cls,label);b.type='button';b.onclick=()=>{toolSheet.close();run()};
    if(hint){
      const text=element('span');text.append(element('strong','',label),element('small','',hint));
      b.className='intent';b.replaceChildren(text);
    }
    (hint||cls?toolSheet:other).append(b);
  }
  for(const [label,key,hint] of panelActions[view])addChoice(label,()=>{
    if(key.startsWith('#'))return document.querySelector(key)?.click();
    if(key.startsWith('@')){
      revealTool(page,key);
      if(key==='@board')byId(state.catalogMode==='board'?'catalog-list-mode':'catalog-board-mode').click();
      else{byId('catalog-list-mode').click();if(!bulkTasks.active)byId('bulk-tasks').querySelector('button')?.click()}
      return;
    }
    revealTool(page,key);
    const node=byId(key);
    if(node.tagName==='DETAILS')node.open=true;
    const target=key==='review-week'||key==='review-time'||key==='review-next'?node.closest('section')||node:node;
    target.scrollIntoView({block:'start'});
  },'',hint);
  if(other.childElementCount>1)toolSheet.append(other);
  if(compact&&page.dataset.panel)addChoice('收起当前工具',()=>{revealTool(page,'');window.scrollTo(0,0)},'sheet-option');
  addChoice(compact?'切换到完整模式':'切换到简洁模式',()=>{
    density=compact?'full':'simple';try{localStorage.setItem('workbench-density',density)}catch{}
    layoutMode();
  },'sheet-option');
  toolSheet.showModal();
}
toolSheet.onclick=e=>{if(e.target===toolSheet&&e.clientX<toolSheet.getBoundingClientRect().left)toolSheet.close()};
document.addEventListener('coach-reset',()=>toolSheet.close());
for(const view of Object.keys(panelActions)){
  const page=byId(view+'-view'),b=element('button','page-tools','工具');
  b.type='button';b.setAttribute('aria-haspopup','dialog');b.onclick=()=>showPageTools(view);
  page.querySelector('.view-header').append(b);
}
for(const [view,id,label] of [["tasks","cloud-tools","工具中心"],["review","cloud-goals","长期目标"]]){
  const page=byId(view+"-view"), shortcut=element("button","secondary-button cloud-shortcut",label);
  shortcut.type="button";shortcut.id=id;
  page.querySelector(".view-header").append(shortcut);
  shortcut.onclick=()=>{
    if(view==="tasks")return byId("resources-entry").querySelector("button").click();
    revealTool(page,"goals-panel");
    const target=page.querySelector(".goals-disclosure");
    target.open=true;target.scrollIntoView({block:"start"});target.querySelector("summary").focus({preventScroll:true});
  };
}
const smartWeek=element('button','secondary-button cloud-shortcut','智能周计划');
smartWeek.id='smart-week';smartWeek.type='button';
byId('week-title').after(smartWeek);
smartWeek.onclick=()=>{
  const version=state.accountVersion;
  if(!state.user)return;
  weekDraft(state.day,state.tasks.filter(t=>!t.completed&&!t.archived).map(t=>({
    id:t.id,title:t.title,day:t.plannedDate,goal:t.goalId,limit:t.dueDate,version:t.updatedAt,
    fixed:t.slot||t.repeat&&t.repeat!=='none',minutes:t.estimateMinutes
  })),async selected=>{
    if(version!==state.accountVersion)throw Error('登录已变化，请重新打开。');
    await savePlan('apply',{id:createTaskId(),entries:selected.map(({t,day})=>({id:t.id,type:'reschedule',plannedDate:day,expectedUpdatedAt:t.version}))});
  },async date=>(await featureApi('/api/budgets/'+date)).minutes)
};
document.addEventListener('coach-reset',()=>document.querySelector('.week-draft')?.close());
const themeButton=byId("theme-switch");
function theme(dark){
  document.documentElement.classList.toggle("dark",dark);
  themeButton.textContent=dark?"切换到亮色":"切换到暗色";
}
try{theme(localStorage.getItem("growth-theme")==="dark");}catch{theme(false);}
themeButton.onclick=()=>{
  const dark=!document.documentElement.classList.contains("dark");
  theme(dark);
  try{localStorage.setItem("growth-theme",dark?"dark":"light");}catch{}
};
byId("http-warning").hidden = location.protocol !== "http:" || ["127.0.0.1","localhost"].includes(location.hostname) || location.port !== "8100";
byId("auth-submit").disabled = false;
api("/api/me").then(({ user, registrationOpen = true, inviteRequired = false }) => {
  if (state.accountVersion !== initialAccountVersion) return;
  state.registrationOpen = registrationOpen;
  state.inviteRequired = inviteRequired;
  if (user) enterWorkspace(user);
  else setAuthMode("login");
}).catch((error) => {
  if (state.accountVersion === initialAccountVersion) message("auth-message", error.message);
});

// BEGIN mobile disclosures
;(() => {
  const screen = matchMedia('(max-width: 760px)');
  const coach = document.querySelector('#coach-review');
  const dates = document.querySelector('#time-blocks-calendar .time-blocks-date-controls');
  function fold(node, label, after) {
    if (!node || node.closest('.mobile-fold')) return;
    const marker = document.createComment(label);
    node.before(marker);
    const box = document.createElement('details');
    box.className = 'mobile-fold';
    const summary = document.createElement('summary');
    summary.textContent = label;
    box.append(summary);
    function sync() {
      if (screen.matches) {
        (after || marker).after(box);
        box.append(node);
      } else {
        marker.after(node);
        box.remove();
      }
    }
    sync();
    screen.addListener(sync);
  }
  if (!document.documentElement.hasAttribute('data-mobile-folds') && coach && dates) {
    document.documentElement.setAttribute('data-mobile-folds', '');
    fold(coach, 'AI 帮我复盘', coach.closest('form'));
    fold(dates, '跳转日期');
  }
})();
// END mobile disclosures
