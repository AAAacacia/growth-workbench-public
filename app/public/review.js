const longDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const fullDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric" });
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const priorityOrder = { high: 0, medium: 1, normal: 2 };
const compareDate = (first, second) => (first || "9999").localeCompare(second || "9999");

function localDay(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
}

function localTime(date) {
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

function localDate(day) {
  return new Date(`${day}T12:00:00`);
}

function addDays(day, count) {
  const date = localDate(day);
  date.setDate(date.getDate() + count);
  return localDay(date);
}

function passedDeadline(task, day, time) {
  return Boolean(task.dueDate && day && (task.dueDate < day
    || (task.dueDate === day && task.dueTime && time && task.dueTime < time)));
}

function taskOrder(first, second) {
  return compareDate(first.dueDate, second.dueDate)
    || compareDate(first.dueTime, second.dueTime)
    || (priorityOrder[first.priority] ?? 2) - (priorityOrder[second.priority] ?? 2)
    || compareDate(first.plannedDate, second.plannedDate)
    || String(first.id).localeCompare(String(second.id));
}

const hasMinutes = (value) => Number.isFinite(value) && value > 0;
const sumMinutes = (tasks, field) => tasks.reduce((total, task) => total + task[field], 0);

function timeRecords(finished) {
  const recorded = finished.filter((task) => hasMinutes(task.actualMinutes));
  const matched = recorded.filter((task) => hasMinutes(task.estimateMinutes));
  const gap = (task) => Math.abs(task.actualMinutes - task.estimateMinutes);
  const largestGap = matched.reduce((largest, task) => (!largest || gap(task) > gap(largest) ? task : largest), null);
  return {
    recorded: recorded.length,
    missing: finished.length - recorded.length,
    totalMinutes: sumMinutes(recorded, "actualMinutes"),
    matched: matched.length,
    matchedEstimate: sumMinutes(matched, "estimateMinutes"),
    matchedActual: sumMinutes(matched, "actualMinutes"),
    largestGap: largestGap && gap(largestGap) ? largestGap : null,
  };
}

function period(records, start, end, cutoff, historical = false) {
  const inPeriod = (day) => day && day >= start && day <= end;
  const planned = records.filter((task) => inPeriod(task.plannedDate));
  const elapsed = planned.filter((task) => task.plannedDate <= cutoff);
  const finished = records.filter((task) => inPeriod(task.completedOn) && task.completedOn <= cutoff)
    .sort((first, second) => second.completedAt.localeCompare(first.completedAt));
  const fulfilled = elapsed.filter((task) => task.completed && (task.completedOn ? task.completedOn <= cutoff : !historical));
  const pending = elapsed.filter((task) => !task.completed || (historical && task.completedOn && task.completedOn > cutoff));
  return {
    planned,
    elapsed,
    fulfilled,
    pending,
    finished,
    late: finished.filter((task) => task.finishedLate),
    time: timeRecords(finished),
  };
}

function adviceFor(task, today, tomorrow) {
  if (task.overdue) return { rank: 0, reason: "截止已过" };
  if (task.dueDate && task.dueDate <= tomorrow) {
    return { rank: 1, reason: task.dueDate === today ? "今天截止" : "明天截止" };
  }
  if (task.plannedDate === tomorrow) return { rank: 2, reason: "已排在明天" };
  if (task.plannedDate && task.plannedDate <= today) return { rank: 3, reason: "原计划未完成" };
  if (!task.plannedDate && task.priority === "high") return { rank: 4, reason: "高优先级 · 待安排" };
  return null;
}

export function analyzeReview(tasks, today, now = new Date(), requestedWeekOffset = 0) {
  const currentDay = today ?? localDay(now);
  const tomorrow = addDays(currentDay, 1);
  const weekdayIndex = (localDate(currentDay).getDay() + 6) % 7;
  const selectedStart = Number.isSafeInteger(requestedWeekOffset) && requestedWeekOffset < 0
    ? addDays(currentDay, -weekdayIndex + requestedWeekOffset * 7) : null;
  const historical = selectedStart !== null && Number.isFinite(localDate(selectedStart).getTime());
  const weekOffset = historical ? requestedWeekOffset : 0;
  const weekStart = historical ? selectedStart : addDays(currentDay, -weekdayIndex);
  const weekEnd = addDays(weekStart, 6);
  const cutoff = historical ? weekEnd : currentDay;
  const records = tasks.filter((task) => !task.archived || task.completed).map((task) => {
    const completedAt = task.completed && task.completedAt ? new Date(task.completedAt) : null;
    const validCompletion = completedAt && Number.isFinite(completedAt.getTime());
    const completedOn = validCompletion ? localDay(completedAt) : null;
    const completedTime = validCompletion ? localTime(completedAt) : null;
    return {
      ...task,
      completedOn,
      finishedLate: passedDeadline(task, completedOn, completedTime),
      overdue: !task.completed && passedDeadline(task, currentDay, localTime(now)),
    };
  });
  const open = records.filter((task) => !task.completed);
  const overdue = open.filter((task) => task.overdue).sort(taskOrder);
  const dueToday = open.filter((task) => task.dueDate === currentDay && !task.overdue).sort(taskOrder);
  const suggestions = open.flatMap((task) => {
    const advice = adviceFor(task, currentDay, tomorrow);
    return advice ? [{ task, ...advice }] : [];
  }).sort((first, second) => first.rank - second.rank || taskOrder(first.task, second.task));
  const daily = period(records, currentDay, currentDay, currentDay);
  daily.outsidePlan = daily.finished.filter((task) => task.plannedDate !== currentDay).length;
  const weekly = period(records, weekStart, weekEnd, cutoff, historical);
  const previousEnd = addDays(cutoff, -7);
  const previous = period(records, addDays(weekStart, -7), previousEnd, historical ? previousEnd : currentDay, historical);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(weekStart, index);
    const planned = weekly.planned.filter((task) => task.plannedDate === day).length;
    const finished = day > cutoff ? null : weekly.finished.filter((task) => task.completedOn === day).length;
    return { day, planned, finished };
  });
  return { currentDay, tomorrow, weekOffset, weekStart, weekEnd, daily, weekly, previous, overdue, dueToday, suggestions, days };
}

