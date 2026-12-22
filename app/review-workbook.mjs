// Read-only Excel snapshot. Standard OOXML and Node's ZIP primitives keep the app offline.
import { deflateRawSync, crc32 } from 'node:zlib';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = s => String(s).replace(/_x[\da-f]{4}_/gi, m => '_x005F_' + m.slice(1))
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// All filenames in this single-volume archive are ASCII constants.
function zip(files) {
  const parts = [], directory = [];
  let offset = 0, size = 0;
  for (const [name, xml] of Object.entries(files)) {
    const raw = Buffer.from(head + xml), data = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);
    local.writeUInt16LE(33,12);
    local.writeUInt32LE(crc32(raw),14);
    local.writeUInt32LE(data.length,18);
    local.writeUInt32LE(raw.length,22);
    local.writeUInt16LE(name.length,26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20,4);
    local.copy(entry,6,4);
    entry.writeUInt32LE(offset,42);
    parts.push(local, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
    size += 46 + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2,8);
  end.writeUInt16LE(directory.length / 2,10);
  end.writeUInt32LE(size,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,...directory,end]);
}

const dayMs = 86400000;
const stamp = day => Date.parse(day + 'T00:00:00Z');
const dateAt = n => new Date(n).toISOString().slice(0,10);
const serial = day => !day ? null : day < '1900-03-01' ? day : stamp(day)/dayMs + 25569;
const mins = t => (+t.slice(0,2)*60 + +t.slice(3,5));
const col = n => String.fromCharCode(65 + n);
const rgb = hex => 'FF' + hex;

