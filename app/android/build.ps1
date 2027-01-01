$ErrorActionPreference='Stop'
$sdk=Join-Path $env:LOCALAPPDATA 'GrowthWorkbench\AndroidBuild'
$tools=Join-Path $sdk 'tools\android-15'
$bin=Join-Path $sdk 'jdk\jdk-21.0.6\bin'
$jar=Join-Path $sdk 'platform\android-35\android.jar'
$work=Join-Path $sdk ([guid]::NewGuid().ToString('N'))
$assets=Join-Path $work 'assets'
$classes=Join-Path $work 'classes'
New-Item -ItemType Directory -Path $assets,$classes|Out-Null
function Invoke-AndroidTool($exe){& $exe @args; if($LASTEXITCODE){throw "构建失败 $exe"}}
$page=Get-Content "$PSScriptRoot\..\portable\index.html" -Raw
$page=$page.Replace('随身版 · 数据仅存在当前浏览器，转发文件不含任务。清除浏览器数据可能丢失记录。','仅保存在本机 · 可在更多中备份').Replace('</html>',(Get-Content "$PSScriptRoot\offline.html" -Raw)+'</html>')
$page=$page.Replace('else tasks.unshift(t)','else {t.id=crypto.randomUUID();tasks.unshift(t)}').Replace('crypto.randomUUID()',"(Date.now()+'-'+Math.random())")
$stageCode=(Get-Content "$PSScriptRoot\..\public\goals.js" -Raw).Split('// End shared stages.')[0].Replace('export function stagePlan','function stagePlan')
$page=$page.Replace('/* stage-planner */',$stageCode)
$inboxCode=((Get-Content "$PSScriptRoot\..\public\coach.js" -Raw) -split '// End shared inbox.')[0]
$page=$page.Replace('/* inbox-code */',$inboxCode)
Set-Content "$assets\index.html" $page -Encoding utf8NoBOM
$web=Join-Path $PSScriptRoot '..\public'
$manual=Get-Content "$web\guide.html" -Raw
foreach($style in 'styles','guide','premium'){
 $manual=$manual.Replace('<link rel="stylesheet" href="/'+$style+'.css">','<style>'+(Get-Content "$web\$style.css" -Raw)+'</style>')
}
$manual=$manual -replace '(?s)<header class="guide-header">.*?</header>','' -replace '<a href="/">.*?</a>',''
Set-Content "$assets\guide.html" $manual -Encoding utf8NoBOM
Copy-Item "$PSScriptRoot\mobile.css" $assets
$mobileScript=[regex]::Match([IO.File]::ReadAllText("$PSScriptRoot\..\public\app.js"),'(?s)// BEGIN mobile disclosures.*?// END mobile disclosures')
if(!$mobileScript.Success){throw 'Missing mobile disclosures'}
Set-Content "$assets\mobile-folds.js" $mobileScript.Value -Encoding utf8NoBOM
Copy-Item "$PSScriptRoot\widget.js" $assets
Copy-Item "$PSScriptRoot\res" -Destination $work -Recurse
Copy-Item "$PSScriptRoot\AndroidManifest.xml" -Destination $work
Invoke-AndroidTool "$tools\aapt2.exe" compile --dir "$work\res" -o "$work\res.zip"
Invoke-AndroidTool "$tools\aapt2.exe" link -I $jar --manifest "$work\AndroidManifest.xml" -A $assets -o "$work\base.apk" "$work\res.zip"
Invoke-AndroidTool "$bin\javac.exe" -encoding UTF-8 --release 8 -classpath $jar -d $classes "$PSScriptRoot\MainActivity.java" "$PSScriptRoot\CalendarLink.java" "$PSScriptRoot\Reminder.java" "$PSScriptRoot\TodayWidget.java" "$PSScriptRoot\QuickTime.java" "$PSScriptRoot\Inbox.java" "$PSScriptRoot\StudyIndex.java" "$PSScriptRoot\MaterialClient.java"
Invoke-AndroidTool "$bin\jar.exe" cf "$work\app.jar" -C $classes .
Invoke-AndroidTool "$bin\java.exe" -cp "$tools\lib\d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $jar --output $work "$work\app.jar"
Invoke-AndroidTool "$bin\jar.exe" uf "$work\base.apk" -C $work classes.dex
Invoke-AndroidTool "$tools\zipalign.exe" -f 4 "$work\base.apk" "$work\aligned.apk"
$store=Join-Path $sdk 'workbench.p12'
$secret=Join-Path $sdk 'signing.dpapi'
if(!(Test-Path $secret)){
 if(Test-Path $store){throw '已有签名文件，请先恢复对应口令'}
 $s=ConvertTo-SecureString ([guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')) -AsPlainText -Force
 ConvertFrom-SecureString $s|Set-Content $secret -Encoding ascii
}
$s=Get-Content $secret|ConvertTo-SecureString
$env:GROWTH_SIGN=[Net.NetworkCredential]::new('',$s).Password
try{
 if(!(Test-Path $store)){
  Invoke-AndroidTool "$bin\keytool.exe" -genkeypair -alias workbench -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Growth Workbench' -storetype PKCS12 -keystore $store '-storepass:env' GROWTH_SIGN
 }
 $apk=Join-Path $work 'GrowthWorkbench-4.5.0-android.apk'
 Invoke-AndroidTool "$bin\java.exe" -jar "$tools\lib\apksigner.jar" sign --ks $store --ks-pass env:GROWTH_SIGN --out $apk "$work\aligned.apk"
 Invoke-AndroidTool "$bin\java.exe" -jar "$tools\lib\apksigner.jar" verify --verbose --print-certs $apk
 Invoke-AndroidTool "$tools\aapt2.exe" dump badging $apk|Select-Object -First 5
 $apk
}finally{$env:GROWTH_SIGN=$null;$s.Dispose()}