function node(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}

const byId = (id) => document.getElementById(id);
const formatDate = (day) => longDate.format(localDate(day));
const formatMinutes = (minutes) => minutes < 60 ? `${minutes} 分钟` : [
  `${Math.floor(minutes / 60)} 小时`, minutes % 60 && `${minutes % 60} 分钟`,
].filter(Boolean).join(" ");

function formatWeekRange(review) {
  const { weekStart, weekEnd, weekOffset } = review;
  const crossesYear = weekStart.slice(0, 4) !== weekEnd.slice(0, 4);
  const start = weekOffset < 0 || crossesYear ? fullDate.format(localDate(weekStart)) : formatDate(weekStart);
  const end = crossesYear ? fullDate.format(localDate(weekEnd)) : formatDate(weekEnd);
  return `${start}－${end}`;
}

function stat(label, value, highlight = false) {
  const group = node("div", `review-stat${highlight ? " review-stat-alert" : ""}`);
  group.append(node("dt", "", label), node("dd", "", value));
  return group;
}

function taskButton(task, onOpenTask) {
  if (!onOpenTask) return node("span", "review-task-name", task.title);
  const button = node("button", "review-task-button review-task-name", task.title);
  button.type = "button";
  button.setAttribute("aria-label", `查看任务「${task.title}」`);
  button.addEventListener("click", () => onOpenTask(task.id));
  return button;
}

function deadlineDescription(task) {
  return task.dueDate ? `${formatDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ""} 截止` : "";
}

