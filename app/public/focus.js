const minute = 60_000;
const presetMinutes = [15, 25, 45, 60];

function formatClock(milliseconds) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function localDate() {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

function timerMode(timer) {
  return timer?.mode ?? "task"; // Keep existing task timers saved under the same key.
}

function parseTimer(raw) {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value.id !== "string"
      || !Number.isFinite(value.total) || value.total < minute || value.total > 180 * minute
      || !Number.isFinite(value.remaining) || value.remaining < 0 || value.remaining > value.total
      || (value.endsAt !== null && !Number.isFinite(value.endsAt))) return null;
    const mode = timerMode(value);
    if (mode === "task") return typeof value.taskId === "string" ? value : null;
    if (mode === "free") return typeof value.title === "string" && value.title.length <= 120
      && /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? value : null;
    if (mode === "rest" && value.total === 5 * minute && !value.attempt) return value;
    return null;
  } catch {
    return null;
  }
}

export function installFocus({ getTask, newId, record, recordFree, getToday = localDate }) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId("focus-dialog");
  const duration = byId("focus-duration");
  const durationField = byId("focus-duration-field");
  const status = byId("focus-status");
  const notice = byId("focus-message");
  const toggle = byId("focus-toggle");
  const log = byId("focus-log");
  const discard = byId("focus-discard");
  const bar = byId("focus-bar");
  const clock = byId("focus-time");
  const barClock = byId("focus-bar-time");
  let key = null;
  let selectedId = null;
  let selectedMode = "task";
  let timer = null;
  let saving = false;
  let outcome = null;
  let accountVersion = 0;
  let storedRaw = null;
  let storageAvailable = true;

  function node(tag, className, content) {
    const value = document.createElement(tag);
    if (className) value.className = className;
    if (content !== undefined) value.textContent = content;
    return value;
  }

  const dial = node("div", "focus-dial");
  const dialContent = node("div", "focus-dial-content");
  const dialCaption = node("span", "focus-dial-caption", "剩余时间");
  clock.before(dial);
  dial.append(dialContent);
  dialContent.append(clock, dialCaption);
  clock.removeAttribute("aria-hidden");
  clock.setAttribute("role", "timer");
  clock.setAttribute("aria-live", "off");
  const progress = node("p", "focus-progress-text");
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", "本轮计时进度");
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", "100");
  dial.after(progress);

  const freeTitleField = node("div", "field focus-free-title-field");
  const freeTitleLabel = node("label", "", "这次要专注什么？（选填）");
  const freeTitle = node("input");
  freeTitle.id = "focus-free-title";
  freeTitle.type = "text";
  freeTitle.maxLength = 120;
  freeTitle.placeholder = "例如：阅读、思考或整理";
  freeTitle.autocomplete = "off";
  freeTitleLabel.htmlFor = freeTitle.id;
  freeTitleField.append(freeTitleLabel, freeTitle);
  durationField.before(freeTitleField);

  const presetGroup = node("div", "focus-presets");
  presetGroup.setAttribute("role", "group");
  presetGroup.setAttribute("aria-label", "常用专注时长");
  const presets = presetMinutes.map((value) => {
    const button = node("button", "focus-preset", `${value} 分钟`);
    button.type = "button";
    button.addEventListener("click", () => {
      if (!timer && !outcome && !saving) {
        duration.value = String(value);
        refresh();
      }
    });
    presetGroup.append(button);
    return { button, value };
  });
  duration.before(presetGroup);
  const customDuration = node("div", "focus-custom-duration");
  const customCaption = node("span", "focus-custom-caption", "或自定时长");
  duration.before(customDuration);
  customDuration.append(customCaption, duration);
  const rest = node("button", "secondary-button", "休息 5 分钟");
  rest.type = "button";
  rest.id = "focus-rest";
  rest.hidden = true;
  rest.title = "手动开始休息倒计时，休息不计入专注用时";
  toggle.after(rest);

  function setNotice(text) {
    notice.textContent = text;
    notice.hidden = !text;
  }

  function adopt(value) {
    timer = value;
    if (timer) {
      selectedMode = timerMode(timer);
      selectedId = timer.taskId ?? null;
      if (selectedMode === "free") freeTitle.value = timer.title;
      outcome = null;
    } else if (selectedMode === "rest") {
      selectedMode = "free";
      selectedId = null;
      duration.value = "25";
      freeTitle.value = "";
    }
  }

  function syncStorage() {
    if (!key || !storageAvailable) return false;
    try {
      const raw = localStorage.getItem(key);
      if (raw === storedRaw) return false;
      storedRaw = raw;
      adopt(parseTimer(raw));
      return true;
    } catch {
      storageAvailable = false;
      return false;
    }
  }

  function persist(value) {
    adopt(value);
    if (!key || !storageAvailable) return;
    try {
      const raw = timer ? JSON.stringify(timer) : null;
      if (raw) localStorage.setItem(key, raw);
      else localStorage.removeItem(key);
      storedRaw = raw;
    } catch {
      // Keep the timer running in this page when browser storage is unavailable.
      storageAvailable = false;
    }
  }

  // Serialize browser-local state changes across tabs where Web Locks is available.
  // A synchronous read-before-write and the API's record ID protect retries on other origins too.
  async function locked(work, version = accountVersion, lockKey = key) {
    if (!lockKey || version !== accountVersion) return;
    let entered = false;
    const run = () => {
      entered = true;
      if (version === accountVersion && lockKey === key) return work();
    };
    if (typeof navigator.locks?.request === "function") {
      try { return await navigator.locks.request(`focus-state:${lockKey}`, run); }
      catch (error) { if (entered) throw error; }
    }
    return run();
  }

  async function act(work) {
    const version = accountVersion;
    const expected = timer;
    try {
      return await locked(() => {
        if (syncStorage() || timer !== expected) {
          setNotice("另一页已更新专注状态，请确认后继续。");
          refresh();
          return;
        }
        return work();
      }, version);
    } catch (error) {
      if (version === accountVersion) setNotice(error.message || "这次操作没有成功，请重试。");
    }
  }

  function remaining() {
    if (!timer) return Math.max(0, Number(duration.value) || 0) * minute;
    return timer.endsAt === null ? timer.remaining : Math.min(timer.remaining, Math.max(0, timer.endsAt - Date.now()));
  }

  function announce(text) {
    if (status.textContent !== text) status.textContent = text;
  }

  function refresh() {
    if (!key) return;
    const mode = timer ? timerMode(timer) : selectedMode;
    const time = outcome ? outcome.minutes * minute : remaining();
    const task = mode === "task" ? getTask(timer?.taskId ?? selectedId) : null;
    const title = mode === "free" ? (timer?.title || outcome?.title || "自由专注")
      : mode === "rest" ? "放松一下" : task?.title ?? "正在同步任务…";
    const total = timer?.total ?? outcome?.total ?? Math.max(0, Number(duration.value) || 0) * minute;
    const completed = total && (timer || outcome) ? Math.floor((outcome ? time : total - time) / total * 100) : 0;
    const isRunning = Boolean(timer && timer.endsAt !== null && time > 0);
    const isRest = mode === "rest";
    const blocked = mode === "task" && (!task || task.archived);
    byId("focus-title").textContent = mode === "free" ? "自由专注" : isRest ? "休息计时" : "专注计时";
    byId("focus-task-title").textContent = title;
    byId("focus-bar-task").textContent = title;
    clock.textContent = formatClock(time);
    barClock.textContent = formatClock(time);
    dial.style.setProperty("--focus-progress", `${completed}%`);
    dial.dataset.phase = isRest ? "rest" : "focus";
    dialCaption.textContent = outcome ? "已记录用时" : isRest ? "休息剩余" : "专注剩余";
    progress.textContent = outcome ? `计划 ${Math.round(total / minute)} 分钟 · ${completed}% 已记录`
      : timer ? `已完成 ${completed}% · 本轮 ${Math.round(total / minute)} 分钟` : "选择一个时长，开始这一轮。";
    progress.setAttribute("aria-valuenow", String(completed));
    bar.hidden = !timer;
    bar.dataset.phase = isRest ? "rest" : "focus";
    durationField.hidden = Boolean(timer || outcome || isRest);
    freeTitleField.hidden = mode !== "free" || Boolean(timer || outcome);
    presets.forEach(({ button, value }) => button.setAttribute("aria-pressed", String(duration.valueAsNumber === value)));
    const elapsedMinutes = timer ? Math.floor((timer.total - time) / minute) : 0;
    log.hidden = !timer || Boolean(outcome) || isRest;
    log.disabled = saving || elapsedMinutes < 1 || blocked;
    log.textContent = timer?.attempt ? `重试记录 ${elapsedMinutes} 分钟` : `记录${elapsedMinutes ? ` ${elapsedMinutes} 分钟` : "用时"}`;
    toggle.hidden = Boolean(outcome) || Boolean(timer && time === 0);
    toggle.disabled = saving || blocked || Boolean(timer?.attempt);
    toggle.textContent = !timer ? "开始" : isRunning ? "暂停" : "继续";
    discard.hidden = Boolean(outcome);
    discard.disabled = saving;
    discard.textContent = isRest ? "结束休息" : "取消这次";
    rest.hidden = !outcome;
    rest.disabled = saving;
    byId("focus-hide").disabled = saving;
    if (outcome) announce(`已记录 ${outcome.minutes} 分钟。`);
    else if (task?.archived) announce("任务已归档。恢复任务后可以记录本次用时。");
    else if (timer?.attempt) announce("本轮用时已锁定。如未确认保存，请点击重试记录。");
    else if (!timer) announce(mode === "free" ? "不绑定任务，累计满 1 分钟即可记录。" : "");
    else if (isRest) announce(time === 0 ? "休息结束。准备好后再开始下一轮。" : isRunning ? "休息进行中（不计入专注用时）" : "休息已暂停。");
    else if (time === 0) announce(mode === "free" ? "本轮结束，可以记录自由专注用时。" : "本轮结束，可以记录到任务。");
    else if (isRunning) announce("专注进行中");
    else announce(elapsedMinutes ? "已暂停，可以继续或记录用时。" : "已暂停。累计满 1 分钟可以记录。");
  }

  function open(task) {
    if (!key) return;
    syncStorage();
    outcome = null;
    setNotice("");
    if (!timer && task) {
      selectedMode = "task";
      selectedId = task.id;
      duration.value = String(Math.min(task.estimateMinutes || 25, 180));
    }
    if (!timer && (selectedMode !== "task" || !selectedId)) return;
    if (timer && task && (timerMode(timer) !== "task" || timer.taskId !== task.id)) {
      setNotice("请先结束当前这轮专注，再切换任务。");
    }
    refresh();
    if (!dialog.open) dialog.showModal();
  }

  function openFree() {
    if (!key) return;
    syncStorage();
    outcome = null;
    setNotice("");
    if (!timer) {
      selectedMode = "free";
      selectedId = null;
      freeTitle.value = "";
      duration.value = "25";
    } else if (timerMode(timer) !== "free") setNotice("请先结束当前这一轮，再开始自由专注。");
    refresh();
    if (!dialog.open) dialog.showModal();
  }

  function setAccount(username) {
    accountVersion++;
    key = username ? `workbench.focus.v1.${username}` : null;
    selectedId = null;
    selectedMode = "task";
    saving = false;
    outcome = null;
    timer = null;
    freeTitle.value = "";
    duration.value = "25";
    storageAvailable = true;
    storedRaw = null;
    syncStorage();
    setNotice("");
    if (dialog.open) dialog.close();
    bar.hidden = true;
    refresh();
  }

  toggle.addEventListener("click", () => void act(() => {
    const mode = timer ? timerMode(timer) : selectedMode;
    const task = mode === "task" ? getTask(timer?.taskId ?? selectedId) : null;
    if ((mode === "task" && (!task || task.archived)) || saving || timer?.attempt) return;
    setNotice("");
    if (!timer) {
      if (!duration.reportValidity() || !Number.isInteger(duration.valueAsNumber)) {
        setNotice("请填写 1–180 分钟。");
        duration.focus();
        return;
      }
      if (mode === "free" && !freeTitle.reportValidity()) return;
      const total = duration.valueAsNumber * minute;
      const fields = mode === "free" ? { mode, title: freeTitle.value.trim() }
        : { mode: "task", taskId: selectedId };
      persist({ id: newId(), ...fields, date: getToday() || localDate(), total, remaining: total, endsAt: Date.now() + total, attempt: false });
    } else if (timer.endsAt !== null) {
      persist({ ...timer, remaining: remaining(), endsAt: null });
    } else if (timer.remaining > 0) {
      persist({ ...timer, endsAt: Date.now() + timer.remaining });
    }
    refresh();
  }));

  async function logFocus() {
    const version = accountVersion;
    const current = await act(() => {
      if (!timer || timerMode(timer) === "rest" || saving) return;
      const mode = timerMode(timer);
      const task = mode === "task" ? getTask(timer.taskId) : null;
      if (mode === "task" && (!task || task.archived)) return;
      const time = remaining();
      const count = Math.floor((timer.total - time) / minute);
      if (!count) return;
      // Freeze the attempted payload before any network I/O, preserving exact retries even after reload.
      persist({ ...timer, remaining: time, endsAt: null, attempt: true });
      saving = true;
      setNotice("");
      refresh();
      return { ...timer, minutes: count };
    });
    if (!current || version !== accountVersion) return;
    if (timer?.id !== current.id) {
      saving = false;
      refresh();
      return;
    }
    let saved = false;
    try {
      saved = timerMode(current) === "free"
        ? await recordFree({ id: current.id, title: current.title, date: current.date, minutes: current.minutes })
        : await record(current.taskId, current.id, current.minutes, current.date);
    } catch (error) {
      if (version === accountVersion && timer?.id === current.id) setNotice(error.message || "保存未确认，请重试。");
    } finally {
      if (version === accountVersion) await locked(() => {
        syncStorage();
        saving = false;
        if (saved && (!timer || timer.id === current.id && timer.attempt)) {
          selectedId = current.taskId ?? null;
          selectedMode = timerMode(current);
          persist(null);
          outcome = { minutes: current.minutes, total: current.total, title: current.title };
          setNotice("");
        } else if (!saved && timer?.id === current.id && !notice.textContent) {
          setNotice("保存未确认，请重试记录。不会重复累计同一条记录。");
        }
        refresh();
      }, version);
    }
  }

  log.addEventListener("click", () => void logFocus());
  discard.addEventListener("click", () => void act(() => {
    if (saving) return;
    // Cancelling an unconfirmed save can abandon its retry, but cannot undo a successful server write.
    if (timer?.attempt && !window.confirm("本轮记录可能已经保存。确定放弃重试吗？")) return;
    persist(null);
    refresh();
    dialog.close();
  }));
  rest.addEventListener("click", () => void act(() => {
    if (!outcome || timer || saving) return;
    outcome = null;
    setNotice("");
    const total = 5 * minute;
    persist({ id: newId(), mode: "rest", total, remaining: total, endsAt: Date.now() + total, attempt: false });
    refresh();
  }));
  byId("focus-open").addEventListener("click", () => open());
  byId("focus-free-open")?.addEventListener("click", openFree);
  byId("focus-hide").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
  duration.addEventListener("input", refresh);
  window.addEventListener("storage", (event) => {
    if (key && (event.key === key || event.key === null) && syncStorage()) refresh();
  });
  window.addEventListener("focus", () => { if (syncStorage()) refresh(); });
  window.setInterval(() => {
    if (timer && timer.endsAt !== null && formatClock(remaining()) !== clock.textContent) refresh();
  }, 500);
  return { open, openFree, setAccount, refresh };
}
