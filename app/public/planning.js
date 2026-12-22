import { parsePlanningText, suggestToday } from "./planner.mjs";
import { findFreeWindows } from "./time-blocks.js";

// Preserve the planner's deadline and priority order, reserving each suggestion immediately.
export function matchSlots(tasks, blocks, date, from, until) {
  const busy = [...blocks];
  return tasks.map(task => {
    if (task.skip) return { reason: "只排日期" };
    if (blocks.some(b => !b.archived && b.date === date && b.taskId === task.id)) return { reason: "已在今日日程中" };
    if (!task.minutes) return { reason: "填写预估分钟后可匹配" };
    if (task.due && task.due < date) return { reason: "已过截止日，仅排日期" };
    const limit = task.due === date && task.time && task.time < until ? task.time : until;
    const result = findFreeWindows(busy, date, from, limit, task.minutes);
    const match = result?.matches[0];
    if (!match) return { reason: limit < until ? "截止前空档不足，仅排日期" : "连续空档不足，仅排日期" };
    const { startTime, endTime } = match;
    busy.push({ startTime, endTime, date });
    return { slot: { startTime, endTime } };
  });
}

const DEFAULT_BUDGET = 90;
const MAX_BATCH = 16;
const MAX_ESTIMATE = 720;
const MAX_MODEL_TEXT = 3200;
const TITLE_ATTRIBUTES = { required: true, maxLength: 240 };

