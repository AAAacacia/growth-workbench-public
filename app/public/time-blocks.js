const path = '/api/blocks';
const datePath = (date) => `${path}?date=${encodeURIComponent(date)}`;
const blockPath = (id) => `${path}/${encodeURIComponent(id)}`;
const compare = (a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime) || a.id.localeCompare(b.id);

function node(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== undefined) result.textContent = value;
  return result;
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function shiftDate(value, days) {
  if (!validDate(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  const result = date.toISOString().slice(0, 10);
  return validDate(result) ? result : null;
}

function validTime(value) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

const toMinutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const toTime = (value) => [Math.floor(value / 60), value % 60].map((n) => String(n).padStart(2, '0')).join(':');

export function findFreeWindows(blocks, date, startTime, endTime, minutes) {
  const isTime = (value) => typeof value === 'string' && validTime(value);
  if (!Array.isArray(blocks) || typeof date !== 'string' || !validDate(date)
      || !isTime(startTime) || !isTime(endTime) || startTime >= endTime
      || !Number.isSafeInteger(minutes) || minutes <= 0) return null;

  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  const busy = [];
  for (const block of blocks) {
    if (block?.date !== date || block.archived) continue;
    if (!isTime(block.startTime) || !isTime(block.endTime) || block.startTime >= block.endTime) return null;
    const from = Math.max(start, toMinutes(block.startTime));
    const to = Math.min(end, toMinutes(block.endTime));
    if (from < to) busy.push({ from, to });
  }
  busy.sort((a, b) => a.from - b.from);

  const result = { gaps: [], matches: [], totalMinutes: 0, longestMinutes: 0 };
  // The cursor only moves forward, so overlapping and adjacent bookings consume time once.
  let cursor = start;
  function addGap(until) {
    const freeMinutes = until - cursor;
    if (freeMinutes <= 0) return;
    const from = toTime(cursor);
    result.gaps.push({ startTime: from, endTime: toTime(until), minutes: freeMinutes });
    result.totalMinutes += freeMinutes;
    result.longestMinutes = Math.max(result.longestMinutes, freeMinutes);
    if (freeMinutes >= minutes) {
      result.matches.push({ startTime: from, endTime: toTime(cursor + minutes), freeMinutes });
    }
  }
  for (const { from, to } of busy) {
    addGap(from);
    cursor = Math.max(cursor, to);
  }
  addGap(end);
  return result;
}

// For each start time, the longest still-running earlier block is enough to detect an overlap.
// Earlier blocks hidden behind it have already been marked. Adjacent times do not overlap.
export function overlappingBlockIds(blocks) {
  const ids = new Set();
  // The helper accepts a mixed-date list too; only same-day active intervals can collide.
  const sorted = blocks.filter((block) => !block.archived)
    .sort((a, b) => a.date.localeCompare(b.date) || compare(a, b));
  let longest = null;
  for (const block of sorted) {
    if (longest?.date !== block.date) longest = null;
    if (longest && longest.endTime > block.startTime) {
      ids.add(longest.id);
      ids.add(block.id);
    }
    if (!longest || block.endTime > longest.endTime) longest = block;
  }
  return ids;
}

function dateControls(prefix) {
  return `<div class="time-blocks-date-controls">
    <div class="field time-blocks-date-field">
      <label for="${prefix}-date">查看日期</label>
      <input id="${prefix}-date" type="date" min="0001-01-01" max="9999-12-31" required>
    </div>
    <div class="time-blocks-day-buttons">
      <button class="secondary-button" id="${prefix}-previous" type="button" aria-label="查看前一天日程">前一天</button>
      <button class="secondary-button" id="${prefix}-current" type="button">今天</button>
      <button class="secondary-button" id="${prefix}-next" type="button" aria-label="查看后一天日程">后一天</button>
    </div>
  </div>`;
}

export function installTimeBlocks({ api, newId, onCalendarDateChange }) {
  const todayPanel = document.getElementById('time-blocks-today');
  const calendarPanel = document.getElementById('time-blocks-calendar');

  function setupPanel(panel, prefix, heading, calendar = false) {
    panel.innerHTML = `<div class="panel-heading time-blocks-heading">
      <h2>${heading}</h2>
      <div class="block-actions">
        <button class="text-button" id="${prefix}-open" type="button" aria-haspopup="dialog" aria-controls="time-blocks-dialog">管理日程</button>
        <button class="slot-trigger" id="${prefix}-find" type="button" aria-haspopup="dialog" aria-controls="time-blocks-dialog">
          <svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 1.5m2 3.5 6 6"/></svg>找空档
        </button>
      </div>
    </div>
    ${calendar ? dateControls(prefix) : ''}
    <p id="${prefix}-summary" class="time-blocks-muted" role="status"></p>
    <p id="${prefix}-overlap" class="time-blocks-warning" hidden>有时间重叠，可在日程中调整。</p>
    <ul id="${prefix}-list" class="time-blocks-preview-list"></ul>
    <div class="time-blocks-status-row">
      <p id="${prefix}-error" class="time-blocks-error" role="status"></p>
      <button id="${prefix}-retry" class="text-button" type="button" hidden>重新读取</button>
    </div>`;
    return { panel, prefix, byId: (part) => panel.querySelector(`#${prefix}-${part}`), listKey: null };
  }

  const todayCard = setupPanel(todayPanel, 'time-blocks-home', '今日时间安排');
  const calendarCard = setupPanel(calendarPanel, 'time-blocks-cal', '当天日程', true);
  const dialog = node('dialog', 'task-dialog time-blocks-dialog');
  dialog.id = 'time-blocks-dialog';
  dialog.setAttribute('aria-labelledby', 'time-blocks-heading');
  dialog.innerHTML = `<header class="panel-heading">
      <h2 id="time-blocks-heading">当天日程</h2>
      <button class="text-button" id="time-blocks-close" type="button">关闭</button>
    </header>
    <section id="time-blocks-manager">
      ${dateControls('time-blocks-day')}
      <section id="time-blocks-finder" hidden aria-label="查找连续空档">
        <div class="slot-controls">
          <label class="field">最早开始<input id="time-blocks-from" type="time" value="08:00" required></label>
          <label class="field">最晚结束<input id="time-blocks-until" type="time" value="22:00" required></label>
          <label class="field">所需分钟<input id="time-blocks-duration" type="number" min="1" max="1439" value="30" inputmode="numeric" required></label>
        </div>
        <div class="slot-presets" role="group" aria-label="常用时长">
          ${[15, 25, 30, 45, 60, 90].map((n) => `<button type="button" data-minutes="${n}" aria-label="${n} 分钟">${n}</button>`).join('')}
        </div>
        <div class="slot-overview" id="time-blocks-overview" hidden>
          <div class="slot-overview-head">
            <span>空闲合计<strong id="time-blocks-total"></strong></span>
            <span>最长连续<strong id="time-blocks-longest"></strong></span>
          </div>
          <div class="slot-track" id="time-blocks-track" aria-hidden="true"></div>
          <div class="slot-axis">
            <span id="time-blocks-left"></span>
            <span class="slot-key">空闲</span><span class="slot-key busy">已排</span>
            <span id="time-blocks-right"></span>
          </div>
        </div>
        <p id="time-blocks-suggestions" role="status"></p>
        <div id="time-blocks-matches"></div>
        <button type="button" class="text-button" id="time-blocks-fit" hidden></button>
        <button type="button" class="text-button" id="time-blocks-tomorrow" hidden>看明天的空档 →</button>
      </section>
      <div id="time-blocks-records">
      <p class="time-blocks-muted">这里记录当天的计划时间段，不会自动完成任务或计入专注时间。</p>
      <div class="time-blocks-toolbar">
        <p id="time-blocks-summary" class="time-blocks-muted" role="status"></p>
        <button id="time-blocks-create" class="primary-button" type="button">新建日程</button>
      </div>
      <p id="time-blocks-overlap" class="time-blocks-warning" hidden>有时间段重叠，建议检查是否需要调整。</p>
      <ul id="time-blocks-active" class="time-blocks-list"></ul>
      <details id="time-blocks-archive" class="time-blocks-archive" hidden>
        <summary id="time-blocks-archive-title">已归档日程</summary>
        <ul id="time-blocks-archived" class="time-blocks-list"></ul>
      </details>
      </div>
      <div class="time-blocks-status-row">
        <p id="time-blocks-read-error" class="time-blocks-error" role="status"></p>
        <button id="time-blocks-retry" class="text-button" type="button" hidden>重新读取</button>
      </div>
    </section>
    <form id="time-blocks-form" hidden>
      <div class="field">
        <label for="time-blocks-title">日程名称</label>
        <input id="time-blocks-title" type="text" maxlength="240" placeholder="例如：高数复习" autocomplete="off" required>
      </div>
      <div class="field">
        <label for="time-blocks-edit-date">日期</label>
        <input id="time-blocks-edit-date" type="date" min="0001-01-01" max="9999-12-31" required>
      </div>
      <div class="time-blocks-time-grid">
        <div class="field">
          <label for="time-blocks-start">开始时间</label>
          <input id="time-blocks-start" type="time" step="60" required>
        </div>
        <div class="field">
          <label for="time-blocks-end">结束时间</label>
          <input id="time-blocks-end" type="time" step="60" required>
        </div>
      </div>
      <p class="time-blocks-muted" id="time-blocks-editor-hint"></p>
      <p class="time-blocks-warning" id="time-blocks-draft-overlap" hidden>与已有日程在时间上重叠，仍可保存。</p>
      <div class="dialog-actions time-blocks-editor-actions">
        <button class="text-button" id="time-blocks-reload-editor" type="button" hidden>载入最新记录</button>
        <button class="secondary-button" id="time-blocks-back" type="button">取消</button>
        <button class="primary-button" id="time-blocks-save" type="submit">保存</button>
      </div>
    </form>
    <p id="time-blocks-status" class="time-blocks-status" role="status"></p>`;
  document.body.append(dialog);

  const byId = (id) => dialog.querySelector(`#time-blocks-${id}`);
  const manager = byId('manager');
  const form = byId('form');
  const archive = byId('archive');
  const create = byId('create');
  const close = byId('close');
  const status = byId('status');
  const title = byId('title');
  const editDate = byId('edit-date');
  const start = byId('start');
  const end = byId('end');
  const save = byId('save');
  const back = byId('back');
  const reloadEditor = byId('reload-editor');
  const dateInputs = [title, editDate, start, end];
  const finder = byId('finder');
  const from = byId('from');
  const until = byId('until');
  const duration = byId('duration');
  const matches = byId('matches');
  let finding = false;
  let resultKey = null;
  let slotTitle = '';

  let context = { user: null, today: null, calendarDate: null, visibleToday: false, visibleCalendar: false };
  let notes = new Map();
  let dialogDate = null;
  let origin = null;
  let editor = null;
  let writing = null;
  let listKey = null;

  function noteFor(date) {
    if (!context.user || !validDate(date)) return null;
    if (!notes.has(date)) notes.set(date, { date, blocks: null, reading: null, error: '' });
    return notes.get(date);
  }

  function announce(message, error = false) {
    setText(status, message);
    status.classList.toggle('time-blocks-error', error);
  }

  function activeFor(note) {
    return (note?.blocks ?? []).filter((block) => !block.archived);
  }

  function createRow(block, overlap, actions = false) {
    const row = node('li', `time-blocks-row${block.archived ? ' time-blocks-row-archived' : ''}`);
    const info = node('div', 'time-blocks-row-info');
    info.append(node('span', 'time-blocks-row-time', `${block.startTime} – ${block.endTime}`));
    const name = node('div', 'time-blocks-row-name');
    name.append(node('span', 'time-blocks-row-title', block.title));
    if (overlap.has(block.id)) name.append(node('span', 'time-blocks-tag', '重叠'));
    info.append(name);
    row.append(info);
    if (actions) {
      const controls = node('div', 'time-blocks-row-actions');
      const addControl = (action, label) => {
        const button = node('button', 'text-button', label);
        button.type = 'button';
        button.dataset.blockId = block.id;
        button.dataset.blockAction = action;
        button.setAttribute('aria-label', `${label}「${block.title}」`);
        controls.append(button);
      };
      if (!block.archived) addControl('edit', '编辑');
      addControl(block.archived ? 'restore' : 'archive', block.archived ? '恢复' : '归档');
      row.append(controls);
    }
    return row;
  }

  function paintDate(control, date) {
    const input = control('date');
    // Don't reset a date input while someone is typing an incomplete value.
    if (input.dataset.selectedDate !== (date ?? '')) {
      input.dataset.selectedDate = date ?? '';
      input.value = date ?? '';
    }
    const disabled = !context.user || Boolean(writing);
    input.disabled = disabled;
    control('previous').disabled = disabled || !shiftDate(date, -1);
    control('next').disabled = disabled || !shiftDate(date, 1);
    control('current').disabled = disabled || date === context.today;
  }

  function bindDate(control, getDate, onDate) {
    const input = control('date');
    input.addEventListener('change', () => {
      if (!context.user || writing) return;
      if (validDate(input.value)) onDate(input.value);
      else input.value = getDate() ?? '';
    });
    control('previous').addEventListener('click', () => {
      const date = shiftDate(getDate(), -1);
      if (date) onDate(date);
    });
    control('next').addEventListener('click', () => {
      const date = shiftDate(getDate(), 1);
      if (date) onDate(date);
    });
    control('current').addEventListener('click', () => { if (validDate(context.today)) onDate(context.today); });
  }

  function paintCard(card, date, limit, calendar = false) {
    const note = noteFor(date);
    const active = activeFor(note);
    const overlap = overlappingBlockIds(active);
    card.panel.hidden = !context.user;
    card.byId('open').disabled = !context.user || Boolean(writing);
    card.byId('find').disabled = card.byId('open').disabled;
    if (calendar) paintDate(card.byId, date);
    const count = active.length;
    const summary = note?.blocks === null || !note
      ? (note?.error ? '暂时无法读取日程。' : '正在读取日程…')
      : count ? `已安排 ${count} 项${count > limit ? ` · 显示前 ${limit} 项` : ''}` : '还没有安排的时间段。';
    setText(card.byId('summary'), summary);
    if (!calendar) {
      const brief = document.getElementById('blocks-brief');
      brief.classList.toggle('needs-action', Boolean(overlap.size || note?.error));
      setText(brief, note?.error ? '读取失败' : overlap.size ? '时间重叠' : !note?.blocks ? '—' : count ? `${count} 项` : '暂无安排');
    }
    card.byId('overlap').hidden = !overlap.size;
    const key = JSON.stringify([active, limit]);
    if (card.listKey !== key) {
      card.listKey = key;
      card.byId('list').replaceChildren(...active.slice(0, limit).map((block) => createRow(block, overlap)));
    }
    setText(card.byId('error'), note?.error && note.blocks !== null ? '暂时无法同步，显示上次读取的记录。' : '');
    card.byId('retry').hidden = !note?.error;
    card.byId('retry').disabled = Boolean(note?.reading || writing);
  }

  function paintManager() {
    const control = (id) => byId(`day-${id}`);
    paintDate(control, dialogDate);
    const note = noteFor(dialogDate);
    finder.hidden = !finding;
    byId('records').hidden = finding;
    if (finding) {
      setText(byId('read-error'), '');
      byId('retry').hidden = !note?.error;
      byId('retry').disabled = Boolean(note?.reading || writing);
      paintFinder(note);
      return;
    }
    const active = activeFor(note);
    const archived = (note?.blocks ?? []).filter((block) => block.archived);
    const overlap = overlappingBlockIds(active);
    const summary = note?.blocks == null
      ? (note?.error ? '暂时无法读取日程。' : '正在读取日程…')
      : active.length ? `已安排 ${active.length} 项` : '这天还没有安排的时间段。';
    setText(byId('summary'), summary);
    byId('overlap').hidden = !overlap.size;
    create.disabled = !context.user || Boolean(writing) || !validDate(dialogDate);
    setText(byId('read-error'), note?.error && note.blocks !== null ? '暂时无法同步，显示上次读取的记录。' : '');
    byId('retry').hidden = !note?.error;
    byId('retry').disabled = Boolean(note?.reading || writing);

    const key = JSON.stringify([dialogDate, note?.blocks]);
    if (listKey !== key) {
      listKey = key;
      const focused = document.activeElement?.dataset;
      byId('active').replaceChildren(...active.map((block) => createRow(block, overlap, true)));
      byId('archived').replaceChildren(...archived.map((block) => createRow(block, overlap, true)));
      archive.hidden = !archived.length;
      if (!archived.length) archive.open = false;
      setText(byId('archive-title'), `已归档日程（${archived.length}）`);
      if (focused?.blockAction && !editor && dialog.open) {
        const previous = [...dialog.querySelectorAll('[data-block-action]')].find((button) =>
          button.dataset.blockAction === focused.blockAction && button.dataset.blockId === focused.blockId);
        (previous && (!previous.closest('details') || archive.open) ? previous : create).focus({ preventScroll: true });
      }
    }
    for (const button of dialog.querySelectorAll('[data-block-action]')) button.disabled = Boolean(writing);
  }

  function paintFinder(note) {
    const minutes = duration.valueAsNumber;
    const now = new Date();
    const current = now.getHours() * 60 + now.getMinutes() + 1;
    const lower = Math.max(toMinutes(from.value), dialogDate === context.today ? current : 0);
    const upper = toMinutes(until.value);
    const rangeValid = validTime(from.value) && validTime(until.value) && from.value < until.value;
    const key = JSON.stringify([dialogDate, context.today, from.value, until.value, minutes, lower, note?.blocks, note?.error]);
    if (resultKey === key) return;
    resultKey = key;
    for (const button of finder.querySelectorAll('[data-minutes]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === minutes));
    }
    const text = byId('suggestions');
    const fit = byId('fit');
    const tomorrow = byId('tomorrow');
    matches.replaceChildren();
    fit.hidden = tomorrow.hidden = byId('overview').hidden = true;
    if (!rangeValid) return setText(text, '请选择同一天内的时间范围，结束须晚于开始。');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1439) return setText(text, '请填写 1 到 1439 之间的整数分钟。');
    if (dialogDate < context.today) return setText(text, '这一天已过去，请选今天或之后的日期。');
    if (lower >= upper) {
      tomorrow.hidden = false;
      return setText(text, '今天的所选时段已过，可以调晚结束时间或看看明天。');
    }
    if (note?.error) return setText(text, '暂时无法核对最新日程，请重新读取。');
    if (!note?.blocks) return setText(text, '正在核对当天日程…');
    const result = findFreeWindows(note.blocks, dialogDate, toTime(lower), until.value, minutes);
    if (!result) return setText(text, '有日程的时间无效，请先检查当天日程。');
    const { gaps, totalMinutes, longestMinutes } = result;
    byId('overview').hidden = false;
    const format = (value) => value < 60 ? value + ' 分钟' : Math.floor(value / 60) + ' 小时' + (value % 60 ? ' ' + value % 60 + ' 分' : '');
    setText(byId('total'), format(totalMinutes));
    setText(byId('longest'), format(longestMinutes));
    setText(byId('left'), toTime(lower));
    setText(byId('right'), until.value);
    const percent = (n) => 100 * n / (upper - lower) + '%';
    byId('track').replaceChildren(...gaps.map((gap) => {
      const bar = node('span', 'slot-gap');
      bar.style.left = percent(toMinutes(gap.startTime) - lower);
      bar.style.width = percent(gap.minutes);
      bar.title = gap.startTime + ' – ' + gap.endTime;
      return bar;
    }));
    if (!result.matches.length) {
      setText(text, longestMinutes ? `没有连续 ${minutes} 分钟的空档。可缩短时长或扩大范围。` : '所选时段已排满，试试其他时间。');
      if (longestMinutes) {
        fit.hidden = false;
        fit.value = String(longestMinutes);
        setText(fit, `按最长空档查找 · ${longestMinutes} 分钟`);
      } else tomorrow.hidden = dialogDate !== context.today;
      return;
    }
    setText(text, `${result.matches.length} 段可选 · 点选时段，预填 ${minutes} 分钟的日程`);
    for (const slot of result.matches) {
      const pick = node('button', 'slot-choice');
      pick.type = 'button';
      pick.dataset.start = slot.startTime;
      pick.dataset.end = slot.endTime;
      const rest = slot.freeMinutes - minutes;
      pick.append(node('strong', '', slot.startTime + ' – ' + slot.endTime),
        node('span', '', rest ? `还剩 ${format(rest)}` : '刚好排满'));
      matches.append(pick);
    }
  }

  function latestEditorBlock() {
    if (!editor) return null;
    let latest = null;
    for (const note of notes.values()) {
      const block = note.blocks?.find((item) => item.id === editor.id && !item.archived);
      // A conflicting read may still be pending; do not offer to reload the same version.
      if (block && (!editor.block || block.updatedAt > editor.block.updatedAt) && (!latest || block.updatedAt > latest.updatedAt)) latest = block;
    }
    return latest;
  }

  function paintEditor() {
    if (!editor) return;
    for (const input of dateInputs) input.disabled = Boolean(writing);
    save.disabled = Boolean(writing || editor.conflict);
    save.textContent = writing ? '正在保存…' : '保存';
    back.disabled = Boolean(writing);
    reloadEditor.hidden = !editor.conflict || !latestEditorBlock();
    reloadEditor.disabled = Boolean(writing);
    const active = activeFor(noteFor(editDate.value));
    const hasOverlap = validTime(start.value) && validTime(end.value) && start.value < end.value &&
      active.some((item) => item.id !== editor.id && item.startTime < end.value && start.value < item.endTime);
    byId('draft-overlap').hidden = !hasOverlap;
    setText(byId('draft-overlap'), editor.fromSlot ? '这段时间已被占用，请改时间或返回重选。' : '与已有日程在时间上重叠，仍可保存。');
  }

  function paint() {
    paintCard(todayCard, context.today, 3);
    paintCard(calendarCard, context.calendarDate, 6, true);
    if (!dialog.open) return;
    close.disabled = Boolean(writing);
    manager.hidden = Boolean(editor);
    form.hidden = !editor;
    if (editor) paintEditor();
    else paintManager();
  }

  async function read(date) {
    const note = noteFor(date);
    if (!note || document.hidden || note.reading || writing) return;
    const cache = notes;
    const ticket = {};
    note.reading = ticket;
    paint();
    try {
      const result = await api(datePath(date));
      if (cache !== notes || note.reading !== ticket) return;
      note.blocks = [...result.blocks].sort(compare);
      note.error = '';
    } catch (error) {
      if (cache !== notes || note.reading !== ticket) return;
      note.error = error.message || '暂时无法读取日程。';
    } finally {
      if (cache === notes && note.reading === ticket) {
        note.reading = null;
        paint();
      }
    }
  }

  function refreshVisible() {
    if (!context.user || document.hidden || writing) return;
    const dates = new Set();
    if (context.visibleToday) dates.add(context.today);
    if (context.visibleCalendar) dates.add(context.calendarDate);
    if (dialog.open) {
      dates.add(dialogDate);
      if (editor) dates.add(editDate.value);
    }
    for (const date of dates) if (validDate(date)) void read(date);
  }

  function setDialogDate(date) {
    if (!context.user || writing || !validDate(date)) return;
    if (dialogDate !== date) archive.open = false;
    dialogDate = date;
    if (origin === 'calendar') onCalendarDateChange(date);
    announce('');
    paint();
    void read(date);
  }

  function replaceBlock(block) {
    for (const note of notes.values()) {
      if (note.blocks === null) continue;
      note.blocks = note.blocks.filter((item) => item.id !== block.id);
      if (note.date === block.date) note.blocks.push(block);
      note.blocks.sort(compare);
    }
  }

  async function persist(apiPath, method, body) {
    if (!context.user || !dialog.open || writing) return { block: null };
    const ticket = {};
    writing = ticket;
    // Responses to earlier reads may contain a record from before this write.
    for (const note of notes.values()) note.reading = null;
    announce('');
    paint();
    try {
      // A second device might have added a booking since the suggestion was shown.
      if (editor?.fromSlot && method === 'POST') {
        const { blocks } = await api(datePath(body.date));
        if (writing !== ticket) return { block: null };
        const note = noteFor(body.date);
        note.blocks = [...blocks].sort(compare);
        note.error = '';
        if (!blocks.some((item) => item.id === body.id) &&
            activeFor(note).some((item) => item.startTime < body.endTime && body.startTime < item.endTime)) {
          announce('未保存，日程名称已保留。', true);
          return { block: null };
        }
      }
      const { block } = await api(apiPath, method, body);
      if (writing !== ticket) return { block: null };
      replaceBlock(block);
      return { block };
    } catch (error) {
      if (writing !== ticket) return { block: null };
      const conflict = error.status === 409 || error.status === 404;
      if (conflict && editor) editor.conflict = true;
      announce(conflict && editor
        ? '记录已更新或不在原日期。你的输入仍在，请载入最新记录或返回列表后重新选择。'
        : error.message || '暂时无法保存，请重试。', true);
      return { block: null, conflict };
    } finally {
      if (writing === ticket) {
        writing = null;
        paint();
        refreshVisible();
      }
    }
  }

  function showManager(message = '', find = false) {
    slotTitle = find && editor?.fromSlot ? title.value : '';
    editor = null;
    finding = find;
    form.reset();
    for (const input of dateInputs) input.setCustomValidity('');
    setText(byId('heading'), finding ? '找空档' : '当天日程');
    announce(message);
    paint();
    dialog.scrollTop = 0;
    if (dialog.open) (finding || create.disabled ? close : create).focus({ preventScroll: true });
  }

  function showEditor(block = null, slot = null) {
    if (!context.user || !dialog.open || writing) return;
    editor = { id: block?.id ?? newId(), block, conflict: false, fromSlot: Boolean(slot) };
    title.value = block?.title ?? (slot ? slotTitle : '');
    editDate.value = block?.date ?? dialogDate;
    start.value = block?.startTime ?? slot?.start ?? '';
    end.value = block?.endTime ?? slot?.end ?? '';
    setText(back, slot ? '重选空档' : '取消');
    setText(byId('editor-hint'), slot ? '已填入建议时段，可自行调整。保存前会重新核对当天日程。' : '结束时间需晚于开始时间。跨天的计划请分两段记录。');
    for (const input of dateInputs) input.setCustomValidity('');
    setText(byId('heading'), block ? '编辑日程' : '新建日程');
    announce('');
    paint();
    dialog.scrollTop = 0;
    title.focus();
    if (validDate(editDate.value)) void read(editDate.value);
  }

  function openDialog(date, source, find = false) {
    if (!context.user || !validDate(date) || writing || dialog.open) return;
    const sameDate = dialogDate === date;
    dialogDate = date;
    origin = source;
    dialog.showModal();
    if (editor && sameDate && (!find || editor.block || title.value.trim())) {
      paint();
      if (find) announce('还有未保存的日程，保存或取消后即可查找空档。');
      title.focus();
    } else {
      archive.open = false;
      showManager('', find);
    }
    refreshVisible();
  }

  todayCard.byId('open').addEventListener('click', () => openDialog(context.today, 'today'));
  calendarCard.byId('open').addEventListener('click', () => openDialog(context.calendarDate, 'calendar'));
  todayCard.byId('find').addEventListener('click', () => openDialog(context.today, 'today', true));
  calendarCard.byId('find').addEventListener('click', () => openDialog(context.calendarDate, 'calendar', true));
  const updateFinder = () => paintFinder(noteFor(dialogDate));
  for (const input of [from, until, duration]) input.addEventListener('input', updateFinder);
  finder.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || writing || editor) return;
    if (button.dataset.minutes || button === byId('fit')) {
      duration.value = button.dataset.minutes ?? button.value;
      updateFinder();
      if (button.hidden) (matches.firstElementChild ?? duration).focus({ preventScroll: true });
    } else if (button === byId('tomorrow')) {
      setDialogDate(shiftDate(context.today, 1));
      close.focus({ preventScroll: true });
    } else if (button.dataset.start) {
      updateFinder();
      if (matches.contains(button)) showEditor(null, button.dataset);
    }
  });
  todayCard.byId('retry').addEventListener('click', () => void read(context.today));
  calendarCard.byId('retry').addEventListener('click', () => void read(context.calendarDate));
  bindDate(calendarCard.byId, () => context.calendarDate, onCalendarDateChange);
  bindDate((id) => byId(`day-${id}`), () => dialogDate, setDialogDate);
  close.addEventListener('click', () => { if (!writing) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (writing) event.preventDefault(); });
  create.addEventListener('click', () => showEditor());
  back.addEventListener('click', () => { if (!writing) showManager('', Boolean(editor?.fromSlot)); });
  byId('retry').addEventListener('click', () => void read(dialogDate));
  reloadEditor.addEventListener('click', () => {
    const latest = latestEditorBlock();
    if (latest) showEditor(latest);
  });

  manager.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-block-action]');
    if (!button || writing || !dialog.open || editor) return;
    const block = noteFor(dialogDate)?.blocks?.find((item) => item.id === button.dataset.blockId);
    if (!block) return;
    if (button.dataset.blockAction === 'edit') {
      showEditor(block);
      return;
    }
    const archived = button.dataset.blockAction === 'archive';
    const result = await persist(blockPath(block.id), 'PATCH', { archived, expectedUpdatedAt: block.updatedAt });
    if (!result.block || !dialog.open) return;
    announce(archived ? '日程已归档，可从已归档日程恢复。' : '日程已恢复。');
    if (archived) archive.open = true;
    paint();
  });

  for (const input of dateInputs) {
    input.addEventListener('input', () => {
      if (editor?.fromSlot) announce('');
      input.setCustomValidity('');
      if (input === start || input === end) end.setCustomValidity('');
      paintEditor();
    });
  }
  editDate.addEventListener('change', () => { if (validDate(editDate.value)) void read(editDate.value); });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editor || !context.user || writing || editor.conflict) return;
    const data = { title: title.value.trim(), date: editDate.value, startTime: start.value, endTime: end.value };
    const invalid = !data.title || data.title.length > 240 ? [title, '日程名称需要 1–240 个字符。']
      : !validDate(data.date) ? [editDate, '请选择有效的日期。']
      : !validTime(data.startTime) ? [start, '请选择有效的开始时间。']
      : !validTime(data.endTime) || data.endTime <= data.startTime ? [end, '结束时间必须晚于开始时间。'] : null;
    if (invalid) {
      invalid[0].setCustomValidity(invalid[1]);
      invalid[0].reportValidity();
      return;
    }
    const draft = editor;
    const result = draft.block
      ? await persist(blockPath(draft.id), 'PATCH', { ...data, expectedUpdatedAt: draft.block.updatedAt })
      : await persist(path, 'POST', { ...data, id: draft.id });
    if (editor !== draft || !result.block) return;
    setDialogDate(result.block.date);
    showManager(draft.block ? '日程已修改。' : '日程已创建。');
  });

  document.addEventListener('visibilitychange', refreshVisible);
  window.addEventListener('focus', refreshVisible);
  window.setInterval(refreshVisible, 15000);

  return {
    refresh() {
      for (const note of notes.values()) note.reading = null;
      refreshVisible();
    },
    setContext(next) {
      const accountChanged = context.user !== next.user;
      const todayChanged = context.today !== next.today;
      const externalDateChanged = validDate(next.calendarDate) && context.calendarDate !== next.calendarDate;
      const entered = (!context.visibleToday && next.visibleToday) || (!context.visibleCalendar && next.visibleCalendar);
      context = {
        user: next.user, today: next.today,
        calendarDate: validDate(next.calendarDate) ? next.calendarDate : null,
        visibleToday: Boolean(next.visibleToday), visibleCalendar: Boolean(next.visibleCalendar),
      };
      if (accountChanged) {
        if (dialog.open) dialog.close();
        finding = false;
        resultKey = null;
        slotTitle = '';
        from.value = from.defaultValue;
        until.value = until.defaultValue;
        duration.value = duration.defaultValue;
        matches.replaceChildren();
        notes = new Map();
        editor = writing = null;
        dialogDate = null;
        origin = null;
        listKey = todayCard.listKey = calendarCard.listKey = null;
        form.reset();
        byId('active').replaceChildren();
        byId('archived').replaceChildren();
        byId('archive-title').textContent = '已归档日程';
        archive.hidden = true;
        archive.open = false;
        byId('heading').textContent = '当天日程';
        for (const input of dateInputs) input.setCustomValidity('');
        announce('');
      }
      if (dialog.open && !context.visibleToday && !context.visibleCalendar) dialog.close();
      paint();
      if (accountChanged || todayChanged || externalDateChanged || entered) refreshVisible();
    },
  };
}
