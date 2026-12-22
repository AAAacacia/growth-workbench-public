import { reviewWorkbook } from './review-workbook.mjs';

const priorities = { high: '高', medium: '中', normal: '普通' };
const repeats = { none: '', daily: '每天', weekdays: '工作日', weekly: '每周', monthly: '每月' };

function csvCell(value) {
  let text = String(value ?? '');
  // Spreadsheet programs can treat quotes alone as CSV syntax and still run a formula.
  if (/^[\t\r\n]|^[\s\u0000-\u0020]*[=+\-@＝＋－＠]/u.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

function tasksCsv(tasks, goals) {
  const labels = new Map(goals.map(({ id, title }) => [id, title]));
  const columns = [
    '任务', '清单', '目标', '优先级', '计划日期', '截止日期', '截止时间', '预估分钟', '实际分钟',
    '完成时间', '是否归档', '重复', '备注', '子任务',
  ];
  const rows = tasks.map((task) => [
    task.title, task.list, labels.get(task.goalId), priorities[task.priority], task.plannedDate, task.dueDate, task.dueTime,
    task.estimateMinutes, task.actualMinutes, task.completedAt, task.archived ? '是' : '否', repeats[task.repeat], task.notes,
    task.checklist.map(({ title, completed }) => `[${completed ? '✓' : ' '}] ${title}`).join('\n'),
  ]);
  return '\uFEFF' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function records(database, userId) {
  const select = (sql) => database.prepare(sql).all(userId);
  return {
    lists: select('SELECT name FROM task_lists WHERE user_id = ? AND removed = 0 ORDER BY name').map(({ name }) => name),
    habits: select('SELECT id, title, days, archived, created_at AS createdAt FROM habits WHERE user_id = ? ORDER BY created_at, id')
      .map((habit) => ({ ...habit, days: JSON.parse(habit.days), archived: Boolean(habit.archived) })),
    habitMarks: select(`SELECT habit_id AS habitId, date FROM habit_checkins
      WHERE user_id = ? AND checked = 1 ORDER BY date, habit_id`),
    journal: select(`SELECT date, text, next_step AS nextStep, next_step_task_id AS nextStepTaskId,
      updated_at AS updatedAt FROM daily_journal WHERE user_id = ? ORDER BY date`),
    focusRecords: select('SELECT id, task_id AS taskId, minutes, date FROM focus_records WHERE user_id = ? ORDER BY task_id, id'),
    freeFocusRecords: select('SELECT id, title, date, minutes, created_at AS createdAt FROM free_focus_records WHERE user_id = ? ORDER BY date, created_at, id'),
    dailyBudgets: select('SELECT date, minutes, updated_at AS updatedAt FROM daily_budgets WHERE user_id = ? ORDER BY date'),
    templates: select('SELECT id, name, task_json AS task, archived, updated_at AS updatedAt FROM task_templates WHERE user_id = ? ORDER BY id')
      .map((template) => ({ ...template, task: JSON.parse(template.task), archived: Boolean(template.archived) })),
    studyItems: select(`SELECT id, title, cue, reference, next_date AS nextDate, step, archived, updated_at AS updatedAt
      FROM study_items WHERE user_id = ? ORDER BY next_date, id`)
      .map((item) => ({ ...item, archived: Boolean(item.archived) })),
    studyEvents: select(`SELECT id, item_id AS itemId, date, result, expected_updated_at AS expectedUpdatedAt,
      next_date AS nextDate, step, updated_at AS updatedAt FROM study_events WHERE user_id = ? ORDER BY date, updated_at, id`),
    timeBlocks: select(`SELECT id, task_id AS taskId, date, start_time AS startTime, end_time AS endTime, title, archived, updated_at AS updatedAt
      FROM time_blocks WHERE user_id = ? ORDER BY date, start_time, end_time, id`)
      .map(({ taskId, ...block }) => ({ ...block, ...(taskId && { taskId }), archived: Boolean(block.archived) })),
    resources: select('SELECT id, title, url, note, tag, archived, updated_at AS updatedAt FROM resources WHERE user_id = ? ORDER BY id')
      .map((resource) => ({ ...resource, archived: Boolean(resource.archived) })),
  };
}

export function sendWorkspaceExport({ response, database, transaction, userId, format, week, zone, listTasks, listGoals, RequestError }) {
  if (!['json','csv','xlsx'].includes(format)) throw new RequestError(400, '请选择 Excel、JSON 或 CSV 导出格式。');
  const exportedAt = new Date().toISOString();
  const excel = format === 'xlsx';
  const query = sql => database.prepare(sql).all(userId);
  const snapshot = transaction(() => ({
    tasks: listTasks(), goals: listGoals(), ...(format === 'json' && records(database, userId)),
    ...(excel && {
      focusRecords: query('SELECT date, minutes FROM focus_records WHERE user_id = ? AND date IS NOT NULL'),
      freeFocusRecords: query('SELECT date, minutes FROM free_focus_records WHERE user_id = ?'),
      habitMarks: query('SELECT date FROM habit_checkins WHERE user_id = ? AND checked = 1'),
    }),
  }), { readOnly: true });
  const book = excel && reviewWorkbook(snapshot,{exportedAt,week,zone,RequestError});
  const date = excel ? book.start : exportedAt.slice(0, 10);
  const asciiName = `workbench-records-${date}.${format}`;
  const filename = `成长工作台-${excel ? '周复盘' : format === 'csv' ? '任务' : '个人记录'}-${date}.${format}`;
  const data = excel ? book.data : format === 'csv' ? tasksCsv(snapshot.tasks, snapshot.goals)
    : JSON.stringify({ format: 'growth-workbench-records', version: 1, exportedAt, ...snapshot }, null, 2) + '\n';
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Content-Type', excel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : `${format === 'csv' ? 'text/csv' : 'application/json'}; charset=utf-8`);
  response.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  response.setHeader('Content-Length', Buffer.byteLength(data));
  response.writeHead(200).end(data);
}
