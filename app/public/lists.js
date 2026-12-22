export function installLists({ getLists, getTasks, save, viewList }) {
  const byId = (id) => document.getElementById(id);
  const dialog = byId("list-dialog");
  const createForm = byId("list-create-form");
  const createName = byId("list-name");
  const rows = byId("list-manager");
  const close = byId("list-close");
  const notice = byId("list-message");
  let selection = null;
  let busy = false;
  let generation = 0;

  function feedback(text, kind = "success") {
    notice.hidden = !text;
    notice.textContent = text;
    notice.dataset.state = kind;
  }

  function action(text, className, run, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    if (label) button.setAttribute("aria-label", label);
    button.addEventListener("click", run);
    return button;
  }

  function setBusy(value) {
    busy = value;
    for (const element of dialog.querySelectorAll("input, button")) element.disabled = value;
  }

  async function commit(method, data, confirmation) {
    if (busy) return false;
    const version = generation;
    setBusy(true);
    feedback("");
    try {
      await save(method, data);
      if (version !== generation) return false;
      selection = null;
      feedback(confirmation);
      return true;
    } catch (error) {
      if (version === generation) feedback(error.message, "error");
      return false;
    } finally {
      if (version === generation) {
        setBusy(false);
        refresh();
      }
    }
  }

  function editor(type, name, count) {
    const panel = document.createElement(type === "rename" ? "form" : "div");
    panel.className = "list-row-edit";
    const cancel = action("取消", "text-button list-edit-cancel", () => { selection = null; refresh(); createName.focus(); });
    if (type === "remove") {
      const description = document.createElement("p");
      description.textContent = count ? `${count} 项任务会保留，并移到「未分类」。` : "此清单中没有任务。";
      panel.append(description, cancel, action("确认移除", "secondary-button list-remove-confirm", () => {
        void commit("DELETE", { name }, `已移除「${name}」。`);
      }, `确认移除「${name}」`));
    } else {
      const field = document.createElement("div");
      field.className = "field";
      const input = document.createElement("input");
      input.id = "list-rename-name";
      input.value = name;
      input.maxLength = 80;
      input.required = true;
      input.autocomplete = "off";
      input.addEventListener("input", () => input.setCustomValidity(""));
      const label = document.createElement("label");
      label.textContent = "新名称";
      label.htmlFor = input.id;
      field.append(label, input);
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.className = "primary-button";
      submit.textContent = "保存名称";
      panel.append(field, cancel, submit);
      panel.addEventListener("submit", (event) => {
        event.preventDefault();
        const newName = input.value.trim();
        if (!newName) {
          input.setCustomValidity("请输入新名称。");
          input.reportValidity();
          return;
        }
        if (newName === name) { selection = null; refresh(); return; }
        void commit("PATCH", { name, newName }, `已更名为「${newName}」。`);
      });
    }
    return panel;
  }

  function refresh(force = false) {
    if (!dialog.open || busy) return;
    const names = getLists();
    if (selection && !names.includes(selection.name)) {
      selection = null;
      feedback("清单已在其他设备更改。", "error");
    }
    if (selection && !force) return;
    const counts = new Map();
    for (const { list, completed, archived } of getTasks()) {
      if (!list) continue;
      const count = counts.get(list) ?? { all: 0, active: 0 };
      count.all++;
      if (!completed && !archived) count.active++;
      counts.set(list, count);
    }
    rows.replaceChildren(...names.map((name) => {
      const row = document.createElement("li");
      row.className = "list-manage-row";
      const head = document.createElement("div");
      head.className = "list-manage-head";
      const count = counts.get(name) ?? { all: 0, active: 0 };
      const open = action(name, "list-name-button", () => { dialog.close(); viewList(name); }, `查看「${name}」清单`);
      const summary = document.createElement("span");
      summary.className = "list-count";
      summary.textContent = `${count.active} 项待做`;
      function select(type) {
        selection = { type, name };
        feedback("");
        refresh(true);
        (type === "rename" ? byId("list-rename-name") : rows.querySelector(".list-edit-cancel"))?.focus();
      }
      head.append(open, summary,
        action("重命名", "text-button", () => select("rename"), `重命名「${name}」`),
        action("移除", "text-button", () => select("remove"), `移除「${name}」`));
      row.append(head);
      if (selection?.name === name) row.append(editor(selection.type, name, count.all));
      return row;
    }));
    if (!names.length) {
      const empty = document.createElement("li");
      empty.className = "empty-state";
      empty.textContent = "还没有清单。创建后可以在编辑任务时选用。";
      rows.append(empty);
    }
  }

  function reset() {
    generation++;
    setBusy(false);
    selection = null;
    createForm.reset();
    createName.setCustomValidity("");
    rows.replaceChildren();
    feedback("");
    if (dialog.open) dialog.close();
  }

  function open() {
    if (dialog.open) return;
    selection = null;
    feedback("");
    createName.value = "";
    createName.setCustomValidity("");
    dialog.showModal();
    refresh();
    createName.focus();
  }

  createForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = createName.value.trim();
    if (!name) {
      createName.setCustomValidity("请输入清单名称。");
      createName.reportValidity();
      return;
    }
    if (await commit("POST", { name }, `已创建「${name}」。点击名称可查看清单。`)) {
      createName.value = "";
      createName.focus();
    }
  });
  createName.addEventListener("input", () => createName.setCustomValidity(""));
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  byId("list-manager-open").addEventListener("click", open);
  byId("catalog-list-create").addEventListener("click", open);
  return { reset, refresh };
}
