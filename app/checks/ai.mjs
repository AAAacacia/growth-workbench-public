import assert from 'node:assert/strict';
import { createTextInterpreter } from '../ai-assistant.mjs';

const options = {
  WORKBENCH_AI_URL: 'https://provider.example.test/v1/chat/completions',
  WORKBENCH_AI_MODEL: 'fixture-model',
  WORKBENCH_AI_KEY: 'fixture-only',
};
let requests = 0;
const text = '周五17点前交电路作业，今天只有45分钟。';
const disabled = createTextInterpreter({}, () => { throw new Error('Disabled interpretation made a request'); });
assert.equal(disabled.enabled, false);
await assert.rejects(disabled.interpret({ text, today: '2026-12-09' }, 1), { status: 503 });
assert.equal(createTextInterpreter({ ...options, WORKBENCH_AI_URL: 'http://provider.example.test' }).enabled, false);

const interpreter = createTextInterpreter(options, async (url, request) => {
  requests++;
  assert.equal(url.href, options.WORKBENCH_AI_URL);
  assert.equal(request.redirect, 'error');
  const body = JSON.parse(request.body);
  assert.deepEqual(JSON.parse(body.messages[1].content), { today: '2026-12-09', text });
  const draft = {
    availableMinutes: 45,
    tasks: [
      {
        title: '交电路作业',
        dueDate: '2026-12-11',
        dueTime: '17:00',
        source: '周五17点前交电路作业',
        nextStep: { title: '读题并标出要求', estimateMinutes: 15 },
      },
      { title: '凭空添加的事项', source: '这段话不在原文里' },
    ],
  };
  return Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] });
});
const draft = await interpreter.interpret({ text, today: '2026-12-09' }, 1);
assert.equal(draft.availableMinutes, 45);
assert.equal(draft.tasks.length, 1);
assert.equal(draft.tasks[0].dueTime, '17:00');
assert.deepEqual(draft.tasks[0].nextStep, { title: '读题并标出要求', estimateMinutes: 15 });
await assert.rejects(interpreter.interpret({ text, today: '2026-02-30' }, 1), { status: 400 });
await assert.rejects(interpreter.interpret({ text, today: '0000-01-01' }, 1), { status: 400 });
assert.equal(requests, 1);

const invalid = createTextInterpreter(options, async () => Response.json({
  choices: [{ message: { content: '{"tasks":[{"title":"打电话","source":"陌生来源"}]}' } }],
}));
await assert.rejects(invalid.interpret({ text, today: '2026-12-09' }, 1), { status: 502 });
console.log('模型接入验证通过：默认关闭、仅发送本次文字、原句核对和错误回退。');