function styles() {
  const fonts = [['302E48',10],['FFFFFF',17,true],['D9D5FA',10],['5F5B76',10],
    ['514098',10,true],['332668',18,true],['FFFFFF',10,true],['186658',10,true],
    ['9D4137',10,true],['342C61',11,true],['875319',10,true]];
  const fills = ['FFFFFF','292744','F8F8FC','EBE8FD','F1EEFF','E3F5F0','FDEDE9','FDF2DE','6253AD','EFF0F6'];
  const formats = ['yyyy-mm-dd','hh:mm','yyyy-mm-dd hh:mm','0%','mm-dd'];
  const variants = [], ids = new Map();
  function id(font, fill, align, format) {
    const k = [font,fill,align,format].join('/');
    if (!ids.has(k)) {
      ids.set(k,variants.length);
      variants.push(`<xf numFmtId="${format ? 163+format : 0}" fontId="${font}" fillId="${fill+2}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center" wrapText="1" indent="${align==='left'?1:0}"/></xf>`);
    }
    return ids.get(k);
  }
  id(0,0,'left',0);
  function xml() {
    return `<styleSheet xmlns="${main}"><numFmts count="${formats.length}">${formats.map((f,i)=>`<numFmt numFmtId="${164+i}" formatCode="${f}"/>`).join('')}</numFmts>
      <fonts count="${fonts.length}">${fonts.map(([c,s,b])=>`<font>${b?'<b/>':''}<sz val="${s}"/><color rgb="${rgb(c)}"/><name val="Microsoft YaHei"/></font>`).join('')}</fonts>
      <fills count="${fills.length+2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="${rgb(c)}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${variants.length}">${variants.join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
  return {id,xml};
}

function sheet(style, widths) {
  const rows = [], merges = [];
  function row(height, cells) {
    const r = rows.length+1;
    let x = 0;
    const content = cells.map(([value,font=0,fill=0,align='center',format=0,span=1,formula])=>{
      const ref = col(x)+r;
      x += span;
      if (span>1) merges.push(`<mergeCell ref="${ref}:${col(x-1)}${r}"/>`);
      const open = `<c r="${ref}" s="${style.id(font,fill,align,format)}"`;
      if (value == null || value === '') return open + '/>';
      // User content is always literal, never an Excel expression.
      if (typeof value !== 'number') return open + ' t="inlineStr"><is><t xml:space="preserve">' + esc(value) + '</t></is></c>';
      return open + '>' + (formula ? '<f>'+esc(formula)+'</f>' : '') + '<v>'+value+'</v></c>';
    }).join('');
    rows.push(`<row r="${r}" ht="${height}" customHeight="1">${content}</row>`);
  }
  function title(name, hint) {
    row(38,[[name,1,1,'left',0,widths.length]]);
    row(25,[[hint,2,1,'left',0,widths.length]]);
  }
  function headers(values) { row(29,values.map(v=>[v,6,8])); }
  function xml(detail=false) {
    const pane = detail ? '<pane xSplit="2" ySplit="3" topLeftCell="C4" activePane="bottomRight" state="frozen"/>' : '';
    const filter = detail && rows.length>3 ? `<autoFilter ref="A3:O${rows.length}"/>` : '';
    const bars = detail ? '' : '<conditionalFormatting sqref="H8:H14"><cfRule type="dataBar" priority="1"><dataBar minLength="0" maxLength="100" showValue="0"><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF8875D1"/></dataBar></cfRule></conditionalFormatting>';
    return `<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
      <sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="${detail?85:95}">${pane}</sheetView></sheetViews>
      <cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>
      <sheetData>${rows.join('')}</sheetData>${filter}<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>${bars}
      <pageMargins left="0.28" right="0.28" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
      <pageSetup orientation="${detail?'landscape':'portrait'}" paperSize="9" fitToWidth="1" fitToHeight="${detail?0:1}"/></worksheet>`;
  }
  return {row,title,headers,xml};
}

function packageBook(styles,summary,details) {
  const links = entries => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    entries.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')+'</Relationships>';
  const types = [['workbook.xml','sheet.main'],['styles.xml','styles'],['worksheets/sheet1.xml','worksheet'],['worksheets/sheet2.xml','worksheet']];
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      types.map(([name,type])=>`<Override PartName="/xl/${name}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')+'</Types>',
    '_rels/.rels': links([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets><sheet name="每周复盘" sheetId="1" r:id="rId1"/><sheet name="任务明细" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': links([['worksheet','worksheets/sheet1.xml'],['worksheet','worksheets/sheet2.xml'],['styles','styles.xml']]),
    'xl/styles.xml':styles.xml(), 'xl/worksheets/sheet1.xml':summary.xml(), 'xl/worksheets/sheet2.xml':details.xml(true)
  });
}

function lines(text, width) {
  return String(text ?? '').split(/\r?\n/).reduce((sum,line)=>{
    const size = [...line].reduce((n,c)=>n+(c.charCodeAt(0)>127?2:1),0);
    return sum + Math.max(1,Math.ceil(size/(width-4)));
  },0);
}

export function reviewWorkbook({tasks, goals, focusRecords, freeFocusRecords, habitMarks}, {exportedAt, week, zone, RequestError}) {
  let clock;
  try {
    clock = new Intl.DateTimeFormat('sv-SE',{timeZone:zone || 'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  } catch { throw new RequestError(400,'时区无效。'); }
  const local = iso => clock.format(new Date(iso));
  const today = local(exportedAt).slice(0,10);
  const start = week || dateAt(stamp(today) - (new Date(stamp(today)).getUTCDay()+6)%7*dayMs);
  if (!/^\d{4}-\d\d-\d\d$/.test(start) || start < '1900-01-01' || start > today ||
      new Date(stamp(start)).getUTCDay() !== 1 || dateAt(stamp(start)) !== start) {
    throw new RequestError(400,'请选择有效的复盘周。');
  }
  const days = Array.from({length:7},(_,i)=>({date:dateAt(stamp(start)+i*dayMs),planned:0,met:0,done:0,focus:0,marks:0}));
  const byDay = new Map(days.map(d=>[d.date,d]));
  const end = days[6].date;
  const cutoff = end < today ? end : today;
  const tasksByDate = tasks.map(t=>({...t,completedLocal:t.completedAt ? local(t.completedAt):''}));
  const pending = [];
  for (const t of tasksByDate) {
    if (t.archived && !t.completed) continue;
    const completedOn = t.completedLocal.slice(0,10);
    const actual = byDay.get(completedOn);
    if (actual && completedOn<=cutoff) actual.done++;
    const plan = byDay.get(t.plannedDate);
    if (!plan) continue;
    plan.planned++;
    if (plan.date<=cutoff) {
      if (completedOn && completedOn<=cutoff) plan.met++;
      else pending.push(t);
    }
  }
  for (const entries of [focusRecords,freeFocusRecords]) for (const f of entries) {
    const day = byDay.get(f.date);
    if (day && day.date<=cutoff) day.focus += f.minutes;
  }
  for (const h of habitMarks) {
    const day=byDay.get(h.date);
    if (day && day.date<=cutoff) day.marks++;
  }
  const sum = key => days.reduce((a,d)=>a+d[key],0);
  const elapsed = days.filter(d=>d.date<=cutoff).reduce((a,d)=>a+d.planned,0);
  const style = styles();
  const s = sheet(style,[14,10,12,15,14,12,14,21]);
  s.title('每周复盘    /    '+start+'  —  '+end,
    '成长工作台     ·     统计至 '+cutoff+'     ·     '+clock.resolvedOptions().timeZone+'     ·     在「任务明细」查看全部记录');
  s.row(8,[]);
  s.row(24,['实际完成 · 项','计划兑现率','专注 · 分钟','习惯打卡 · 次'].map((v,i)=>[v,4,i%2?4:3,'center',0,2]));
  const metric = (n,fill,formula,fmt=0)=>[n,5,fill,'center',fmt,2,formula];
  s.row(37,[metric(sum('done'),3,'E15'),metric(elapsed?sum('met')/elapsed:'—',4,
    'SUM(D8:D14)/SUM(C8:C'+(7+days.filter(d=>d.date<=cutoff).length)+')',4),metric(sum('focus'),3,'G15'),metric(sum('marks'),4,'F15')]);
  s.row(10,[]);
  s.headers(['日期','星期','计划数','计划已完成','实际完成','打卡次数','专注分钟','专注时长对比']);
  days.forEach((d,i)=>{
    const future = d.date>cutoff, fill = i%2?2:0;
    const actual = (n,font=0)=>[future?null:n,font,fill];
    s.row(26,[[serial(d.date),3,fill,'center',5],['周'+'一二三四五六日'[i],4,fill],[d.planned,0,fill],
      actual(d.met),actual(d.done,7),actual(d.marks),actual(d.focus,4),[future?null:d.focus,4,fill,'center',0,1,'G'+(8+i)]]);
  });
  s.row(28,[['本周合计',9,3,'center',0,2],...['planned','met','done','marks','focus'].map((k,i)=>{
    const c=col(i+2);
    return [sum(k),9,3,'center',0,1,'SUM('+c+'8:'+c+'14)'];
  }),['',0,3]]);
  s.row(27,[[`截至 ${cutoff}，已到计划日 ${elapsed} 项，完成 ${sum('met')} 项。实际完成按勾选日统计，含其他日期的计划。`,3,2,'left',0,8]]);
  s.row(10,[]);
  s.row(29,[[`待收尾    /    ${pending.length} 项${pending.length>5?'    ·    先列截止最早的 5 项':''}`,6,1,'left',0,8]]);
  pending.sort((a,b)=>(a.dueDate||'z').localeCompare(b.dueDate||'z') || (a.dueTime||'z').localeCompare(b.dueTime||'z') || a.plannedDate.localeCompare(b.plannedDate));
  if (!pending.length) s.row(32,[[elapsed?'已到计划日的任务全部完成。':'截至统计日，本周暂无到期计划。',7,5,'left',0,8]]);
  for (const [i,t] of pending.slice(0,5).entries()) {
    const bg = i%2?2:0;
    const title = [...t.title];
    s.row(34,[[title.length>42?title.slice(0,41).join('')+'…':t.title,0,bg,'left',0,4],
      ['计划 '+t.plannedDate.slice(5),3,bg,'center',0,2],
      [t.dueDate?'截止 '+t.dueDate+' '+(t.dueTime||''):'未设截止',t.dueDate && t.dueDate<=cutoff?8:3,bg,'center',0,2]]);
  }
  s.row(30,[['专注只计有日期的任务专注和自由专注，按开始日归属。空白代表尚未到达的日期，破折号代表没有可计算的计划。',3,2,'left',0,8]]);

  const widths = [38,14,20,13,17,17,15,16,16,24,24,13,12,44,39];
  const t = sheet(style,widths);
  t.title('任务明细    /    '+tasks.length+' 项','全部日期    ·    导出于 '+local(exportedAt)+'    ·    可按状态、清单或日期筛选    ·    空白表示未填写');
  t.headers(['任务名称','状态','清单','优先级','计划日期','截止日期','截止时间','预估分钟','实际分钟','完成时间','关联目标','重复','已归档','备注','子任务']);
  const goalNames = new Map(goals.map(g=>[g.id,g.title]));
  const priorities = {high:'高',medium:'中',normal:'普通'};
  const repeats = {daily:'每天',weekly:'每周',weekdays:'工作日',monthly:'每月'};
  tasksByDate.sort((a,b)=>Number(a.archived)-Number(b.archived) || Number(a.completed)-Number(b.completed) ||
    (a.completed ? b.completedAt.localeCompare(a.completedAt) : (a.dueDate||'z').localeCompare(b.dueDate||'z')));
  tasksByDate.forEach((item,i)=>{
    const bg = i%2?2:0;
    const late = item.dueDate && (item.dueDate+' '+(item.dueTime||'23:59'))<local(exportedAt);
    const status = item.archived?['已归档',3,9]:item.completed?['已完成',7,5]:late?['已逾期',8,6]:['待完成',4,4];
    const completed = item.completedLocal;
    const cells = [[item.title,9,bg,'left'],status,[item.list,0,bg,'left'],
      [priorities[item.priority],item.priority==='high'?10:3,item.priority==='high'?7:bg],
      [serial(item.plannedDate),0,bg,'center',1],[serial(item.dueDate),0,bg,'center',1],
      [item.dueTime?mins(item.dueTime)/1440:null,0,bg,'center',2],[item.estimateMinutes,3,bg],[item.actualMinutes,4,bg],
      [completed?serial(completed.slice(0,10))+mins(completed.slice(-5))/1440:null,0,bg,'center',3],
      [goalNames.get(item.goalId),0,bg,'left'],[repeats[item.repeat],3,bg],[item.archived?'是':'否',3,bg],
      [item.notes,0,bg,'left'],[item.checklist.map(c=>(c.completed?'✓ ':'□ ')+c.title).join('\n'),0,bg,'left']];
    const height = Math.max(...[0,2,10,13,14].map(n=>lines(cells[n][0],widths[n])));
    t.row(Math.min(400,Math.max(30,height*17+9)),cells);
  });
  return {data:packageBook(style,s,t),start};
}
