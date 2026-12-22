const maxTasks = 12;
const digits = '零〇一二两三四五六七八九十百';
const quantity = `(?:\\d+(?:\\.\\d+)?|[${digits}]+)`;
const durationPattern = `(?:${quantity}\\s*个?半小?时|半\\s*个?\\s*小?时|${quantity}\\s*个?\\s*小?时(?:\\s*(?:零)?${quantity}\\s*(?:分钟|分)|半)?|${quantity}\\s*(?:分钟|分))(?![钟贝数])`;
const duration = new RegExp(durationPattern);
const durationAtEnd = new RegExp(`(?:\\s*[（(]\\s*)?(?:约|大约|预计|估计|耗时|用时|需要|要|花)?\\s*(${durationPattern})\\s*(?:左右|上下)?\\s*[）)]?$`);
const durationAtStart = new RegExp(`^(?:用|花|预计|预留)\\s*(${durationPattern})\\s*(?:来|把|用于)?`);
const datePattern = /\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)|\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}[/-]\d{1,2}(?![\d题章页])|(?<![\d第])\d{1,2}\s*[日号](?![\d线楼室])|大后天|后天|明天|明日|明晚|明早|今天|今日|今晚|今早|当天|(?:下下|上上|本|这|下|上)?(?:周|星期|礼拜)[一二三四五六日天末1-7]?/g;
const clockHour = '(?:\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';
const dayPeriods = '凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里';
const clockPattern = new RegExp(`(?:${dayPeriods})?\\s*(?:\\d{1,2}[:：]\\d{2}(?!\\d)|${clockHour}\\s*(?:点钟?|时)(?:半|一刻|三刻|\\s*${clockHour}分)?(?![丁子间长]))`, 'g');
const dateLimit = /^(?:之前|以前|为止|前(?!往|置|端|半|台|期|后|边|面)|内(?!容)|截止|到期)/;
const dueAction = /^(?:要|得|需要)?(?:交(?!流|接|换|代|往|友|叉|易|通|响|界)|提交|上交|缴费)/;
const dueBefore = /(?:截\s*止(?:日期|时间)?|到期(?:日期|时间)?|最后期限|最迟(?:要|于)?|最晚(?:要|于)?|限期|[Dd][Dd][Ll]|[Dd]eadline)\s*[:：]?\s*(?:在|于|到|为)?\s*$/;
const planBefore = /(?:安排(?:在|到)?|计划(?:在|到)?|打算(?:在|于)?|准备(?:在|于)?|计划(?:日期|时间))\s*[:：]?\s*(?:在|于)?\s*$/;
const leadingFiller = /^(?:请(?:大家|各位(?:同学|成员|老师)?|同学们)?(?:务必)?(?:在|于)?|记得|务必|我(?:打算|计划|准备|得|要)|任务[:：]|待办[:：])\s*/;
const taskVerb = /^(?:(?:要|先|再)\s*)?(?:做|写|准备|完成|整理|复习|预习|学习|阅读|读|看|刷|听|提交|上交|交|参加|填|报名|缴费|付款|发送|发|回复|打印|下载|上传|核对|领取|检查|预约|联系|订|买|修改|改|打卡|跑步|练习|开会|背|打扫|去|取|拿|查|更换|补)/;
const metadataOnly = /^(?:请|交|提交|上交|完成|搞定|截止|截止日期|截止时间|截至|交付|交上去|发送|上传|提交截止|报名截止|作业截止|预计|约|大约|估计|耗时|用时|预计用时|预计时长|预计耗时|估时|时长|需要|要|花|内|左右|开始|前|之前|以前)$/;
const noticeOnly = /^(?:[【\[（(]?(?:群公告|通知|提醒|温馨提示)[】\]）)]?[：:]?$|同学们好|各位(?:同学|老师|成员)(?:好|请注意)?$|收到请回复|请相互转告|谢谢(?:大家|配合)?$|(?:地点|联系人|联系方式|附件|提交方式|提交入口|参考链接|注意事项|备注)[：:]|https?:\/\/)/;
const millisecondsPerDay = 86_400_000;

