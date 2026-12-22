$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$node=(Get-Command node.exe).Source
if((Get-FileHash $node).Hash -ne 'BA93F9A70BD86FCE3EBBB39EC758501458453467AA92A34A0A3602D1E3FC2B9C'){ throw '需要 Node.js 24.22.0 官方 x64 运行时' }
$work=Join-Path $env:TEMP ('GrowthBuild-'+[guid]::NewGuid().ToString('N'))
$base=Join-Path $work 'GrowthWorkbench'
$app=Join-Path $base 'app'
$runtime=Join-Path $base 'runtime'
New-Item -ItemType Directory -Path "$app/public",$runtime | Out-Null
Copy-Item -LiteralPath $node -Destination "$runtime/node.exe"
Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/nodejs/node/v24.22.0/LICENSE' -OutFile "$runtime/LICENSE.txt" -TimeoutSec 30
if((Get-Item "$runtime/LICENSE.txt").Length -lt 150000){throw '许可文件不完整'}
$modules='ai-assistant block-store budget-store coach-transfer coach export-data free-focus-store goal-store habit-store journal-store resource-store review-workbook server study-store template-store'
foreach($m in $modules.Split(' ')){Copy-Item -LiteralPath "$root/$m.mjs" -Destination $app}
$assets='app.js bulk-tasks.css bulk-tasks.js coach.js focus-enhancements.css focus.js goals.css goals.js guide.css guide.html habits.css habits.js index.html journal.css journal.js lists.js planner.mjs planning.js premium.css quick-finder.css quick-finder.js resources.css resources.js review.css review.js study-review.css study-review.js styles.css task-board.css task-board.js task-details.js templates.css templates.js time-blocks.css time-blocks.js time-budget.css time-budget.js trends.css trends.js'
foreach($p in $assets.Split(' ')){Copy-Item -LiteralPath "$root/public/$p" -Destination "$app/public"}
# Isolate cookies on loopback, where cookie scope does not include the port.
$server=Get-Content "$app/server.mjs" -Raw
if(!$server.Contains("'workbench_session'")){throw '请检查登录隔离规则'}
Set-Content "$app/server.mjs" ($server.Replace("'workbench_session'","'growth_desktop_session'")) -Encoding utf8NoBOM
Copy-Item "$PSScriptRoot/desktop.mjs" $app
Copy-Item "$PSScriptRoot/使用说明.txt" $base
Add-Type -AssemblyName System.Drawing
$img=[Drawing.Bitmap]::new(64,64)
$g=[Drawing.Graphics]::FromImage($img)
$g.SmoothingMode='AntiAlias'
$g.FillEllipse([Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(78,58,166)),1,1,62,62)
$pen=[Drawing.Pen]::new([Drawing.Color]::White,6)
$pen.StartCap='Round';$pen.EndCap='Round';$pen.LineJoin='Round'
$g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(15,33),[Drawing.Point]::new(26,44),[Drawing.Point]::new(48,20)))
$icon=[Drawing.Icon]::FromHandle($img.GetHicon())
$stream=[IO.File]::Create("$work/app.ico")
$icon.Save($stream);$stream.Dispose();$icon.Dispose();$pen.Dispose();$g.Dispose();$img.Dispose()
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 "/win32icon:$work\app.ico" "/out:$base\成长工作台.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "$PSScriptRoot\Launcher.cs"
if($LASTEXITCODE){throw '启动器编译失败'}
$zip=Join-Path $work 'GrowthWorkbench-1.1.0-win-x64.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($base,$zip,[IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)
$zip
