const checklistLimit = 30;

export function installTaskDetails({ newId, onArchive }) {
  const form = document.getElementById("task-edit-form");
  const detailDisclosure = document.getElementById("edit-task-details");
  const checklistDisclosure = document.getElementById("edit-checklist-details");
  const planningDisclosure = document.getElementById("edit-planning-details");
  const notes = document.getElementById("edit-notes");
  const list = document.getElementById("edit-list");
  const listOptions = document.getElementById("edit-list-options");
  const priority = document.getElementById("edit-priority");
  const actual = document.getElementById("edit-actual");
  const repeat = document.getElementById("edit-repeat");
  const checklist = document.getElementById("edit-checklist-items");
  const checklistTemplate = document.getElementById("edit-checklist-template");
  const checklistCount = document.getElementById("edit-checklist-count");
  const checklistAdd = document.getElementById("edit-checklist-add");
  const checklistLimitHint = document.getElementById("edit-checklist-limit");
  const archive = document.getElementById("edit-archive");
  let openedTask = null;

  function updateChecklist() {
    let completedCount = 0;
    for (const [index, row] of Array.from(checklist.children).entries()) {
      const completed = row.querySelector(".edit-checklist-completed");
      const itemNumber = index + 1;
      completed.setAttribute("aria-label", `完成子任务 ${itemNumber}`);
      row.querySelector(".edit-checklist-title").setAttribute("aria-label", `子任务 ${itemNumber}`);
      row.querySelector(".edit-checklist-remove").setAttribute("aria-label", `移除子任务 ${itemNumber}`);
      if (completed.checked) completedCount += 1;
    }
    const size = checklist.childElementCount;
    checklistCount.textContent = size ? `${completedCount}/${size} 已完成` : "";
    checklistAdd.disabled = size >= checklistLimit;
    checklistLimitHint.hidden = size < checklistLimit;
  }

  function checklistRow(item) {
    const row = checklistTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.id = item.id;
    row.querySelector(".edit-checklist-title").value = item.title;
    const completed = row.querySelector(".edit-checklist-completed");
    completed.checked = item.completed;
    completed.addEventListener("change", updateChecklist);
    row.querySelector(".edit-checklist-remove").addEventListener("click", () => {
      const adjacent = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      updateChecklist();
      (adjacent?.querySelector(".edit-checklist-title") ?? checklistAdd).focus();
    });
    return row;
  }

  checklistAdd.addEventListener("click", () => {
    if (checklist.childElementCount >= checklistLimit) return;
    const row = checklistRow({ id: newId(), title: "", completed: false });
    checklist.append(row);
    updateChecklist();
    row.querySelector(".edit-checklist-title").focus();
  });

  form.addEventListener("invalid", (event) => {
    const disclosure = event.target.closest("details");
    if (disclosure) disclosure.open = true;
  }, true);

  archive.addEventListener("click", async () => {
    const task = openedTask;
    if (!task || task.draft || archive.disabled) return;
    archive.disabled = true;
    try {
      await onArchive(!task.archived);
    } finally {
      if (openedTask === task) archive.disabled = false;
    }
  });

  function open(task, lists = []) {
    openedTask = task;
    notes.value = task.notes ?? "";
    list.value = task.list ?? "";
    listOptions.replaceChildren(...Array.from(new Set(lists), (name) => new Option(name, name)));
    priority.value = task.priority ?? "normal";
    actual.value = task.actualMinutes ?? "";
    repeat.value = task.repeat ?? "none";
    const items = task.checklist ?? [];
    checklist.replaceChildren(...items.map(checklistRow));
    updateChecklist();
    detailDisclosure.open = Boolean(notes.value || list.value || priority.value !== "normal");
    checklistDisclosure.open = items.length > 0;
    if (actual.value || repeat.value !== "none") planningDisclosure.open = true;
    archive.hidden = Boolean(task.draft);
    archive.disabled = false;
    archive.textContent = task.archived ? "恢复任务" : "归档任务";
  }

  function changes(task) {
    const fields = {};
    const actualMinutes = actual.value === "" ? null : actual.valueAsNumber;
    if (!actual.validity.valid || (actualMinutes !== null && !Number.isInteger(actualMinutes))) {
      planningDisclosure.open = true;
      actual.focus();
      throw new Error("实际耗时请输入 1 至 1440 的整数分钟。");
    }
    const values = [
      ["notes", notes.value, (task.notes ?? "").replace(/\r\n?/g, "\n")],
      ["list", list.value.trim(), task.list ?? ""],
      ["priority", priority.value, task.priority ?? "normal"],
      ["actualMinutes", actualMinutes, task.actualMinutes ?? null],
      ["repeat", repeat.value, task.repeat ?? "none"]
    ];
    for (const [name, value, previous] of values) {
      if (value !== previous) fields[name] = value;
    }
    if ("actualMinutes" in fields && !task.draft) fields.expectedActualMinutes = task.actualMinutes ?? null;
    if ("list" in fields && !task.draft) fields.expectedList = task.list ?? "";

    const items = Array.from(checklist.children, (row) => {
      const titleInput = row.querySelector(".edit-checklist-title");
      const title = titleInput.value.trim();
      if (!title) {
        checklistDisclosure.open = true;
        titleInput.focus();
        throw new Error("请输入子任务名称，或移除空白子任务。");
      }
      return { id: row.dataset.id, title, completed: row.querySelector(".edit-checklist-completed").checked };
    });
    const previousItems = task.checklist ?? [];
    const checklistChanged = items.length !== previousItems.length || items.some((item, index) => {
      const previous = previousItems[index];
      return item.id !== previous.id || item.title !== previous.title || item.completed !== previous.completed;
    });
    if (checklistChanged) {
      fields.checklist = items;
      if (!task.draft) fields.expectedChecklist = previousItems;
    }
    return fields;
  }

  return { open, changes };
}
