const studyPath = "/api/study";
const itemPath = (id) => `${studyPath}/${encodeURIComponent(id)}`;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function dateLabel(date) {
  return date;
}

function bySchedule(first, second) {
  return first.nextDate.localeCompare(second.nextDate) || first.id.localeCompare(second.id);
}

export function installStudyReview({ api, newId }) {
  const panel = document.getElementById("study-review-panel");
  panel.setAttribute("aria-labelledby", "study-heading");
  panel.innerHTML = `
    <div class="panel-heading study-header"><h2 id="study-heading">学习复习</h2>
      <button class="text-button" type="button" data-manage aria-haspopup="dialog" aria-controls="study-dialog">管理</button>
    </div>
    <div class="study-summary-row">
      <p class="study-muted" data-summary role="status"></p>
      <button class="secondary-button study-start" type="button" data-start aria-haspopup="dialog" aria-controls="study-dialog" hidden>开始复习</button>
    </div>
    <p class="form-message" data-card-message role="status"></p>
    <dialog class="task-dialog study-dialog" id="study-dialog" aria-labelledby="study-dialog-heading">
      <div class="panel-heading">
        <h2 id="study-dialog-heading">管理学习项</h2>
        <button type="button" class="text-button" data-close>关闭</button>
      </div>
      <div data-manager>
        <button class="secondary-button" type="button" data-new>新建学习项</button>
        <p class="study-muted study-manager-empty" data-empty></p>
        <ul class="study-list" data-active></ul>
        <details class="study-archive" data-archive hidden>
          <summary data-archive-summary>已归档</summary>
          <ul class="study-list" data-archived></ul>
        </details>
      </div>
      <form data-editor hidden>
        <div class="field">
          <label for="study-title">学习项名称</label>
          <input id="study-title" type="text" maxlength="120" placeholder="例如：线性代数 · 特征值" required>
        </div>
        <div class="field">
          <label for="study-cue">回忆提示（可选）</label>
          <textarea id="study-cue" maxlength="500" rows="3" placeholder="复习时要试着回答什么？"></textarea>
        </div>
        <div class="field">
          <label for="study-reference">参考答案（可选）</label>
          <textarea id="study-reference" maxlength="1000" rows="3" placeholder="复习时默认隐藏，可按需查看"></textarea>
        </div>
        <div class="field" data-first-date>
          <label for="study-date">首次复习日期</label>
          <input id="study-date" type="date" min="0001-01-01" max="9999-12-31" required>
        </div>
        <div class="dialog-actions">
          <button type="button" class="secondary-button" data-back>返回</button>
          <button type="submit" class="primary-button" data-save>保存</button>
        </div>
      </form>
      <div class="study-review" data-review hidden>
        <div class="study-prompt">
          <p class="study-muted" data-review-hint></p>
          <h3 data-review-title tabindex="-1"></h3>
          <p class="study-text" data-cue></p>
        </div>
        <details class="study-answer" data-answer hidden>
          <summary>查看参考答案</summary>
          <div class="study-text" data-reference></div>
        </details>
        <div class="study-rating" data-rating>
          <p class="study-muted">根据自己的回忆情况选择</p>
          <div class="study-rate-actions">
            <button type="button" class="primary-button" data-remembered>记得</button>
            <button type="button" class="secondary-button" data-practice>再练</button>
          </div>
          <p class="study-muted">记得会逐步拉长间隔，再练会安排到明天。不选择则保留原来的日期。</p>
        </div>
        <div class="study-row-controls" data-review-tools>
          <button type="button" class="text-button" data-review-manage>管理学习项</button>
          <button type="button" class="text-button" data-review-edit>编辑本项</button>
        </div>
      </div>
      <div class="study-confirmation" data-confirmation hidden>
        <h3 data-confirmation-heading tabindex="-1">已记录本次复习</h3>
        <p class="study-muted" data-confirmation-text role="status"></p>
        <button class="secondary-button" type="button" data-next>复习下一项</button>
      </div>
      <p class="form-message" data-dialog-message role="status"></p>
    </dialog>`;

  const select = (selector) => panel.querySelector(selector);
  const manage = select("[data-manage]");
  const start = select("[data-start]");
  const summary = select("[data-summary]");
  const cardMessage = select("[data-card-message]");
  const dialog = select("dialog");
  const dialogHeading = select("#study-dialog-heading");
  const dialogMessage = select("[data-dialog-message]");
  const manager = select("[data-manager]");
  const create = select("[data-new]");
  const archive = select("[data-archive]");
  const form = select("[data-editor]");
  const titleInput = select("#study-title");
  const cueInput = select("#study-cue");
  const referenceInput = select("#study-reference");
  const firstDate = select("[data-first-date]");
  const dateInput = select("#study-date");
  const reviewPanel = select("[data-review]");
  const reviewManage = select("[data-review-manage]");
  const reviewEdit = select("[data-review-edit]");
  const answer = select("[data-answer]");
  const remember = select("[data-remembered]");
  const practice = select("[data-practice]");
  const confirmation = select("[data-confirmation]");
  const next = select("[data-next]");
  const close = select("[data-close]");

  let user = null;
  let today = null;
  let visible = false;
  let items = null;
  let reading = null;
  let writing = null;
  let mode = null;
  let editor = null;
  let review = null;
  let loadError = "";

  const canAct = () => Boolean(user && visible && !writing);
  const isDue = (item) => !item.archived && item.nextDate <= today;
  const dueItems = () => (items ?? []).filter(isDue).sort(bySchedule);
  const latest = (item) => {
    const cached = items?.find((entry) => entry.id === item.id);
    return cached?.updatedAt > item.updatedAt ? cached : item;
  };

  function replaceItem(item) {
    const current = (items ?? []).find((entry) => entry.id === item.id);
    if (current?.updatedAt > item.updatedAt) return;
    items = [...(items ?? []).filter((entry) => entry.id !== item.id), item];
  }

  function controls(row, item) {
    const actions = element("div", "study-row-controls");
    function button(label, key, run) {
      const control = element("button", "text-button", label);
      control.type = "button";
      control.dataset.studyAction = `${key}-${item.id}`;
      control.setAttribute("aria-label", `${label}「${item.title}」`);
      control.disabled = !canAct();
      control.addEventListener("click", () => { if (canAct()) run(); });
      actions.append(control);
    }
    button("编辑", "edit", () => showEditor(item));
    button(item.archived ? "恢复" : "归档", "archive", () => void setArchived(item));
    row.append(actions);
  }

  function itemRow(item) {
    const row = element("li", "study-row");
    const details = element("div", "study-row-main");
    const title = element("span", "study-row-title", item.title);
    const status = item.archived ? "已归档 · 原复习日期" : item.nextDate <= today ? "待复习 · 原定" : "下次复习";
    const date = element("p", "study-muted", `${status} `);
    const time = element("time", "", dateLabel(item.nextDate));
    time.dateTime = item.nextDate;
    date.append(time);
    details.append(title, date);
    row.append(details);
    controls(row, item);
    return row;
  }

  function renderManager() {
    const active = (items ?? []).filter((item) => !item.archived).sort(bySchedule);
    const archived = (items ?? []).filter((item) => item.archived).sort(bySchedule);
    const focused = document.activeElement?.dataset.studyAction;
    select("[data-active]").replaceChildren(...active.map(itemRow));
    select("[data-archived]").replaceChildren(...archived.map(itemRow));
    archive.hidden = !archived.length;
    if (!archived.length) archive.open = false;
    select("[data-archive-summary]").textContent = `已归档（${archived.length}）`;
    select("[data-empty]").textContent = !items ? (loadError ? "暂时无法加载学习项。" : "正在加载学习项…")
      : !active.length ? "还没有在用的学习项。" : "";
    if (focused && canAct()) {
      const restored = [...manager.querySelectorAll("[data-study-action]")].find((button) => button.dataset.studyAction === focused);
      ((restored && !restored.closest("[data-archive]:not([open])")) ? restored : create).focus({ preventScroll: true });
    }
  }

  function render() {
    const due = dueItems();
    const text = items === null ? (loadError ? "暂时无法加载复习安排。" : "正在加载复习安排…")
      : due.length ? `今天待复习 ${due.length} 项` : items.some((item) => !item.archived) ? "今天没有待复习项。" : "还没有在用的学习项。";
    if (summary.textContent !== text) summary.textContent = text;
    const brief = document.getElementById("study-brief");
    brief.textContent = loadError ? "读取失败" : !items ? "—" : due.length ? `${due.length} 项待复习` : "今日无待复习";
    brief.classList.toggle("needs-action", Boolean(due.length));
    if (cardMessage.textContent !== loadError) cardMessage.textContent = loadError;
    manage.textContent = items && items.length === 0 ? "新建" : "管理";
    manage.disabled = start.disabled = !canAct();
    start.hidden = !due.length;
    close.disabled = create.disabled = !canAct();
    for (const control of form.querySelectorAll("input, textarea, button")) control.disabled = !canAct();
    // Hidden required date fields must not participate in edit validation.
    if (mode === "editor" && editor?.item) dateInput.disabled = true;
    reviewManage.disabled = reviewEdit.disabled = !canAct();
    remember.disabled = practice.disabled = !canAct() || !review || !isDue(review.item);
    if (mode === "review" && review && !review.operations.size && latest(review.item) !== review.item) {
      remember.disabled = practice.disabled = true;
      dialogMessage.textContent = "这项内容已更新，请重新打开后查看最新安排。";
    }
    next.disabled = !canAct();
    next.hidden = !due.length;
    if (dialog.open && mode === "manager") renderManager();
  }

  function showMode(value) {
    mode = value;
    manager.hidden = value !== "manager";
    form.hidden = value !== "editor";
    reviewPanel.hidden = value !== "review";
    confirmation.hidden = value !== "confirmation";
    dialogMessage.textContent = "";
  }

  function showManager() {
    if (!user || !visible) return;
    editor = null;
    review = null;
    answer.open = false;
    showMode("manager");
    dialogHeading.textContent = "管理学习项";
    render();
    if (!create.disabled) create.focus();
  }

  function showEditor(item = null) {
    if (!canAct()) return;
    editor = { id: item?.id ?? newId(), item };
    showMode("editor");
    dialogHeading.textContent = item ? "编辑学习项" : "新建学习项";
    titleInput.value = item?.title ?? "";
    titleInput.setCustomValidity("");
    cueInput.value = item?.cue ?? "";
    referenceInput.value = item?.reference ?? "";
    firstDate.hidden = Boolean(item);
    dateInput.value = item?.nextDate ?? today;
    render();
    titleInput.focus();
  }

  function showReview(item, fromSearch = false) {
    if (!canAct() || !item) return;
    if (!dialog.open) dialog.showModal();
    editor = null;
    review = { item, date: today, operations: new Map() };
    showMode("review");
    const due = isDue(item);
    dialogHeading.textContent = due ? "学习复习" : "预览学习项";
    select("[data-review-hint]").textContent = due ? "先不看答案，试着自己回忆。"
      : item.archived ? "已归档 · 仅供查看，不计入复习。"
      : `下次复习 ${dateLabel(item.nextDate)} · 预览不会改变复习日期。`;
    select("[data-rating]").hidden = !due;
    select("[data-review-tools]").hidden = !fromSearch;
    select("[data-review-title]").textContent = item.title;
    select("[data-cue]").textContent = item.cue;
    select("[data-cue]").hidden = !item.cue;
    select("[data-reference]").textContent = item.reference;
    answer.open = false;
    answer.hidden = !item.reference;
    render();
    select("[data-review-title]").focus();
  }

  async function refresh() {
    if (!user || !today || !visible || document.hidden || reading || writing) return;
    const ticket = {};
    reading = ticket;
    try {
      const { items: result } = await api(studyPath);
      if (reading !== ticket) return;
      if (loadError || JSON.stringify(result) !== JSON.stringify(items)) {
        items = result;
        loadError = "";
        render();
      }
    } catch (error) {
      if (reading !== ticket) return;
      loadError = error.message || "复习安排加载失败，请稍后重试。";
      render();
    } finally {
      if (reading === ticket) reading = null;
    }
  }

  async function write(path, method, body, apply) {
    if (!canAct()) return false;
    const ticket = {};
    writing = ticket;
    reading = null;
    dialogMessage.textContent = "";
    render();
    try {
      const { item } = await api(path, method, body);
      if (writing !== ticket) return false;
      replaceItem(item);
      if (visible && dialog.open) apply?.(item);
      return true;
    } catch (error) {
      if (writing === ticket && visible && dialog.open) {
        let message = error.message || "暂时无法保存，请重试。";
        if (error.status === 409 && mode === "review") message += " 请关闭后重新开始复习。";
        else if (error.status === 409 && mode === "editor") message += " 请返回列表后重新打开该学习项。";
        dialogMessage.textContent = message;
      }
      return false;
    } finally {
      if (writing === ticket) {
        writing = null;
        render();
        void refresh();
      }
    }
  }

  async function setArchived(item) {
    const saved = await write(itemPath(item.id), "PATCH", { archived: !item.archived, expectedUpdatedAt: item.updatedAt });
    if (saved && dialog.open && mode === "manager") {
      const control = [...manager.querySelectorAll("[data-study-action]")].find((button) => button.dataset.studyAction === `archive-${item.id}`);
      ((control && !control.closest("[data-archive]:not([open])")) ? control : create).focus();
    }
  }

  async function rate(result) {
    if (!canAct() || mode !== "review" || !review) return;
    const session = review;
    const { item, date } = session;
    if (!isDue(item) || date !== today || (!session.operations.size && latest(item) !== item)) return;
    // A lost response can be retried with exactly the same operation, including its version.
    const id = session.operations.get(result) ?? newId();
    session.operations.set(result, id);
    const saved = await write(`${itemPath(item.id)}/rate`, "POST", {
      id, date, result, expectedUpdatedAt: item.updatedAt,
    }, (updated) => {
      if (review !== session) return;
      showMode("confirmation");
      dialogHeading.textContent = "本次复习";
      answer.open = false;
      select("[data-confirmation-text]").textContent = `${updated.title} · 下次复习：${dateLabel(updated.nextDate)}。`;
      review = null;
    });
    if (saved && dialog.open && mode === "confirmation") select("[data-confirmation-heading]").focus();
  }

  manage.addEventListener("click", () => {
    if (!canAct() || dialog.open) return;
    dialog.showModal();
    showManager();
    if (items?.length === 0) showEditor();
  });
  start.addEventListener("click", () => showReview(dueItems()[0]));
  next.addEventListener("click", () => showReview(dueItems()[0]));
  reviewManage.addEventListener("click", showManager);
  reviewEdit.addEventListener("click", () => {
    if (review) showEditor(latest(review.item));
  });
  create.addEventListener("click", () => showEditor());
  select("[data-back]").addEventListener("click", showManager);
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (writing) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    mode = null;
    editor = null;
    review = null;
    answer.open = false;
    select("[data-review-hint]").textContent = "";
    select("[data-review-title]").textContent = "";
    select("[data-cue]").textContent = "";
    select("[data-reference]").textContent = "";
    form.reset();
    dialogMessage.textContent = "";
    if (user && visible && document.activeElement === document.body) (start.hidden ? manage : start).focus();
  });
  remember.addEventListener("click", () => void rate("remembered"));
  practice.addEventListener("click", () => void rate("practice"));
  titleInput.addEventListener("input", () => titleInput.setCustomValidity(""));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canAct() || !editor) return;
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.setCustomValidity("请填写学习项名称。");
      titleInput.reportValidity();
      return;
    }
    const draft = editor;
    const { item, id } = draft;
    const cue = cueInput.value.trim();
    const reference = referenceInput.value.trim();
    const fields = { title, cue, reference };
    const changes = item ? Object.fromEntries(Object.entries(fields).filter(([key, value]) => item[key] !== value)) : fields;
    if (item && !Object.keys(changes).length) {
      showManager();
      return;
    }
    const payload = item ? { ...changes, expectedUpdatedAt: item.updatedAt } : { ...fields, id, nextDate: dateInput.value };
    const saved = await write(item ? itemPath(id) : studyPath, item ? "PATCH" : "POST", payload, () => {
      if (editor === draft) showManager();
    });
    if (saved && dialog.open && mode === "manager") create.focus();
  });

  document.addEventListener("visibilitychange", () => { if (document.hidden) reading = null; else void refresh(); });
  window.addEventListener("focus", () => void refresh());
  window.setInterval(() => void refresh(), 5000);

  return {
    openItem(item) {
      if (!canAct() || dialog.open || !item?.id) return;
      showReview(latest(item), true);
    },
    setContext(context) {
      if (user === context.user && today === context.today && visible === context.visible) return;
      const changedAccount = user !== context.user;
      const changedDay = today !== context.today;
      ({ user, today, visible } = context);
      if (changedAccount) {
        items = null;
        reading = writing = null;
        loadError = "";
        archive.open = false;
        select("[data-active]").replaceChildren();
        select("[data-archived]").replaceChildren();
      }
      if (changedAccount || changedDay || !visible) {
        if (dialog.open) dialog.close();
        mode = editor = review = null;
        reading = null;
        form.reset();
        select("[data-review-hint]").textContent = "";
        select("[data-review-title]").textContent = "";
        select("[data-cue]").textContent = "";
        select("[data-reference]").textContent = "";
        select("[data-confirmation-text]").textContent = "";
        dialogMessage.textContent = "";
      }
      panel.hidden = !user;
      render();
      void refresh();
    },
  };
}