export function tomorrowPlan(review) {
  const planned = [], candidates = [];
  let minutes = 0, unknown = 0;
  for (const item of review.suggestions) {
    const { task } = item;
    if (task.plannedDate === review.tomorrow) {
      planned.push(item);
      if (task.estimateMinutes > 0) minutes += task.estimateMinutes;
      else unknown++;
    } else {
      const check = task.dueDate && task.dueDate < review.tomorrow ? "核对截止"
        : task.slot ? "核对日程" : "";
      candidates.push({ ...item, check });
    }
  }
  return {planned,candidates,minutes,unknown};
}

function renderSuggestions(review, { onOpenTask, onMove, onTomorrow }) {
  const { tomorrow } = review;
  const {planned,candidates,minutes,unknown} = tomorrowPlan(review);
  byId("review-next-date").textContent = formatDate(tomorrow);
  const box = byId("review-next");
  const content = [];
  const all = node("button", "tomorrow-total");
  all.type = "button";
  all.addEventListener("click", () => onTomorrow(tomorrow));
  const stats = [minutes ? "预计 " + formatMinutes(minutes) : "", unknown ? unknown + " 项待估时" : ""].filter(Boolean);
  all.append(node("strong", "", planned.length ? "已排 " + planned.length + " 项" : "明天还没安排任务"),
    node("span", "", stats.join(" · ")), node("b", "", planned.length ? "查看明天 →" : "去安排 →"));
  content.push(all);

  function entry({task,reason,check}, scheduled) {
    const line = node("div","tomorrow-item");
    const info = node("div","");
    const step = task.checklist?.find(s=>!s.completed);
    const why = scheduled ? (task.slot ? task.slot.startTime+"–"+task.slot.endTime : "") : reason.endsWith("截止") ? "" : reason;
    const hint = [why,task.dueDate ? deadlineDescription(task) : "",task.estimateMinutes ? formatMinutes(task.estimateMinutes) : "待估时"]
      .filter(Boolean).join(" · ");
    info.append(taskButton(task,onOpenTask),node("p","review-muted",hint));
    if (step) info.append(node("p","tomorrow-step","下一步 · "+step.title));
    line.append(info);
    if (!scheduled) {
      const button = node("button","tomorrow-move", check || "排到明天");
      button.type = "button";
      button.setAttribute("aria-label",button.textContent+" · "+task.title);
      button.onclick = async () => {
        if (check) return onOpenTask(task.id);
        button.disabled = true;
        await onMove(task,tomorrow);
        button.disabled = false;
      };
      line.append(button);
    }
    return line;
  }
  if (planned.length) content.push(node("h3","","明天先做"),entry(planned[0], true));
  if (candidates.length) {
    content.push(node("h3","","待决定"));
    for (const item of candidates.slice(0,3)) content.push(entry(item,false));
    if (candidates.length > 3) {
      const extra = node("details","tomorrow-more");
      extra.open = box.querySelector("details")?.open ?? false;
      extra.append(node("summary","","其余 "+(candidates.length-3)+" 项"));
      for (const item of candidates.slice(3)) extra.append(entry(item,false));
      content.push(extra);
    }
  } else if (!planned.length) {
    content.push(node("p","review-muted","写下笔记里的「下一步」，保存后就能把它加入明天的任务。"));
  }
  box.replaceChildren(...content);
}

function trendCell(count, max, kind) {
  const cell = node("td", `review-trend-cell review-trend-${kind}`);
  if (count === null) {
    cell.append(node("span", "review-trend-future", "未到"));
    return cell;
  }
  const track = node("progress", "review-progress review-trend-track");
  track.max = max;
  track.value = count;
  track.setAttribute("aria-hidden", "true");
  const value = node("span", "review-trend-value", count);
  const layout = node("span", "review-trend-metric");
  layout.append(track, value);
  cell.append(layout);
  return cell;
}

