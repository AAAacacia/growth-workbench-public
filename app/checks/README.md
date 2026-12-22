# 自动检查

在 app 目录用 Node.js 24 运行对应脚本，例如 `node checks/plans.mjs` 验证计划与同步，`node checks/hosted.mjs` 验证 HTTPS 托管。使用隔离测试数据，避免在真实账号上做测试写入。
