const budgetPath = (date) => `/api/budgets/${date}`;
const budgetLabel = (minutes) => minutes === null ? '未设置' : `${minutes} 分钟`;
const draftValue = (minutes) => minutes === null ? '' : String(minutes);

export function summarizeTimeBudget(tasks, today) {
  let minutes = 0;
  let unknown = 0;
  for (const task of tasks) {
    if (task.archived || task.completed || task.plannedDate !== today) continue;
    if (Number.isInteger(task.estimateMinutes) && task.estimateMinutes > 0) minutes += task.estimateMinutes;
    else unknown++;
  }
  return { minutes, unknown };
}

export function installTimeBudget({ api, onBudgetChange }) {
  const panel = document.getElementById('time-budget-panel');
  panel.innerHTML = `
    <div class="time-budget-heading">
      <h2>今日可用时间</h2>
      <button id="time-budget-edit" class="text-button" type="button" aria-expanded="false" aria-controls="time-budget-form">设置</button>
    </div>
    <div class="time-budget-summary" aria-live="polite">
      <p id="time-budget-amount" class="time-budget-amount">—</p>
      <p id="time-budget-planned" class="time-budget-details"></p>
      <p id="time-budget-unknown" class="time-budget-details" hidden></p>
      <p id="time-budget-balance" class="time-budget-details time-budget-balance" hidden></p>
      <p id="time-budget-warning" class="time-budget-warning" hidden></p>
    </div>
    <form id="time-budget-form" class="time-budget-form" novalidate hidden>
      <div class="field">
        <label for="time-budget-input">今天可用的剩余时间（分钟）</label>
        <input id="time-budget-input" type="number" inputmode="numeric" min="0" max="1440" step="1" required>
      </div>
      <div class="time-budget-actions">
        <button id="time-budget-save" class="primary-button" type="submit">保存</button>
        <button id="time-budget-cancel" class="text-button" type="button">取消</button>
        <button id="time-budget-clear" class="text-button" type="button">清除设置</button>
        <button id="time-budget-accept" class="secondary-button" type="button" hidden>采用已保存</button>
      </div>
    </form>
    <div class="time-budget-status-row">
      <p id="time-budget-status" class="time-budget-details" role="status"></p>
      <button id="time-budget-retry" class="text-button" type="button" hidden>重新读取</button>
    </div>`;

  const control = (name) => panel.querySelector(`#time-budget-${name}`);
  const edit = control('edit');
  const form = control('form');
  const input = control('input');
  const save = control('save');
  const cancel = control('cancel');
  const clear = control('clear');
  const accept = control('accept');
  const retry = control('retry');
  const status = control('status');
  const statusRow = panel.querySelector('.time-budget-status-row');
  let user = null;
  let today = null;
  let visible = false;
  let notes = new Map();
  let current = null;
  let taskSummary = { minutes: 0, unknown: 0 };

  function putText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function draftMatches(note, minutes) {
    if (note.clearRequested) return minutes === null;
    return !note.badInput && note.draft.trim() !== '' && Number(note.draft) === minutes;
  }

  function resetDraft(note) {
    note.baseMinutes = note.entry.minutes;
    note.baseVersion = note.entry.updatedAt;
    note.draft = draftValue(note.entry.minutes);
    note.badInput = note.dirty = note.clearRequested = note.conflict = note.canResolve = false;
    if (note === current) input.value = note.draft;
  }

  function receive(note, entry) {
    const changed = entry.updatedAt !== note.entry.updatedAt;
    note.entry = entry;
    note.loaded = true;
    if (note.readFailed) note.issue = '';
    note.readFailed = false;
    if (note.editing && note.dirty && (changed || note.conflict)) {
      if (draftMatches(note, entry.minutes)) {
        resetDraft(note);
        note.issue = '';
        note.notice = '已同步保存的设置。';
      } else {
        note.conflict = note.canResolve = true;
      }
    } else if (!note.dirty) {
      if (changed) { note.notice = ''; note.issue = ''; }
      if (changed || note.conflict) resetDraft(note);
    }
  }

  function paint() {
    const note = current;
    const budget = note?.entry.minutes ?? null;
    const known = taskSummary.minutes;
    const unknown = taskSummary.unknown;
    putText(control('amount'), note?.loaded ? budgetLabel(budget) : '—');
    const brief = document.getElementById('budget-brief');
    const over = note?.loaded && budget !== null && known > budget;
    brief.classList.toggle('needs-action', Boolean(over));
    putText(brief, over ? `超出 ${known - budget} 分钟` : note?.readFailed ? '读取失败' : control('amount').textContent);
    putText(control('planned'), budget === null ? `今日待办已估时 ${known} 分钟` : `今日待办已估时 ${known} / ${budget} 分钟`);
    const unknownText = control('unknown');
    unknownText.hidden = unknown === 0;
    putText(unknownText, `${unknown} 项未估时（未计入）`);
    const warning = control('warning');
    const exceeded = budget !== null && known > budget;
    warning.hidden = !exceeded;
    putText(warning, exceeded ? `超出今日可用时间 ${known - budget} 分钟` : '');
    const balance = control('balance');
    balance.hidden = budget === null || exceeded;
    putText(balance, balance.hidden ? '' : `预计还余 ${budget - known} 分钟${unknown ? '（按已估时任务计算）' : ''}`);

    edit.hidden = Boolean(note?.editing);
    edit.disabled = !note?.loaded || Boolean(note.saving);
    edit.setAttribute('aria-expanded', String(Boolean(note?.editing)));
    edit.textContent = budget === null ? '设置' : '修改';
    form.hidden = !note?.editing;
    input.disabled = !note?.loaded || Boolean(note.saving);
    save.disabled = !note?.loaded || Boolean(note.saving) || Boolean(note.conflict && !note.canResolve);
    save.textContent = note?.saving ? '正在保存…' : note?.clearRequested ? '确认清除' : note?.conflict ? '按我的输入保存' : '保存';
    cancel.hidden = Boolean(note?.conflict && note.canResolve);
    cancel.disabled = Boolean(note?.saving);
    clear.hidden = budget === null || Boolean(note?.clearRequested);
    clear.disabled = Boolean(note?.saving || note?.conflict);
    accept.hidden = !note?.conflict || !note.canResolve;
    accept.disabled = Boolean(note?.saving);
    retry.hidden = !note?.readFailed;
    retry.disabled = Boolean(note?.reading || note?.saving);

    let message = '';
    if (note?.saving) message = '正在保存设置…';
    else if (note?.conflict && note.canResolve) message = `其他设备已更新为「${budgetLabel(budget)}」。你的修改仍在，请选择如何保存。`;
    else if (note?.conflict) message = note.issue || '其他设备已更新，正在读取已保存的设置…';
    else if (note?.issue) message = note.issue;
    else if (note?.dirty) message = '有未保存的修改。';
    else if (note?.notice) message = note.notice;
    else if (note?.reading && !note.loaded) message = '正在读取…';
    putText(status, message);
    statusRow.hidden = !message && retry.hidden;
    status.classList.toggle('time-budget-status-error', Boolean(note?.issue || note?.conflict));
  }

  function publish(note) {
    if (note === current) {
      paint();
      onBudgetChange?.();
    }
  }

  async function readBudget() {
    const note = current;
    if (!user || !note || !visible || document.hidden || note.reading || note.saving) return;
    const currentNotes = notes;
    const revision = note.revision;
    note.reading = true;
    paint();
    try {
      const entry = await api(budgetPath(note.date));
      if (currentNotes !== notes || note.revision !== revision) return;
      receive(note, entry);
    } catch {
      if (currentNotes !== notes || note.revision !== revision) return;
      note.readFailed = true;
      note.issue = note.loaded ? '暂时无法同步可用时间。' : '暂时无法读取可用时间。';
    } finally {
      if (note.revision === revision) note.reading = false;
      if (currentNotes === notes) publish(note);
    }
  }

  async function saveBudget(note, minutes) {
    if (note !== current || !note?.loaded || note.saving || (note.conflict && !note.canResolve)) return;
    const currentNotes = notes;
    const expectedUpdatedAt = note.conflict ? note.entry.updatedAt : note.baseVersion;
    note.revision++;
    note.reading = false;
    note.saving = true;
    note.issue = '';
    paint();
    try {
      const entry = await api(budgetPath(note.date), 'PUT', { minutes, expectedUpdatedAt });
      note.entry = entry;
      note.loaded = true;
      note.readFailed = false;
      note.editing = false;
      resetDraft(note);
      note.notice = minutes === null ? '已清除今日可用时间。' : '已保存今日可用时间。';
    } catch (error) {
      if (error.status === 409) {
        note.conflict = true;
        note.canResolve = false;
        note.dirty = true;
      } else {
        note.issue = error.message || '暂时无法保存，修改仍在。';
      }
    } finally {
      note.saving = false;
      if (currentNotes === notes) {
        publish(note);
        if (note === current) {
          if (note.conflict && !note.canResolve) void readBudget();
          else if (!note.editing && visible && !document.hidden) edit.focus();
        }
      }
    }
  }

  edit.addEventListener('click', () => {
    const note = current;
    if (!note?.loaded || note.saving) return;
    note.editing = true;
    note.notice = '';
    resetDraft(note);
    paint();
    input.focus();
  });
  function finishEditing() {
    const note = current;
    note.editing = false;
    resetDraft(note);
    if (!note.readFailed) note.issue = '';
    note.notice = '';
    paint();
    edit.focus();
  }
  cancel.addEventListener('click', finishEditing);
  accept.addEventListener('click', finishEditing);
  input.addEventListener('input', () => {
    const note = current;
    note.draft = input.value;
    note.badInput = input.validity.badInput;
    note.clearRequested = false;
    note.dirty = note.conflict || note.badInput || note.draft !== draftValue(note.baseMinutes);
    if (!note.readFailed) note.issue = '';
    note.notice = '';
    paint();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const note = current;
    if (!note?.editing || (!note.clearRequested && !input.reportValidity())) return;
    void saveBudget(note, note.clearRequested ? null : Number(input.value));
  });
  clear.addEventListener('click', () => {
    const note = current;
    note.clearRequested = note.dirty = true;
    note.draft = '';
    note.badInput = false;
    input.value = '';
    void saveBudget(note, null);
  });
  retry.addEventListener('click', () => void readBudget());
  document.addEventListener('visibilitychange', () => void readBudget());
  window.addEventListener('focus', () => void readBudget());
  window.setInterval(() => void readBudget(), 15000);

  return {
    setContext(context) {
      const entered = !visible && context.visible;
      visible = Boolean(context.visible);
      const changed = user !== context.user || today !== context.today;
      if (user !== context.user) notes = new Map();
      user = context.user;
      today = context.today;
      taskSummary = summarizeTimeBudget(context.tasks ?? [], today);
      if (changed) {
        if (user && today && !notes.has(today)) {
          notes.set(today, { date: today, entry: { date: today, minutes: null, updatedAt: null }, draft: '', revision: 0 });
        }
        current = user ? notes.get(today) : null;
        input.value = current?.draft ?? '';
        publish(current);
        void readBudget();
      } else {
        paint();
        if (entered) void readBudget();
      }
    },
    getBudget(date) {
      return user ? notes.get(date)?.entry.minutes ?? null : null;
    },
  };
}