export function resolvePlannerBudget(inputValue, parsedAvailableMinutes, savedBudget) {
  return inputValue === "" ? parsedAvailableMinutes ?? savedBudget ?? DEFAULT_BUDGET : Number(inputValue);
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function field(id, label, type, value, attributes = {}) {
  const wrapper = element("div", "field");
  const caption = element("label", "", label);
  const input = element("input");
  caption.htmlFor = input.id = id;
  input.type = type;
  Object.assign(input, attributes);
  input.value = value ?? "";
  wrapper.append(caption, input);
  return { wrapper, input };
}

function minutes(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= MAX_ESTIMATE ? number : null;
}

function dateLabel(value, today) {
  if (!value) return "待安排";
  return value === today ? "今天" : value;
}

function changeLabel(before, after, today) {
  return before === after ? dateLabel(after, today) : `${dateLabel(before, today)} → ${dateLabel(after, today)}`;
}

function errorMessage(error, fallback) {
  return typeof error?.message === "string" && error.message ? error.message : fallback;
}

export function installPlanner(callbacks) {
  const byId = (id) => document.getElementById(id);
  const open = byId("planner-open");
  const dialog = byId("planner-dialog");
  const close = byId("planner-close");
  const form = byId("planner-form");
  const inputs = byId("planner-inputs");
  const preview = byId("planner-preview");
  const text = byId("planner-text");
  const budget = byId("planner-budget");
  const budgetHint = byId("planner-budget-hint");
  const include = byId("planner-include");
  const includeAttention = byId("planner-include-attention");
  const attentionField = byId("planner-attention-field");
  const model = byId("planner-model");
  const interpret = byId("planner-interpret");
  const suggest = byId("planner-suggest");
  const apply = byId("planner-apply");
  const back = byId("planner-back");
  const regenerate = byId("planner-regenerate");
  const title = byId("planner-title");
  const intro = byId("planner-intro");
  const summary = byId("planner-summary");
  const items = byId("planner-items");
  const message = byId("planner-message");
  const result = byId("planner-result");
  const resultMessage = byId("planner-result-message");
  const undo = byId("planner-undo");
  const body = dialog.querySelector(".planner-body");
  let current = null;
  let lastApplied = null;
  const enable = byId("slot-enable"), range = byId("slot-range"), note = byId("slot-note");
  const start = byId("slot-start"), end = byId("slot-end");

  function nowMinutes() {
    const now = new Date();
    return now.getHours()*60 + now.getMinutes() + 1;
  }
  const hhmm = n => [Math.floor(n/60), n%60].map(v=>String(v).padStart(2,"0")).join(":");
  async function loadSlots() {
    const session = current;
    const ticket = session.request = {};
    session.blocks = null;
    session.slotError = "";
    updateSummary(session);
    if (!enable.checked) return;
    try {
      const blocks = await callbacks.getBlocks(session.today);
      if (owns(session) && ticket === session.request) session.blocks = blocks;
    } catch {
      if (owns(session) && ticket === session.request) session.slotError = "日程读取失败，请刷新或取消排入日程。";
    }
    if (owns(session) && ticket === session.request) updateSummary(session);
  }
  enable.addEventListener("change", loadSlots);
  byId("slot-read").addEventListener("click", loadSlots);
  for (const input of [start,end]) input.addEventListener("input", () => updateSummary(current));

  function previewSlots(session) {
    range.hidden = !enable.checked;
    start.disabled = end.disabled = !enable.checked;
    const from = [start.value,hhmm(nowMinutes())].sort().pop();
    const rows = [];
    for (const r of session.rows) {
      r.slot = null;
      const step = r.step?.check.checked ? r.step : null;
      const eligible = enable.checked && r.selected.checked && (step || r.plan.value === session.today);
      r.booking.hidden = !eligible;
      if (eligible) rows.push({r, step});
    }
    session.blocked = false;
    if (!enable.checked) return;
    const error = !session.blocks ? session.slotError || "正在读取日程…" :
      !start.value || !end.value || from >= end.value ? "请把结束时间设在开始时间和当前时间之后。" : "";
    session.blocked = Boolean(error);
    for (const {r} of rows) r.booking.hidden = Boolean(error);
    if (error) { note.textContent = error; return; }
    const requests = rows.map(({r,step})=>({
      id: step?.id ?? r.id, minutes: minutes((step?.estimate ?? r.estimate).value),
      due: step ? null : r.original?.dueDate ?? r.due?.value,
      time: r.original?.dueTime ?? r.dueTime?.value, skip: !r.book.checked,
    }));
    const matches = matchSlots(requests,session.blocks,session.today,from,end.value);
    matches.forEach(({slot,reason},i)=>{
      const {r,step} = rows[i];
      r.slot = slot;
      r.slotText.textContent = (step ? "小步骤 · " : "") + (slot ? slot.startTime+" – "+slot.endTime : reason);
      r.booking.classList.toggle("assigned", Boolean(slot));
    });
    const count = matches.filter(m=>m.slot).length;
    note.textContent = rows.length ? `已匹配 ${count} / ${rows.length} 项 · 取消时段勾选可只排日期。未匹配项保留原草稿。` : "先将任务的计划日期设为今天。";
  }

  title.tabIndex = -1;
  resultMessage.tabIndex = -1;

  function owns(session) {
    return Boolean(session) && current === session && session.owner === callbacks.getUser();
  }

  function savedBudgetFor(today) {
    const value = callbacks.getBudget?.(today);
    return Number.isInteger(value) && value >= 0 && value <= 1440 ? value : null;
  }

  function refreshBudget() {
    const saved = savedBudgetFor(current?.today ?? callbacks.getToday());
    const placeholder = String(saved ?? DEFAULT_BUDGET);
    const hint = saved === null ? "可留空，先从原文识别，默认 90 分钟。"
      : `可留空，先从原文识别，否则使用已保存的 ${saved} 分钟。`;
    if (budget.placeholder !== placeholder) budget.placeholder = placeholder;
    if (budgetHint.textContent !== hint) budgetHint.textContent = hint;
  }

  function setBusy(busy) {
    if (current) current.busy = busy;
    inputs.disabled = busy || inputs.hidden;
    preview.disabled = busy || preview.hidden;
    for (const button of [close, interpret, suggest, back, regenerate, apply]) button.disabled = busy;
  }

  function viewDraft(show) {
    inputs.hidden = show;
    preview.hidden = !show;
    byId("planner-input-actions").hidden = show;
    byId("planner-preview-actions").hidden = !show;
    regenerate.hidden = true;
    title.textContent = show ? "确认安排草稿" : "帮我安排";
    intro.textContent = show ? "检查每项任务。确认后会更新任务列表。" : "根据截止时间和今天剩下的时间生成草稿。";
    message.textContent = "";
    body.scrollTop = 0;
    setBusy(false);
  }

  function clearDraft() {
    current = null;
    form.reset();
    range.hidden = true;
    start.disabled = end.disabled = true;
    if (nowMinutes() >= 1320) end.value = "23:59";
    items.replaceChildren();
    model.hidden = true;
    interpret.textContent = "用 AI 读这段文字";
    apply.textContent = "确认安排";
    viewDraft(false);
  }

  function showResult(value, error = false) {
    result.hidden = !value;
    result.dataset.state = error ? "error" : "success";
    undo.hidden = !lastApplied;
    resultMessage.textContent = value;
  }

  function reset() {
    if (dialog.open) dialog.close();
    clearDraft();
    lastApplied = null;
    showResult("");
    undo.disabled = false;
    undo.textContent = "撤销这次安排";
    open.disabled = false;
  }

  async function showModelOption(session) {
    try {
      const options = await callbacks.getOptions?.();
      if (owns(session) && typeof callbacks.interpret === "function") model.hidden = options?.ai !== true;
    } catch {
      // Local drafting remains available when model status cannot be checked.
    }
  }

  function openDialog(options = {}) {
    const owner = callbacks.getUser();
    if (!owner || dialog.open) return;
    clearDraft();
    current = { owner, today: callbacks.getToday(), rows: [], attempt: null, busy: false };
    refreshBudget();
    const attentionCount = callbacks.getTasks().filter(callbacks.needsAttention).length;
    attentionField.hidden = !attentionCount;
    includeAttention.disabled = !attentionCount;
    includeAttention.checked = Boolean(attentionCount && options.includeAttention);
    byId("planner-attention-label").textContent = `一并安排需要处理的任务（${attentionCount}）`;
    dialog.showModal();
    title.focus();
    void showModelOption(current);
  }

  open.addEventListener("click", () => openDialog());

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (current?.busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { if (!dialog.open) clearDraft(); });
  back.addEventListener("click", () => { viewDraft(false); text.focus(); });

  function draftRow(item, original, position, session) {
    const row = element("li", "planner-item");
    const heading = element("div", "planner-item-heading");
    const label = element("label", "planner-check");
    const selected = element("input");
    selected.type = "checkbox";
    selected.checked = true;
    label.append(selected, element("span", "", original ? "调整已有任务" : "添加新任务"));
    const status = element("span", "planner-item-status");
    heading.append(label, status);
    row.append(heading);

    const key = `planner-row-${position}`;
    const details = element("div", "planner-item-fields");
    const name = original ? null : field(`${key}-title`, "任务名称", "text", item.title, TITLE_ATTRIBUTES);
    const plan = field(`${key}-date`, "计划日期", "date", item.proposedDate);
    const due = original ? null : field(`${key}-due`, "截止日期", "date", item.dueDate);
    const dueTime = original ? null : field(`${key}-time`, "截止时间", "time", item.dueTime);
    const timeAttributes = { min: 1, max: MAX_ESTIMATE, step: 1, inputMode: "numeric" };
    const stepMinutes = minutes(item.nextStep?.estimateMinutes);
    const assumedMinutes = item.proposedDate === session.today ? minutes(item.suggestedMinutes) : null;
    const estimate = field(`${key}-minutes`, "预估（分钟）", "number", item.estimateMinutes ?? (original ? null : assumedMinutes), timeAttributes);
    if (original) row.append(element("h3", "planner-item-headline", original.title));
    if (name) {
      name.wrapper.classList.add("planner-title-field");
      details.append(name.wrapper);
    }
    details.append(plan.wrapper, estimate.wrapper);
    if (due) details.append(due.wrapper, dueTime.wrapper);
    row.append(details);

    if (original?.dueDate) {
      const realDeadline = [original.dueDate, original.dueTime].filter(Boolean).join(" ");
      row.append(element("p", "planner-item-info", `截止 ${realDeadline}`));
    }
    if (item.reason) row.append(element("p", "planner-item-info", `建议理由 · ${item.reason}`));
    if (item.source || original) row.append(element("p", "planner-item-info", `来源 · ${original ? original.plannedDate === session.today ? "今天要做" : "需要处理" : item.source}`));
    const review = Array.isArray(item.needsReview) ? item.needsReview.join("、") : "";
    if (review) row.append(element("p", "planner-item-info planner-item-warning", `请核对 · ${review}`));

    const shortcut = element("button", "text-button planner-date-shortcut");
    shortcut.type = "button";
    row.append(shortcut);

    let step = null;
    if (item.nextStep?.title && stepMinutes && !item.proposedDate) {
      const group = element("div", "planner-step");
      const stepLabel = element("label", "planner-check");
      const stepCheck = element("input");
      stepCheck.type = "checkbox";
      stepLabel.append(stepCheck, element("span", "", `今天只安排一个小步骤（${stepMinutes} 分钟）`));
      const fields = element("div", "planner-step-fields");
      const stepTitle = field(`${key}-step-title`, "小步骤名称", "text", item.nextStep.title, TITLE_ATTRIBUTES);
      const stepTime = field(`${key}-step-minutes`, "预估（分钟）", "number", stepMinutes, { ...timeAttributes, required: true });
      fields.append(stepTitle.wrapper, stepTime.wrapper);
      const suggestion = element("p", "planner-item-info", item.nextStep.title);
      group.append(stepLabel, suggestion, fields);
      row.append(group);
      step = { check: stepCheck, fields, suggestion, title: stepTitle.input, estimate: stepTime.input, id: callbacks.newId() };
    }

    function refresh() {
      const enabled = selected.checked;
      const taskName = (name?.input.value || original?.title || item.title).trim();
      selected.setAttribute("aria-label", `${original ? "调整已有任务" : "添加新任务"} · ${taskName}`);
      row.dataset.included = String(enabled);
      const proposedDate = plan.input.value || null;
      status.textContent = !enabled ? "跳过" : original
        ? changeLabel(original.plannedDate, proposedDate, session.today)
        : dateLabel(proposedDate, session.today);
      shortcut.textContent = proposedDate === session.today ? "放入待安排" : original ? "保留今天" : "安排今天";
      shortcut.setAttribute("aria-label", `${shortcut.textContent} · ${taskName}`);
      shortcut.disabled = !enabled;
      for (const input of [name?.input, plan.input, estimate.input, due?.input]) {
        if (input) input.disabled = !enabled;
      }
      if (dueTime) dueTime.input.disabled = !enabled || !due.input.value;
      if (step) {
        step.check.disabled = !enabled;
        step.check.setAttribute("aria-label", `今天只安排一个小步骤（${stepMinutes} 分钟） · ${taskName}`);
        step.fields.hidden = !step.check.checked;
        step.suggestion.hidden = step.check.checked;
        step.title.disabled = step.estimate.disabled = !enabled || !step.check.checked;
      }
    }

    function refreshPreview() {
      refresh();
      updateSummary(session);
    }

    shortcut.addEventListener("click", () => {
      plan.input.value = plan.input.value === session.today ? "" : session.today;
      if (step && plan.input.value === session.today) step.check.checked = false;
      refreshPreview();
    });
    due?.input.addEventListener("change", () => { if (!due.input.value) dueTime.input.value = ""; });
    if (step) {
      step.check.addEventListener("change", () => {
        if (step.check.checked && plan.input.value === session.today) plan.input.value = "";
      });
      plan.input.addEventListener("change", () => { if (plan.input.value === session.today) step.check.checked = false; });
    }
    row.addEventListener("input", refreshPreview);
    row.addEventListener("change", refreshPreview);
    const booking = element("label","slot-option");
    const book = element("input"), slotText = element("span");
    book.type = "checkbox";
    book.checked = true;
    booking.append(book,slotText);
    row.append(booking);

    return {
      booking, book, slotText,
      row, original, id: item.id, today: session.today, selected, name: name?.input, plan: plan.input,
      due: due?.input, dueTime: dueTime?.input, estimate: estimate.input, step, assumedMinutes, refresh,
    };
  }

  function entriesFor(rows) {
    const entries = [];
    for (const row of rows) {
      if (!row.selected.checked) continue;
      const plannedDate = row.plan.value || null;
      const estimateMinutes = minutes(row.estimate.value);
      const original = row.original;
      const booking = row.slot && !row.step?.check.checked ? {slot:row.slot} : {};
      if (original) {
        const estimateChanged = estimateMinutes !== (original.estimateMinutes ?? null);
        if (plannedDate !== original.plannedDate || estimateChanged || booking.slot) {
          entries.push({
            ...booking,
            type: "reschedule", id: row.id, plannedDate, expectedUpdatedAt: original.updatedAt,
            ...(estimateChanged && { estimateMinutes }),
          });
        }
      } else {
        const dueDate = row.due.value || null;
        entries.push({
          ...booking, type: "create", id: row.id, title: row.name.value.trim(), plannedDate,
          dueDate, dueTime: dueDate ? row.dueTime.value || null : null, estimateMinutes,
        });
      }
      const step = row.step;
      if (step?.check.checked) {
        entries.push({
          ...(row.slot && {slot: row.slot}), type: "create", id: step.id, title: step.title.value.trim(), plannedDate: row.today,
          dueDate: null, dueTime: null, estimateMinutes: minutes(step.estimate.value),
        });
      }
    }
    return entries;
  }

  function updateSummary(session) {
    previewSlots(session);
    let planned = 0;
    let total = 0;
    let unestimated = 0;
    let urgentOutsideToday = 0;
    let late = 0;

    function count(estimate) {
      planned++;
      if (estimate === null) unestimated++;
      else total += estimate;
    }

    for (const row of session.rows) {
      const selected = row.selected.checked;
      const date = selected ? row.plan.value : row.original?.plannedDate;
      const due = selected ? row.due?.value || row.original?.dueDate : row.original?.dueDate;
      if (date === session.today) {
        count((selected ? minutes(row.estimate.value) : minutes(row.original?.estimateMinutes)) ?? row.assumedMinutes);
      } else if ((selected || row.original) && due && due <= session.today) {
        urgentOutsideToday++;
      } else if (due && date && date > due) {
        late++;
      }
      if (selected && row.step?.check.checked) count(minutes(row.step.estimate.value));
    }

    const parts = [`今天 ${planned} 项 · 约 ${total} / ${session.budget} 分钟`];
    if (unestimated) parts.push(`${unestimated} 项未估时`);
    if (total > session.budget) parts.push(`超出 ${total - session.budget} 分钟`);
    if (urgentOutsideToday) parts.push(`${urgentOutsideToday} 项截止在今天或更早，尚未安排在今天`);
    if (late) parts.push(`${late} 项计划日期晚于截止日期`);
    const changes = entriesFor(session.rows).length;
    if (changes > MAX_BATCH) parts.push(`本批有 ${changes} 项变更，最多保存 ${MAX_BATCH} 项，请取消部分勾选`);
    else parts.push(`确认后保存 ${changes} 项变更`);
    const value = parts.join(" · ");
    if (summary.textContent !== value) summary.textContent = value;
    summary.dataset.state = total > session.budget || urgentOutsideToday || late || changes > MAX_BATCH ? "warning" : "normal";
  }

  function renderDraft(session, parsed) {
    const drafts = parsed.tasks.map((task) => ({ ...task, id: callbacks.newId() }));
    const existing = callbacks.getTasks().filter((task) => !task.archived && !task.completed && (
      include.checked && task.plannedDate === session.today || includeAttention.checked && callbacks.needsAttention(task)
    ));
    if (!drafts.length && !existing.length) {
      viewDraft(false);
      message.textContent = "没有可安排的任务。写下要做的事，或勾选今天未完成的任务。";
      return;
    }
    const original = new Map(existing.map((task) => [task.id, task]));
    session.budget = resolvePlannerBudget(budget.value, parsed.availableMinutes, savedBudgetFor(session.today));
    session.parsed = parsed;
    session.attempt = null;
    const candidates = existing.map((task) => task.plannedDate > session.today && callbacks.needsAttention(task)
      ? { ...task, plannedDate: null } : task);
    const suggestion = suggestToday([...candidates, ...drafts], { today: session.today, budgetMinutes: session.budget });
    session.rows = suggestion.items.map((item, index) => {
      const previous = original.get(item.id);
      const priorDate = previous?.plannedDate;
      const displayed = !item.proposedDate && priorDate > session.today
        ? { ...item, proposedDate: priorDate, reason: "今天放不下，保留原计划日期。" } : item;
      return draftRow(displayed, previous, index, session);
    });
    items.replaceChildren(...session.rows.map(({ row }) => row));
    viewDraft(true);
    for (const row of session.rows) row.refresh();
    void loadSlots();
    title.focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (inputs.hidden || !owns(current) || current.busy) return;
    renderDraft(current, parsePlanningText(text.value, current.today));
  });

  interpret.addEventListener("click", async () => {
    const session = current;
    if (!owns(session) || session.busy || model.hidden || !form.reportValidity()) return;
    const value = text.value.trim();
    if (!value) {
      message.textContent = "请先粘贴或输入要交给 AI 读取的文字。";
      text.focus();
      return;
    }
    if (value.length > MAX_MODEL_TEXT) {
      message.textContent = `AI 每次最多读取 ${MAX_MODEL_TEXT} 字。可缩短文字，或点击「生成安排草稿」在本地读取。`;
      return;
    }
    message.textContent = "";
    setBusy(true);
    interpret.textContent = "正在读取…";
    try {
      const parsed = await callbacks.interpret(value, session.today);
      if (owns(session)) renderDraft(session, parsed);
    } catch (error) {
      if (owns(session)) message.textContent = `${errorMessage(error, "AI 读取遇到问题。")} 可点「生成安排草稿」，在本地读取。`;
    } finally {
      if (owns(session)) {
        interpret.textContent = "用 AI 读这段文字";
        setBusy(false);
      }
    }
  });

  regenerate.addEventListener("click", () => {
    if (!owns(current) || current.busy) return;
    renderDraft(current, current.parsed);
  });

  apply.addEventListener("click", async () => {
    const session = current;
    if (!owns(session) || session.busy || !form.reportValidity()) return;
    const entries = entriesFor(session.rows);
    if (session.blocked) { message.textContent = note.textContent; return; }
    if (entries.some(e => e.slot && e.slot.startTime < hhmm(nowMinutes())) && !session.attempt) {
      void loadSlots();
      message.textContent = "开始时间已过，已重新匹配。请核对后再确认。";
      return;
    }
    if (!entries.length || entries.length > MAX_BATCH) {
      message.textContent = entries.length ? `本次最多确认 ${MAX_BATCH} 项变更。取消部分任务的勾选后再试。` : "草稿里没有变更。你可以修改计划日期或关闭窗口。";
      return;
    }
    const blank = session.rows.find((row) => row.selected.checked && (row.name && !row.name.value.trim() || row.step?.check.checked && !row.step.title.value.trim()));
    if (blank) {
      message.textContent = "请填写任务名称。";
      (blank.name && !blank.name.value.trim() ? blank.name : blank.step.title).focus();
      return;
    }
    const signature = JSON.stringify(entries);
    if (session.attempt?.signature !== signature) session.attempt = { signature, id: callbacks.newId() };
    const id = session.attempt.id;
    regenerate.hidden = true;
    message.textContent = "";
    setBusy(true);
    apply.textContent = "正在保存…";
    try {
      await callbacks.applyBatch({ id, entries });
      if (!owns(session)) return;
      lastApplied = { id, owner: session.owner };
      dialog.close();
      const booked = entries.filter(e=>e.slot).length;
      showResult(`已保存 ${entries.length} 项任务变更${booked ? "，新增 " + booked + " 段日程" : ""}。`);
      resultMessage.focus();
    } catch (error) {
      if (!owns(session)) return;
      regenerate.hidden = error?.status !== 409;
      const action = regenerate.hidden ? "可以再次点击「确认安排」重试。" : "请重新生成草稿，再确认安排。";
      message.textContent = `${errorMessage(error, "保存安排时遇到问题。")} ${action}`;
    } finally {
      if (owns(session)) {
        apply.textContent = "确认安排";
        setBusy(false);
      }
    }
  });

  undo.addEventListener("click", async () => {
    const applied = lastApplied;
    if (!applied || callbacks.getUser() !== applied.owner) return;
    undo.disabled = open.disabled = true;
    undo.textContent = "正在撤销…";
    try {
      await callbacks.undoBatch(applied.id);
      if (lastApplied !== applied) return;
      lastApplied = null;
      showResult("已撤销这次安排。");
      open.disabled = false;
      open.focus();
    } catch (error) {
      if (lastApplied === applied) showResult(errorMessage(error, "撤销遇到问题，请重试。"), true);
    } finally {
      undo.disabled = open.disabled = false;
      undo.textContent = "撤销这次安排";
    }
  });

  return { reset, open: openDialog, refreshBudget };
}
