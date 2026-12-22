// Desktop launcher. Never bind to the LAN or start a second server on a busy port.
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const home = 'http://127.0.0.1:4321';
async function ready() {
  let response;
  try {
    response = await fetch(home, {redirect:'error', signal:AbortSignal.timeout(2000)});
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false;
    throw new Error('无法连接本机 4321，请检查原工作台服务。');
  }
  const html = await response.text();
  if (!response.ok || !['today','tasks','week','review'].every(v=>html.includes('id="'+v+'-view"'))) {
    throw new Error('4321 已被其他页面占用，请先核对。');
  }
  return true;
}

async function launch() {
  if (await ready()) return;
  const env = {...process.env, PORT:'4321'};
  if (env.WORKBENCH_HTTP_TRIAL_ORIGIN || env.WORKBENCH_PUBLIC_ORIGIN || env.RAILWAY_PUBLIC_DOMAIN || env.RAILWAY_ENVIRONMENT_ID || env.WORKBENCH_DATA_DIR)
    throw new Error('检测到自定义服务配置，请核对后使用原启动方式。');
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd:fileURLToPath(new URL('.',import.meta.url)), env, windowsHide:true, detached:true, stdio:'ignore'
  });
  child.unref();
  for (let i=0;i<40;i++) {
    await wait(200);
    if (await ready()) return;
    if (child.exitCode !== null) break;
  }
  throw new Error('工作台未能启动。请确认已安装 Node.js 24，并检查本地目录权限。');
}
try {
  await launch();
  console.log('完整版已就绪',home);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