function dateObject(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function shiftDate(today, offset) {
  const value = new Date(today.valueOf() + offset * millisecondsPerDay).toISOString().split('T')[0];
  return dateObject(value) ? value : null;
}

function chineseNumber(value) {
  if (!/^[零〇一二两三四五六七八九十百]+$/.test(value)) return Number(value);
  const values = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0;
  let current;
  for (const char of value) {
    if (char === '十' || char === '百') {
      total += (current ?? 1) * (char === '十' ? 10 : 100);
      current = undefined;
    } else {
      current = (current ?? 0) * 10 + values[char];
    }
  }
  return total + (current ?? 0);
}

function durationMinutes(value) {
  const text = value.replace(/[\s个]/g, '').replace('小时', '时');
  const [hours, minutes] = text.split('时');
  if (minutes === undefined) return chineseNumber(hours.replace(/分钟?$/, ''));
  const hourCount = hours === '半' ? 0.5 : chineseNumber(hours.replace(/半$/, '')) + (hours.endsWith('半') ? 0.5 : 0);
  return Math.round(hourCount * 60 + (minutes === '半' ? 30 : chineseNumber(minutes.replace(/分钟?$/, ''))));
}

function validEstimate(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 720;
}

function validBudget(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 1440;
}

function availabilityIn(text) {
  if (/(?:明天|后天|昨[天日]|下[周星期]|周[一二三四五六日天])/.test(text)) return null;
  const prefix = /(?:可用(?:时间)?|空闲(?:时间)?|剩下|还剩|有空|能(?:腾出|拿出)|(?:只|仅)(?:剩|有)|最多(?:只?有)?|(?:今天|今日|今晚).{0,6}?(?:有|能用|腾出|还能用))\s*(?:只有|还有|是|约|大约|大概|为|不到|不足|超过)?\s*[:：]?\s*$/;
  const match = duration.exec(text);
  if (!match) return null;
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + match[0].length);
  const currentAvailability = prefix.test(before) || /^(?:的)?\s*(?:空闲时间|可用时间|空档)\s*$/.test(after);
  if (!currentAvailability) return null;
  if (!/^(?:左右|上下)?(?:\s*(?:能用|可用|可以用|可以安排|的时间|的空闲时间|空闲时间|可用时间|空档))?\s*$/.test(after)) return null;
  return { minutes: /不到|不足|超过/.test(before) ? null : durationMinutes(match[0]) };
}

function readDate(raw, today) {
  if (/^(?:今天|今日|今晚|今早)$/.test(raw)) return shiftDate(today, 0);
  if (/^明/.test(raw)) return shiftDate(today, 1);
  if (raw === '后天') return shiftDate(today, 2);
  if (raw === '大后天') return shiftDate(today, 3);

  const week = raw.match(/^(下下|上上|本|这|下|上)?(?:周|星期|礼拜)([一二三四五六日天1-7])?$/);
  if (week) {
    if (!week[2]) return null;
    const weekdays = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
    const target = weekdays[week[2]] ?? Number(week[2]);
    const weekday = today.getUTCDay() || 7;
    const weekOffsets = { 上上: -14, 上: -7, 本: 0, 这: 0, 下: 7, 下下: 14 };
    const offset = week[1] ? weekOffsets[week[1]] + target - weekday : (target - weekday + 7) % 7;
    return shiftDate(today, offset);
  }

  const parts = raw.match(/\d+/g)?.map(Number);
  if (!parts) return null;
  let year = today.getUTCFullYear();
  let month = today.getUTCMonth() + 1;
  let date = parts.at(-1);
  if (parts.length >= 2) month = parts.at(-2);
  if (parts.length === 3) year = parts[0];
  const value = [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(date).padStart(2, '0')].join('-');
  const resolved = dateObject(value);
  if (!resolved || parts.length === 2 && today.valueOf() - resolved.valueOf() > 183 * millisecondsPerDay) return null;
  return value;
}

