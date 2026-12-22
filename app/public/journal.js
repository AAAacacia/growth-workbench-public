const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const dateValue = (date) => new Date(`${date}T00:00:00Z`);
const journalPath = (date) => `/api/journal/${date}`;
const versionOf = (entry) => entry?.updatedAt ?? null;

function dateOffset(date, days) {
  const result = dateValue(date);
  result.setUTCDate(result.getUTCDate() + days);
  if (result.getUTCFullYear() < 1 || result.getUTCFullYear() > 9999) return null;
  return result.toISOString().slice(0, 10);
}

function matchesDraft(note, entry) {
  return note.text === (entry?.text ?? '') && note.nextStep === (entry?.nextStep ?? '');
}

function hasDraft(note) {
  return !matchesDraft(note, note.entry);
}

function acceptEntry(note, entry) {
  note.entry = entry;
  note.text = entry?.text ?? '';
  note.nextStep = entry?.nextStep ?? '';
  note.needsReview = false;
  note.otherEntry = undefined;
}

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = true;
}

export function installJournal({ api, addTask, hasTask }) {
  const panel = document.getElementById('journal-panel');
  panel.innerHTML = `
    <details open class="journal-disclosure">
      <summary class="journal-summary"><span class="journal-title">复盘笔记</span><span id="journal-summary-date"></span></summary>
      <div class="journal-body">
        <div class="journal-date-controls">
          <button id="journal-prev" class="secondary-button" type="button">前一天</button>
          <div class="field journal-date-field">
            <label class="journal-visually-hidden" for="journal-date">复盘日期</label>
            <input id="journal-date" type="date" min="0001-01-01" required>
          </div>
          <button id="journal-next" class="secondary-button" type="button">后一天</button>
          <button id="journal-today" class="text-button" type="button" hidden>回到今天</button>
        </div>
        <p id="journal-other-draft" class="journal-status" aria-live="polite" hidden></p>
        <form class="journal-form">
          <div class="field">
            <label for="journal-text">当天记录</label>
            <textarea id="journal-text" rows="5" maxlength="2000" placeholder="今天做成了什么？哪里卡住了？下次想怎么试？"></textarea>
            <div id="coach-review"></div>
          </div>
          <div class="field">
            <label for="journal-next-step">下一步</label>
            <input id="journal-next-step" type="text" maxlength="240" placeholder="写下一项具体行动" autocomplete="off">
          </div>
          <div class="journal-actions">
            <button id="journal-save" class="primary-button" type="submit">保存笔记</button>
            <button id="journal-add-task" class="secondary-button" type="button" hidden></button>
            <button id="journal-retry" class="text-button" type="button" hidden>重新读取</button>
            <p id="journal-status" class="journal-status" role="status"></p>
          </div>
        </form>
        <details class="journal-comparison" id="journal-comparison" hidden>
          <summary>对照已保存的版本</summary>
          <div class="journal-comparison-body">
            <div><p class="journal-comparison-label">当天记录</p><p id="journal-other-text"></p></div>
            <div><p class="journal-comparison-label">下一步</p><p id="journal-other-step"></p></div>
            <div class="journal-actions">
              <button id="journal-accept" class="secondary-button" type="button">采用已保存的版本</button>
              <button id="journal-overwrite" class="primary-button" type="button">用草稿覆盖</button>
            </div>
          </div>
        </details>
      </div>
    </details>`;

  const disclosure = panel.querySelector('.journal-disclosure');
  const form = panel.querySelector('.journal-form');
  const control = (name) => panel.querySelector(`#journal-${name}`);
  const inputDate = control('date');
  const text = control('text');
  const nextStep = control('next-step');
  const comparison = control('comparison');
  const saveButton = control('save');
  const taskButton = control('add-task');
  const retryButton = control('retry');
  const status = control('status');
  let user = null;
  let today = null;
  let date = null;
  let visible = false;
  let notes = new Map();
  let watchingDraft = false;
  let showingAddedTask = false;

  function dateLabel(value) {
    return (value.slice(0, 4) === today.slice(0, 4) ? shortDate : fullDate).format(dateValue(value));
  }

  function taskIsAdded(note) {
    const id = note?.entry?.nextStepTaskId;
    return Boolean(id && (hasTask ? hasTask(id) : note.addedTaskId === id));
  }

  function paint() {
    const note = notes.get(date);
    const dirty = note && hasDraft(note);
    if (date) control('summary-date').textContent = `${date === today ? '今天 · ' : ''}${dateLabel(date)}`;
    else control('summary-date').textContent = '';
    if (inputDate.value !== (date ?? '')) inputDate.value = date ?? '';
    inputDate.max = today ?? '';
    control('prev').disabled = !date || !dateOffset(date, -1);
    control('next').disabled = !date || date >= today;
    control('today').hidden = !date || date === today;

    const drafts = [...notes].filter(([, entry]) => hasDraft(entry));
    const otherDrafts = drafts.filter(([entryDate]) => entryDate !== date);
    const draftIndicator = control('other-draft');
    const draftNotice = otherDrafts.length === 1
      ? `${dateLabel(otherDrafts[0][0])}的草稿仍在，切回该日期即可继续。`
      : `${otherDrafts.length} 天还有未保存的草稿。`;
    draftIndicator.hidden = otherDrafts.length === 0;
    if (!draftIndicator.hidden && draftIndicator.textContent !== draftNotice) draftIndicator.textContent = draftNotice;
    if (watchingDraft !== (drafts.length > 0)) {
      watchingDraft = drafts.length > 0;
      if (watchingDraft) window.addEventListener('beforeunload', warnBeforeLeaving);
      else window.removeEventListener('beforeunload', warnBeforeLeaving);
    }

    if (text.value !== (note?.text ?? '')) text.value = note?.text ?? '';
    if (nextStep.value !== (note?.nextStep ?? '')) nextStep.value = note?.nextStep ?? '';
    text.disabled = nextStep.disabled = !note?.loaded || Boolean(note.saving);
    saveButton.disabled = !dirty || Boolean(note.saving || note.needsReview);
    retryButton.hidden = !note?.readFailed;
    retryButton.disabled = Boolean(note?.reading);

    const taskDate = date && dateOffset(date, 1);
    const stepTaskId = note?.entry?.nextStepTaskId;
    const added = taskIsAdded(note);
    showingAddedTask = added;
    taskButton.hidden = !taskDate || !note?.nextStep.trim();
    taskButton.textContent = taskDate && added && !dirty
      ? `已加入${dateLabel(taskDate)}任务` : `加入${taskDate ? dateLabel(taskDate) : '次日'}任务`;
    taskButton.disabled = !stepTaskId || added || Boolean(dirty || note.saving || note.creating || note.needsReview);

    const canCompare = note?.otherEntry !== undefined;
    comparison.hidden = !canCompare;
    if (!canCompare) comparison.open = false;
    control('other-text').textContent = note?.otherEntry?.text || '（空白）';
    control('other-step').textContent = note?.otherEntry?.nextStep || '（空白）';
    control('accept').disabled = control('overwrite').disabled = Boolean(note?.saving || note?.reading);

    let message = '';
    if (note?.saving) message = '正在保存笔记…';
    else if (note?.creating) message = '正在加入任务…';
    else if (note?.issue) message = note.issue;
    else if (note?.taskIssue && !added) message = note.taskIssue;
    else if (note?.needsReview) message = '已保存的版本有更新，草稿仍在。';
    else if (dirty) message = '有未保存的修改。';
    else if (note?.notice) message = note.notice;
    else if (note?.reading && !note.loaded) message = '正在读取笔记…';
    else if (note?.loaded && note.entry) message = '已保存。';
    if (status.textContent !== message) status.textContent = message;
    status.classList.toggle('journal-status-error', Boolean(note?.issue || note?.needsReview || (note?.taskIssue && !added)));
  }

  async function readNote() {
    if (!user || !visible || !disclosure.open || document.hidden || !date) return;
    const currentNotes = notes;
    const currentDate = date;
    const note = notes.get(date);
    if (note.reading || note.saving) return;
    const revision = note.revision;
    note.reading = true;
    paint();
    try {
      const { entry } = await api(journalPath(currentDate));
      if (currentNotes !== notes || note.revision !== revision) return;
      if (note.readFailed) note.issue = '';
      note.loaded = true;
      note.readFailed = false;
      const changed = versionOf(entry) !== versionOf(note.entry);
      if ((hasDraft(note) || note.needsReview) && changed && !matchesDraft(note, entry)) {
        if (date === currentDate && (!note.needsReview || versionOf(entry) !== versionOf(note.otherEntry))) {
          comparison.open = false;
        }
        note.needsReview = true;
        note.otherEntry = entry;
      } else if (!hasDraft(note) || changed || note.needsReview) {
        acceptEntry(note, entry);
        if (changed) {
          note.issue = '';
          note.notice = '';
        }
      }
    } catch {
      if (currentNotes !== notes || note.revision !== revision) return;
      note.readFailed = true;
      note.issue = note.loaded ? '暂时无法同步这一天的笔记。' : '暂时无法读取这一天的笔记。';
    } finally {
      if (note.revision === revision) note.reading = false;
      if (currentNotes === notes) paint();
    }
  }

  function selectDate(value) {
    date = value;
    comparison.open = false;
    if (!notes.has(date)) {
      notes.set(date, { text: '', nextStep: '', entry: null, revision: 0 });
    }
    paint();
    void readNote();
  }

  async function saveNote(overwrite) {
    const currentNotes = notes;
    const currentDate = date;
    const note = notes.get(date);
    if (!note?.loaded || note.saving || (overwrite ? note.otherEntry === undefined : !hasDraft(note) || note.needsReview)) return;
    const baseline = overwrite ? note.otherEntry : note.entry;
    note.revision++;
    note.reading = false;
    note.saving = true;
    note.issue = '';
    paint();
    let conflict = false;
    try {
      const { entry } = await api(journalPath(currentDate), 'PUT', {
        text: note.text, nextStep: note.nextStep, expectedUpdatedAt: versionOf(baseline),
      });
      acceptEntry(note, entry);
      note.readFailed = false;
      note.notice = '笔记已保存。';
    } catch (error) {
      if (error.status === 409) {
        note.needsReview = true;
        note.otherEntry = undefined;
        conflict = true;
      } else {
        note.issue = error.message || '暂时无法保存，草稿仍在。';
      }
    } finally {
      note.saving = false;
      if (currentNotes === notes) {
        paint();
        if (conflict && date === currentDate) void readNote();
      }
    }
  }

  function updateDraft() {
    const note = notes.get(date);
    note.text = text.value;
    note.nextStep = nextStep.value;
    if (!note.readFailed) note.issue = '';
    note.taskIssue = '';
    note.notice = '';
    paint();
  }

  async function addNextStep() {
    const currentNotes = notes;
    const note = notes.get(date);
    const id = note?.entry?.nextStepTaskId;
    const plannedDate = date && dateOffset(date, 1);
    if (taskButton.disabled || !id || !plannedDate) return;
    note.creating = true;
    note.taskIssue = '';
    paint();
    try {
      await addTask({ id, title: note.entry.nextStep.trim(), plannedDate });
      note.addedTaskId = id;
      note.notice = `下一步已加入${dateLabel(plannedDate)}的任务。`;
    } catch (error) {
      note.taskIssue = error.message || '暂时无法加入任务，请重试。';
    } finally {
      note.creating = false;
      if (currentNotes === notes) paint();
    }
  }

  inputDate.addEventListener('change', () => {
    if (inputDate.validity.valid) selectDate(inputDate.value);
    else inputDate.value = date;
  });
  control('prev').addEventListener('click', () => selectDate(dateOffset(date, -1)));
  control('next').addEventListener('click', () => selectDate(dateOffset(date, 1)));
  control('today').addEventListener('click', () => selectDate(today));
  control('accept').addEventListener('click', () => {
    const note = notes.get(date);
    if (note.otherEntry === undefined) return;
    acceptEntry(note, note.otherEntry);
    note.issue = '';
    note.notice = '已采用保存的版本。';
    paint();
  });
  control('overwrite').addEventListener('click', () => void saveNote(true));
  text.addEventListener('input', updateDraft);
  nextStep.addEventListener('input', updateDraft);
  disclosure.addEventListener('toggle', () => void readNote());
  retryButton.addEventListener('click', () => void readNote());
  taskButton.addEventListener('click', () => void addNextStep());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void saveNote(false);
  });
  document.addEventListener('visibilitychange', () => void readNote());
  window.addEventListener('focus', () => void readNote());
  window.setInterval(() => void readNote(), 20000);

  return {
    setContext(context) {
      const entered = !visible && context.visible;
      visible = context.visible;
      const previousToday = today;
      today = context.today;
      if (user !== context.user) {
        user = context.user;
        notes = new Map();
        date = null;
        disclosure.open = Boolean(user);
        if (user) selectDate(today);
        else paint();
      } else if (user && previousToday !== today) {
        const note = notes.get(date);
        if (date === previousToday && !note.saving && !hasDraft(note)) selectDate(today);
        else paint();
      } else if (entered) {
        void readNote();
      } else if (visible && taskIsAdded(notes.get(date)) !== showingAddedTask) {
        paint();
      }
    },
  };
}
