# Windows 便携版

Launcher.cs 是 Windows 托盘启动器。desktop.mjs 负责随启动器退出，使用说明.txt 随包发放。build.ps1 从审核过的代码清单创建独立目录和 ZIP，隔离会话 Cookie 与数据。仅运行时和开源许可来自 Node.js 官方发行版，校验值固定为 24.22.0 Windows x64。

在 Windows x64 的 PowerShell 7 执行 ./build.ps1，需安装对应 Node.js、系统 .NET Framework 编译器并可访问 GitHub 原始文件。输出位于系统临时目录的独立子目录。解压后用启动器的 --self-test 参数可在独立测试数据目录中检查服务，退出码 0 表示通过。
