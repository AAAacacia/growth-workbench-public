import assert from 'node:assert/strict';
import { quickResults } from '../public/quick-finder.js';

const fixture = {
  tasks: [
    { id: '1', title: '实验报告', notes: '数据整理', list: '物理', checklist: [{ title: '绘制图表' }] },
    { id: '2', title: '实验报告', archived: true },
    { id: '3', title: '写总结', goalId: 'g1' },
    { id: '4', title: 'ABC 单词', completed: true },
  ],
  goals: [{ id: 'g1', title: '复习近代物理', targetDate: '2026-12-29' }],
  today: '2026-12-12',
  resources: [
    { id: 'r1', title: '物理讲义', tag: '电磁学', note: '例题看第五页', url: 'https://example.org/note' },
    { id: 'r2', title: '物理讲义', archived: true, note: '旧版' },
  ],
  study: [
    { id: 's1', title: '实验报告', cue: '如何计算误差', reference: '独立隐藏答案', nextDate: '2026-12-12' },
    { id: 's2', title: '波动', cue: '叠加条件', nextDate: '2026-12-13' },
    { id: 's3', title: '波动', archived: true, nextDate: '2026-12-01' },
  ],
};
const actions = [{ id: 'new', title: '新建任务', hint: '记下待办', keywords: '添加' }];
assert.equal(quickResults('', fixture, actions)[0].kind, 'action');
assert.deepEqual(quickResults('实验报告', fixture, actions).map(({ id }) => id), ['1', 's1', '2']);
assert.equal(quickResults('物理 绘制图表', fixture, actions)[0].id, '1');
assert.equal(quickResults('ＡＢＣ', fixture, actions)[0].id, '4');
assert.equal(quickResults('复习近代物理', fixture, actions)[0].id, 'g1');
assert.ok(quickResults('复习近代物理', fixture, actions).some(({ id }) => id === '3'));
assert.equal(quickResults('添加', fixture, actions)[0].kind, 'action');
assert.deepEqual(quickResults('不存在的关键词', fixture, actions), []);
assert.equal(quickResults('实验报告', fixture, actions, 1).length, 1);
assert.equal(quickResults('电磁学 第五页', fixture)[0].id, 'r1');
assert.equal(quickResults('EXAMPLE.ORG', fixture)[0].kind, 'resource');
assert.deepEqual(quickResults('物理讲义', fixture).map(({id}) => id), ['r1','r2']);
assert.ok(quickResults('实验报告 误差', fixture)[0].hint.includes('待复习'));
assert.deepEqual(quickResults('独立隐藏答案', fixture), []);
assert.ok(!JSON.stringify(quickResults('误差', fixture)).includes('独立隐藏答案'));
assert.ok(quickResults('波动', fixture)[0].hint.includes('下次复习'));
assert.ok(quickResults('波动', fixture)[1].hint.includes('已归档'));
assert.deepEqual(quickResults('', fixture, actions, 10, 'study').map(({id}) => id), ['s1','s2','s3']);
assert.deepEqual(quickResults('实验报告', fixture, actions, 1, 'study').map(({id}) => id), ['s1']);
assert.deepEqual(quickResults('实验报告', fixture, actions, 10, 'task').map(({id}) => id), ['1','2']);
assert.equal(quickResults('物理', fixture, actions, 10, 'action').length, 0);
const crowded = { ...fixture, tasks: Array.from({length: 18}, (_, id) => ({ id, title: '物理' })) };
assert.equal(quickResults('物理', crowded).length, 10);
assert.equal(quickResults('物理', crowded, [], 10, 'resource').length, 2);
assert.ok(quickResults('物理', crowded, [], Infinity).length > 18);
const similar = { ...fixture, tasks: Array.from({length: 18}, (_, id) => ({ id, title: '物理知识' })),
  study: [{ id: 's4', title: '物理实验', nextDate: '2026-12-13' }] };
assert.deepEqual(quickResults('物理', similar, [], 3).map(({kind}) => kind), ['task', 'resource', 'study']);
assert.equal(quickResults('物理', crowded)[0].title, '物理');
console.log('快速查找验证通过：跨分类、多关键词、归档、提示与答案隔离、筛选和分页。');