function trendTable(review) {
  const table = node("table", "review-trend-table");
  table.append(node("caption", "review-trend-caption", "每天的计划与完成"));
  const head = table.createTHead().insertRow();
  for (const label of ["日期", "计划", "完成"]) {
    const cell = node("th", "", label);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  const max = Math.max(1, ...review.days.flatMap(({ planned, finished }) => [planned, finished ?? 0]));
  for (const { day, planned, finished } of review.days) {
    const date = localDate(day);
    const row = body.insertRow();
    if (day === review.currentDay) row.className = "review-trend-today";
    const heading = node("th", "review-trend-day", weekdays[date.getDay()]);
    heading.scope = "row";
    if (day === review.currentDay) heading.setAttribute("aria-current", "date");
    heading.append(node("span", "review-trend-date", ` ${date.getMonth() + 1}/${date.getDate()}`));
    row.append(heading, trendCell(planned, max, "plan"), trendCell(finished, max, "done"));
  }
  return table;
}

function renderWeekControls(weekOffset, onWeekChange) {
  const previous = byId("review-week-previous");
  for (const [button, disabled, offset] of [
    [previous, false, weekOffset - 1],
    [byId("review-week-current"), weekOffset === 0, 0],
    [byId("review-week-next"), weekOffset === 0, weekOffset + 1],
  ]) {
    button.disabled = !onWeekChange || disabled;
    button.onclick = button.disabled ? null : () => {
      onWeekChange(offset);
      if (button.disabled) previous.focus();
    };
  }
}

function renderWeekly(review, onWeekChange) {
  const { weekly, previous, weekOffset } = review;
  const historical = weekOffset < 0;
  const label = historical ? "所选周" : "本周";
  byId("review-week-title").textContent = historical ? "周复盘" : "本周复盘";
  const range = byId("review-week-range");
  const rangeLabel = formatWeekRange(review);
  if (range.textContent !== rangeLabel) range.textContent = rangeLabel;
  renderWeekControls(weekOffset, onWeekChange);
  const stats = node("dl", "review-stats");
  stats.append(stat(`${label}计划`, weekly.planned.length), stat(`${label}完成`, weekly.finished.length),
    stat(historical ? "截至周末未完成" : "到今天仍未完成", weekly.pending.length));
  const hasActivity = weekly.planned.length || weekly.finished.length;
  const content = hasActivity ? [stats] : [node("p", "review-muted", `${label}暂无计划或完成记录。`)];
  if (weekly.elapsed.length) {
    const asOf = historical ? "周末" : "今天";
    const unknown = historical ? weekly.elapsed.length - weekly.fulfilled.length - weekly.pending.length : 0;
    const missingDates = unknown ? `，另有 ${unknown} 项缺少完成日期` : "";
    content.push(node("p", "review-outcome-label", `截至${asOf}的 ${weekly.elapsed.length} 项计划中，已完成 ${weekly.fulfilled.length} 项${missingDates}。`));
  }
  if (previous.planned.length || previous.finished.length || (historical && (weekly.planned.length || weekly.finished.length))) {
    const difference = weekly.finished.length - previous.finished.length;
    const comparison = difference ? `，${label}${difference > 0 ? "多" : "少"}完成 ${Math.abs(difference)} 项` : `，与${label}相同`;
    const previousLabel = historical ? "前一周" : "上周同期";
    content.push(node("p", "review-muted", `${previousLabel}完成 ${previous.finished.length} 项${comparison}。`));
  }
  if (weekly.late.length) {
    content.push(node("p", "review-muted", `${label}已完成的任务中有 ${weekly.late.length} 项晚于截止时间。`));
  }
  if (hasActivity) content.push(trendTable(review), node("p", "review-muted", "计划采用任务当前的计划日期，完成采用实际完成日期。"));
  byId("review-week").replaceChildren(...content);
}

function listTimeDisclosure(finished) {
  const groups = new Map();
  for (const task of finished) {
    const name = task.list || "";
    if (!groups.has(name)) groups.set(name, { name, totalMinutes: 0, recorded: 0, missing: 0 });
    const group = groups.get(name);
    if (hasMinutes(task.actualMinutes)) {
      group.totalMinutes += task.actualMinutes;
      group.recorded += 1;
    } else {
      group.missing += 1;
    }
  }
  const details = node("details", "review-disclosure review-list-time");
  details.id = "review-week-list-time";
  details.open = byId(details.id)?.open ?? false;
  details.append(node("summary", "", "按清单看投入"),
    node("p", "review-muted", "按完成日期统计，使用任务当前的清单。"));
  const list = node("ul", "review-task-list");
  const ranked = [...groups.values()].sort((first, second) => second.totalMinutes - first.totalMinutes
    || first.name.localeCompare(second.name, "zh-CN"));
  for (const { name, totalMinutes, recorded, missing } of ranked) {
    const row = node("li", "review-task-row");
    const description = [
      `完成 ${recorded + missing} 项`,
      recorded && `已记录 ${formatMinutes(totalMinutes)}`,
      missing && `${missing} 项用时待填写`,
    ].filter(Boolean).join(" · ");
    row.append(node("span", "review-task-name", name || "未分类"), node("span", "review-muted", description));
    list.append(row);
  }
  details.append(list);
  return details;
}

function timeSection(label, info, onOpenTask, showLargestGap) {
  const summary = node("div", "review-time-period");
  summary.append(node("h3", "", label));
  if (!info.recorded) {
    const message = info.missing ? `已完成 ${info.missing} 项，实际用时还未填写。` : "暂无完成记录。";
    summary.append(node("p", "review-muted", message));
    return summary;
  }
  summary.append(node("p", "review-time-total", `累计记录 ${formatMinutes(info.totalMinutes)}`));
  const coverage = info.missing
    ? `${info.recorded} 项已记录实际用时，${info.missing} 项待填写。` : `${info.recorded} 项均已记录实际用时。`;
  summary.append(node("p", "review-muted", coverage));
  if (!info.matched) {
    summary.append(node("p", "review-muted", "同时填写预计与实际用时后可比较估时。"));
    return summary;
  }
  const difference = info.matchedActual - info.matchedEstimate;
  const comparison = difference ? `（${difference > 0 ? "多用" : "少用"} ${formatMinutes(Math.abs(difference))}）` : "";
  summary.append(node("p", "review-muted", `有 ${info.matched} 项同时填写了两种用时。预计共 ${formatMinutes(info.matchedEstimate)}，实际共 ${formatMinutes(info.matchedActual)}${comparison}。`));
  if (showLargestGap && info.largestGap) {
    const task = info.largestGap;
    const example = node("div", "review-time-example");
    example.append(node("span", "review-muted", "下次估时可参考"), taskButton(task, onOpenTask),
      node("span", "review-muted", `预计 ${formatMinutes(task.estimateMinutes)} · 实际 ${formatMinutes(task.actualMinutes)}`));
    summary.append(example);
  }
  return summary;
}

export function renderReview({ tasks, today, now, onOpenTask, onMove, onTomorrow, weekOffset = 0, onWeekChange }) {
  const review = analyzeReview(tasks, today, now, weekOffset);
  const params = new URLSearchParams({format:'xlsx', week:review.weekStart,
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'});
  byId("export-week").href = '/api/export?' + params;
  byId("export-period").textContent = formatWeekRange(review) + ' · 周报与任务明细';
  const day = localDate(review.currentDay);
  byId("review-date").textContent = `${formatDate(review.currentDay)}，${weekdays[day.getDay()]}`;
  renderSuggestions(review, {onOpenTask, onMove, onTomorrow});
  renderWeekly(review, onWeekChange);
  const weekTime = timeSection(review.weekOffset === 0 ? "本周" : formatWeekRange(review), review.weekly.time, onOpenTask, true);
  if (review.weekly.finished.length) weekTime.append(listTimeDisclosure(review.weekly.finished));
  const sections = [];
  if (review.daily.finished.length) sections.push(timeSection("今天", review.daily.time, onOpenTask, false));
  if (review.weekly.finished.length) sections.push(weekTime);
  else if (review.weekOffset) sections.push(node("p", "review-muted", "所选周暂无完成记录。"));
  if (!sections.length) sections.push(node("p", "review-muted", "完成任务后，在这里对比预估时长与实际用时。"));
  byId("review-time").replaceChildren(...sections);
}