function readClock(raw) {
  const text = raw.trim();
  const period = text.match(new RegExp(`^(?:${dayPeriods})`))?.[0] ?? '';
  const matched = text.slice(period.length).trim().match(new RegExp(`^(${clockHour})(?:[:：]|点钟?|时)\\s*(半|一刻|三刻|${clockHour})?`));
  if (!matched) return null;
  let hour = chineseNumber(matched[1]);
  const minutes = ({ 半: 30, 一刻: 15, 三刻: 45 })[matched[2]] ?? chineseNumber(matched[2] ?? '0');
  if (hour > 23 || minutes > 59) return null;
  if (period && hour > 12) return null;
  if (/^(?:下午|傍晚|晚上|夜里)$/.test(period)) {
    if (hour === 12 || hour === 0) return null;
    hour += 12;
  } else if (period === '中午') {
    if (hour > 2 && hour < 11 || hour === 0) return null;
    if (hour < 3) hour += 12;
  } else if (period === '凌晨' && hour === 12) {
    hour = 0;
  } else if (period && hour === 12) {
    return null;
  } else if (!period && hour > 0 && hour < 12 && !/^0\d[:：]/.test(text)) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function fragments(text) {
  const parts = [];
  const pattern = /[^\r\n，,。；;！？!?]+/g;
  const listSequence = /、\s*(?=(?:今天|明天|后天|(?:本|下)?周[一二三四五六日天])?\s*(?:复习|做|写|整理|完成|提交|报名|参加|预习|阅读|打印|填|背|练习))/g;
  for (const match of text.matchAll(pattern)) {
    let offset = 0;
    for (const divider of match[0].matchAll(listSequence)) {
      const raw = match[0].slice(offset, divider.index).trim();
      if (raw) parts.push({ raw, start: match.index + offset, end: match.index + divider.index });
      offset = divider.index + divider[0].length;
    }
    const raw = match[0].slice(offset).trim();
    if (raw) parts.push({ raw, start: match.index + offset, end: match.index + match[0].length });
  }
  return parts;
}

function stripLead(text) {
  return text
    .replace(/^(?:[-*•·]\s*|[（(]?[\d一二三四五六七八九十]+(?:[、）)]|\.(?!\d))\s*)/, '')
    .trim();
}

function parseClause(raw, today) {
  const content = stripLead(raw).normalize('NFKC');
  const dates = [...content.matchAll(datePattern)].filter((match) => !/^(?:周|星期|礼拜)$/.test(match[0]));
  const clockMatches = [...content.matchAll(clockPattern)].filter((clock) => {
    const before = content.slice(0, clock.index);
    const after = content.slice(clock.index + clock[0].length).trimStart();
    return dates.length || /[:：]/.test(clock[0]) || new RegExp(dayPeriods).test(clock[0]) ||
      dueBefore.test(before) || dueAction.test(after) || dateLimit.test(after);
  });
  const spans = [];
  const fields = { dueDate: [], dueTime: [], plannedDate: [], estimateMinutes: [] };
  const needsReview = [];
  for (const date of dates) {
    const dateEnd = date.index + date[0].length;
    const clockIndex = clockMatches.findIndex((clock) => clock.index >= dateEnd && /^[的\s]*$/.test(content.slice(dateEnd, clock.index)));
    const clock = clockIndex < 0 ? null : clockMatches.splice(clockIndex, 1)[0];
    const end = clock ? clock.index + clock[0].length : dateEnd;
    const before = content.slice(0, date.index);
    const after = content.slice(end).trimStart();
    const explicitDue = dueBefore.test(before) || dateLimit.test(after);
    const explicitPlan = planBefore.test(before) || /^(?:开始|再|先|安排|做|写|整理|复习|练习|预习|参加|打印|阅读|学习)/.test(after);
    const isDue = explicitDue || (!explicitPlan && dueAction.test(after));
    const isPlan = !isDue && (explicitPlan || !before.trim() || /^(?:请(?:于|在)?|预计|在|于|我|我想|请大家于)$/.test(before.trim()));
    const value = readDate(date[0], today);
    if (!value) {
      needsReview.push(`请确认「${date[0]}」对应的具体日期。`);
    } else if (isDue || isPlan) {
      fields[isDue ? 'dueDate' : 'plannedDate'].push(value);
    } else {
      needsReview.push(`请确认「${date[0]}」是截止日期还是计划日期。`);
    }
    if (clock) addClock(clock, isDue, fields, needsReview);
    spans.push([date.index, end]);
  }
  for (const clock of clockMatches) {
    const before = content.slice(0, clock.index);
    const after = content.slice(clock.index + clock[0].length).trimStart();
    addClock(clock, dueBefore.test(before) || dateLimit.test(after) || dueAction.test(after), fields, needsReview);
    spans.push([clock.index, clock.index + clock[0].length]);
  }

  let title = content;
  for (const [start, end] of spans.sort((a, b) => b[0] - a[0])) {
    title = `${title.slice(0, start)}${title.slice(end)}`;
  }
  const durationStart = durationAtStart.exec(title);
  const durationEnd = durationAtEnd.exec(title);
  if (durationStart || durationEnd) {
    const estimate = durationMinutes((durationStart || durationEnd)[1]);
    if (validEstimate(estimate)) fields.estimateMinutes.push(estimate);
    else needsReview.push('请确认任务所需时长。');
    const match = durationStart || durationEnd;
    title = `${title.slice(0, match.index)}${title.slice(match.index + match[0].length)}`;
  }
  title = title.trimStart()
    .replace(leadingFiller, '')
    .replace(/^(?:在\s*|于\s*)?(?:之前|以前|为止|前(?!往|置|端|半|台|期|后|边|面)|内(?!容))(?:\s*[:：])?/, '')
    .replace(/(?:提交截止|报名截止|截止日期|截止时间|最后期限|计划日期|计划时间|截止|到期|最迟|最晚|限期|[Dd][Dd][Ll]|[Dd]eadline)\s*[:：]?/g, '')
    .replace(/(?:计划|安排|打算)\s*(?:在|于|到)?\s*[:：]?$/g, '')
    .replace(/^(?:计划|安排|打算)\s*(?:在|于|到)?\s*[:：]?/, '')
    .replace(/(?:\s|[（(:：])+(?:在|于)?\s*$/, '')
    .replace(/^(?:在|于)\s+(?=\S)/, '')
    .replace(/^[\s、:：（(]+|[\s、:：）)]+$/g, '')
    .trim();
  const hasDetails = dates.length || spans.length || durationStart || durationEnd;
  const description = /^[【\[]?(?:通知|群公告|提醒|温馨提示)[】\]]?\s*[:：]\s*/;
  title = title.replace(description, '');
  if (noticeOnly.test(content) || /^(?:内容如下|安排如下|本次作业如下|如下)$/.test(title)) title = '';
  if (hasDetails && (!title || metadataOnly.test(title) || /^(?:请)?(?:交|提交|完成|上交)(?:即可|完毕)?$/.test(title))) title = '';
  return { title, fields, needsReview, hasDetails };
}

function addClock(clock, isDue, fields, needsReview) {
  const time = readClock(clock[0]);
  if (!time) needsReview.push(`请确认「${clock[0].trim()}」的具体时刻，建议填写 24 小时制时间。`);
  else if (isDue) fields.dueTime.push(time);
  else needsReview.push(`原文有计划时刻「${clock[0].trim()}」，请按需要保留在任务名中。`);
}

function finishDraft(group, source) {
  const needsReview = [...group.needsReview];
  const details = {};
  const labels = { dueDate: '截止日期', dueTime: '截止时刻', plannedDate: '计划日期', estimateMinutes: '预计时长' };
  for (const [key, values] of Object.entries(group.fields)) {
    const unique = [...new Set(values)];
    details[key] = unique.length === 1 ? unique[0] : null;
    if (unique.length > 1) needsReview.push(`原文包含多个${labels[key]}，请确认使用哪一个。`);
  }
  if (details.dueTime && !details.dueDate) {
    needsReview.push(`请确认截止日期，再填写原文的截止时刻（${details.dueTime}）。`);
    details.dueTime = null;
  }
  if (details.dueDate && details.plannedDate > details.dueDate) needsReview.push('计划日期晚于截止日期，请确认。');
  if (!taskVerb.test(group.title)) needsReview.push('请确认任务名称是否写清了要做的动作。');
  const title = group.title.slice(0, 240);
  if (title !== group.title) needsReview.push('任务名称较长，请核对截取后的内容。');
  const task = { title, ...details, source: source.slice(group.start, group.end).trim(), needsReview: [...new Set(needsReview)] };
  const nextStep = smallStep(title);
  return nextStep ? { ...task, nextStep } : task;
}

function addDetails(group, clause, fragment) {
  for (const [key, values] of Object.entries(clause.fields)) group.fields[key].push(...values);
  group.needsReview.push(...clause.needsReview);
  group.end = fragment.end;
}

function smallStep(title) {
  const label = title.length > 36 ? `${title.slice(0, 35)}…` : title;
  if (/^(?:提交|上交|交|上传|发送).*(?:报告|论文|方案|总结|简历|材料|作业)/.test(title)) {
    return { title: `核对「${label}」的提交要求，列出缺少的文件`, estimateMinutes: 15 };
  }
  if (/报告|论文|策划|方案|总结|简历|材料|[Pp][Pp][Tt]|演示稿|演讲稿/.test(title)) {
    return { title: `为「${label}」列出三个小标题和需要的材料`, estimateMinutes: 20 };
  }
  if (/复习|预习|学习|考试|测验|刷题|章节/.test(title)) {
    return { title: `为「${label}」列出三个重点，再完成一道练习`, estimateMinutes: 20 };
  }
  if (/^(?:做|写|完成).*(?:作业|习题|练习)/.test(title)) {
    return { title: `核对「${label}」的要求，完成第一小题`, estimateMinutes: 15 };
  }
  return null;
}

export function parsePlanningText(text, today) {
  const anchor = dateObject(today);
  const source = typeof text === 'string' ? text.slice(0, 20_000) : '';
  if (!anchor) return { availableMinutes: null, tasks: [] };
  const groups = [];
  const budgets = new Set();
  let current = null;
  let pending = [];
  for (const fragment of fragments(source)) {
    const availability = availabilityIn(stripLead(fragment.raw).normalize('NFKC'));
    if (availability) {
      if (validBudget(availability.minutes)) budgets.add(availability.minutes);
      current = null;
      continue;
    }
    const clause = parseClause(fragment.raw, anchor);
    if (!clause.title) {
      if (clause.hasDetails && current) addDetails(current, clause, fragment);
      else if (clause.hasDetails) pending.push({ clause, fragment });
      continue;
    }
    if (groups.length >= maxTasks) break;
    current = { ...clause, start: fragment.start, end: fragment.end };
    for (const preceding of pending) {
      current.start = Math.min(current.start, preceding.fragment.start);
      addDetails(current, preceding.clause, preceding.fragment);
    }
    current.end = fragment.end;
    pending = [];
    groups.push(current);
  }
  return {
    availableMinutes: budgets.size === 1 ? [...budgets][0] : null,
    tasks: groups.map((group) => finishDraft(group, source)),
  };
}

export function suggestToday(tasks, { today, budgetMinutes } = {}) {
  if (!dateObject(today) || !Array.isArray(tasks)) return { items: [], totalMinutes: 0 };
  let remaining = validBudget(budgetMinutes) ? budgetMinutes : 0;
  const active = tasks.filter((task) =>
    task && typeof task.title === 'string' && task.title.trim() && !task.completed && !task.completedAt &&
    !['done', 'completed', '已完成'].includes(task.status)
  );
  const deadline = (task) => dateObject(task.dueDate) ? `${task.dueDate}T${task.dueTime || '23:59'}` : '9999-12-31T23:59';
  const priority = (task) => ({ high: 0, medium: 1 })[task.priority] ?? 2;
  const ordered = active.sort((a, b) =>
    deadline(a).localeCompare(deadline(b)) ||
    priority(a) - priority(b) ||
    Number(b.plannedDate === today) - Number(a.plannedDate === today)
  );

  const items = ordered.map((task) => {
    if (dateObject(task.plannedDate) && task.plannedDate > today) {
      const reason = task.dueDate && task.plannedDate > task.dueDate
        ? '原计划晚于截止日期，请调整。'
        : '已有后续计划日期。';
      return { ...task, proposedDate: task.plannedDate, suggestedMinutes: 0, reason };
    }
    const hasEstimate = validEstimate(task.estimateMinutes);
    const required = hasEstimate ? task.estimateMinutes : 25;
    const dueToday = dateObject(task.dueDate) && task.dueDate <= today;
    if (required <= remaining) {
      remaining -= required;
      const priority = task.dueDate === today ? '今天截止，优先安排。' : '已过截止日期，优先补做。';
      const reason = `${dueToday ? priority : '今天有足够时间。'}${hasEstimate ? '' : '时长暂按 25 分钟，请确认。'}`;
      return { ...task, proposedDate: today, suggestedMinutes: required, reason };
    }
    const nextStep = task.nextStep?.title && validEstimate(task.nextStep.estimateMinutes) ? task.nextStep : smallStep(task.title);
    if (nextStep && nextStep.estimateMinutes <= remaining) {
      remaining -= nextStep.estimateMinutes;
      const reason = `${dueToday ? '截止日期已到。' : ''}今天只能安排一个起步动作，原任务等待安排。`;
      return { ...task, proposedDate: null, suggestedMinutes: nextStep.estimateMinutes, reason, nextStep };
    }
    const reason = `${dueToday ? '截止日期已到，请优先处理。' : ''}今天剩余时间不足，等待安排。`;
    return { ...task, proposedDate: null, suggestedMinutes: 0, reason };
  });
  return { items, totalMinutes: items.reduce((total, item) => total + item.suggestedMinutes, 0) };
}
