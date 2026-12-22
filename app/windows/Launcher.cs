using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("成长工作台")]
[assembly: AssemblyProduct("成长工作台")]
[assembly: AssemblyVersion("1.1.0.0")]

static class Workbench {
    const string Home = "http://127.0.0.1:43821/";
    const string Name = "成长工作台";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static string dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"GrowthWorkbench","Desktop");
    static Process service;
    static bool started;
    static NotifyIcon tray;
    static readonly ManualResetEvent ready = new ManualResetEvent(false);

    static void Start() {
        string app = Path.Combine(Root,"app");
        string db = Path.Combine(dataRoot,"data");
        Directory.CreateDirectory(db);
        var info = new ProcessStartInfo(Path.Combine(Root,"runtime","node.exe"),"desktop.mjs");
        info.WorkingDirectory = app;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardInput = info.RedirectStandardOutput = info.RedirectStandardError = true;
        foreach(string key in new System.Collections.ArrayList(info.EnvironmentVariables.Keys)) {
            if(key.StartsWith("WORKBENCH_",StringComparison.OrdinalIgnoreCase) ||
               key.StartsWith("RAILWAY_",StringComparison.OrdinalIgnoreCase) ||
               key.StartsWith("NODE_",StringComparison.OrdinalIgnoreCase)) info.EnvironmentVariables.Remove(key);
        }
        info.EnvironmentVariables["PORT"]="43821";
        info.EnvironmentVariables["WORKBENCH_DATA_DIR"]=db;
        service = new Process { StartInfo=info };
        service.OutputDataReceived += (s,e)=>{if(e.Data!=null && e.Data.Contains("127.0.0.1:43821"))ready.Set();};
        service.ErrorDataReceived += (s,e)=>{};
        started = service.Start();
        service.BeginOutputReadLine();
        service.BeginErrorReadLine();
        for (int i=0;i<100 && !service.HasExited;i++) {
            if(!ready.WaitOne(100)) continue;
            using(var wc = new WebClient { Proxy=null }) {
                if(wc.DownloadString(Home+"healthz").Trim()=="ok") return;
            }
            break;
        }
        throw new Exception("本地服务未能启动。请完整解压 ZIP，确认端口 43821 空闲，或退出旧版本后重试。");
    }
    static void Open(bool cloud=false) {
        if(service.HasExited) return;
        string url=cloud?(Environment.GetEnvironmentVariable("WORKBENCH_CLOUD_URL") ?? Home):Home;
        if(cloud && MessageBox.Show("使用独立云端账号，不会上传本机记录。云端 HTTP 未加密，请勿复用密码或填写敏感信息。",Name,MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
        foreach(string dir in new [] {Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)}) {
            string edge = Path.Combine(dir,@"Microsoft\Edge\Application\msedge.exe");
            if(!File.Exists(edge))continue;
            Process.Start(edge,"--no-first-run --no-default-browser-check --user-data-dir=\""+Path.Combine(dataRoot,"window")+"\" --app="+url);
            return;
        }
        Process.Start(url);
    }
    [STAThread]
    static int Main(string[] args) {
        bool test=args.Length==1 && args[0]=="--self-test";
        if(test)dataRoot=Path.Combine(Path.GetTempPath(),"workbench-check-"+Guid.NewGuid().ToString("N"));
        bool first;
        using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\GrowthWorkbenchDesktop_v1",out first)) {
            if(!first) {if(test)return 2; signal.Set();return 0;}
            try {
                Application.EnableVisualStyles();
                Start();
                if(test) {
                    using(var wc=new WebClient {Proxy=null,Encoding=Encoding.UTF8}) {
                        string page=wc.DownloadString(Home);
                        foreach(string view in new[]{"today","tasks","week","review"})
                            if(!page.Contains(view+"-view"))return 3;
                        if(!wc.DownloadString(Home+"coach.js").Contains("installCoach"))return 4;
                    }
                    return 0;
                }
                var menu=new ContextMenuStrip();
                menu.Items.Add("本地模式 · 离线使用",null,(s,e)=>Open());
                menu.Items.Add("云端模式 · 多端同步",null,(s,e)=>Open(true));
                menu.Items.Add("打开数据目录",null,(s,e)=>Process.Start("explorer.exe","\""+Path.Combine(dataRoot,"data")+"\""));
                menu.Items.Add("使用说明",null,(s,e)=>Process.Start(Path.Combine(Root,"使用说明.txt")));
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add("退出工作台",null,(s,e)=>Application.Exit());
                tray=new NotifyIcon {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text=Name+" · 本地版",ContextMenuStrip=menu,Visible=true};
                tray.DoubleClick+=(s,e)=>Open();
                var timer=new System.Windows.Forms.Timer {Interval=500};
                timer.Tick+=(s,e)=>{
                    if(service.HasExited){timer.Stop();MessageBox.Show("服务已停止，请重新打开成长工作台。",Name);Application.Exit();}
                    else if(signal.WaitOne(0))Open();
                };
                timer.Start();
                Open();
                Application.Run();
                return 0;
            } catch(Exception e) {
                if(!test)MessageBox.Show(e.Message,Name,MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            } finally {
                if(tray!=null){tray.Visible=false;tray.Dispose();}
                if(started && !service.HasExited){
                    service.StandardInput.Close();
                    if(!service.WaitForExit(4000))service.Kill();
                }
            }
        }
    }
}
