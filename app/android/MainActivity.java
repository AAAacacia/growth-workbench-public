package com.aaaacacia.growthworkbench;

import android.app.*;
import android.content.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;

public class MainActivity extends Activity {
    static final String LOCAL="https://appassets.androidplatform.net/index.html";
    static String CLOUD="";
    final WebView[] pages=new WebView[2];
    CalendarLink calendar;
    private final TextView[] switches=new TextView[2];
    private FrameLayout content;
    int mode;
    private int dp(int x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private TextView tab(String label){
        TextView v=new TextView(this);
        v.setText(label);v.setTextSize(15);v.setGravity(Gravity.CENTER);
        v.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return v;
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        calendar=new CalendarLink(this);
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xfff5f5fc);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        if(Build.VERSION.SDK_INT>=35) root.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets a=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
            v.setPadding(a.left,a.top,a.right,a.bottom);return WindowInsets.CONSUMED;
        });
        LinearLayout bar=new LinearLayout(this);
        bar.setPadding(dp(12),dp(5),dp(12),dp(5));
        for(int k=0;k<2;k++){
            final int i=k;
            switches[k]=tab(k==0?"本地":"云端");
            switches[k].setOnClickListener(v->choose(i));
            bar.addView(switches[k],new LinearLayout.LayoutParams(0,dp(44),1));
        }
        TextView remind=tab("提醒");
        remind.setTextColor(0xff513dab);
        remind.setOnClickListener(v->calendar.settings());
        bar.addView(remind,dp(58),dp(44));
        TextView more=tab("更多");
        more.setTextColor(0xff554497);
        more.setOnClickListener(v->menu());
        bar.addView(more,dp(60),dp(44));
        root.addView(bar);
        content=new FrameLayout(this);
        root.addView(content,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        CLOUD=getPreferences(0).getString("server",CLOUD);
        if(!CLOUD.isEmpty())getPreferences(0).edit().putString("server",CLOUD).apply();
        show(CLOUD.isEmpty()?0:getPreferences(0).getInt("mode",0));
        if(!getPreferences(0).getBoolean("intro13",false)){
            getPreferences(0).edit().putBoolean("intro13",true).apply();
            tutorial(0);
        }
    }
    private void tutorial(int page){
        String[] titles={"记下一件小事","让手机帮你记","给明天留个起点"};
        String[] copy={
          "在「本地 → 计划」写下“做两道高数题”，点添加。暂时没想好几点做，也可以先记下。完成后勾选即可。",
          "顶部「提醒」里，通知栏可以列出今日待办，系统日历可以在任务开始时提醒。两项都可跳过，随时再开。",
          "在「复盘」写下今天卡在哪里。本地记录只留在手机，切到云端不会自动合并。云端登录后可用 AI 学习教练，今天页的书本图标可打开使用手册。"
        };
        AlertDialog.Builder card=new AlertDialog.Builder(this)
          .setTitle((page+1)+" / 3   "+titles[page]).setMessage(copy[page])
          .setNegativeButton(page==2?"开始使用":"跳过",null)
          .setPositiveButton(page==2?"设置提醒":"下一步",(d,i)->{
              if(page==2) calendar.settings(); else tutorial(page+1);
          });
        if(page>0)card.setNeutralButton("上一步",(d,i)->tutorial(page-1));
        card.show();
    }
    private void choose(int i){
        if(i==1&&CLOUD.isEmpty()){configure();return;}
        if(i==1&&!getPreferences(0).getBoolean("warned",false)){
            new AlertDialog.Builder(this).setTitle("进入云端工作台")
                .setMessage("使用独立的云端账号，不会自动上传本地记录。HTTP 地址使用明文传输，请勿复用密码或填写敏感信息。")
                .setPositiveButton("继续",(d,w)->{getPreferences(0).edit().putBoolean("warned",true).apply();show(1);})
                .setNegativeButton("取消",null).show();
        }else show(i);
    }
    private void show(int i){
        boolean transition=mode!=i && android.animation.ValueAnimator.areAnimatorsEnabled();
        mode=i;
        calendar.changed();
        for(int k=0;k<2;k++){
            GradientDrawable bg=new GradientDrawable();
            bg.setCornerRadius(dp(14));bg.setColor(k==i?0xff513dab:0xfff5f5fc);
            switches[k].setBackground(bg);switches[k].setSelected(k==i);
            switches[k].setTextColor(k==i?0xffffffff:0xff554497);
            if(pages[k]!=null) pages[k].setVisibility(k==i?View.VISIBLE:View.GONE);
        }
        if(pages[i]==null){
            pages[i]=makePage(i==0);
            content.addView(pages[i],new FrameLayout.LayoutParams(-1,-1));
            pages[i].loadUrl(i==0?LOCAL:CLOUD);
        }
        WebView page=pages[i];
        page.animate().cancel();
        page.setTranslationX(transition?dp(i==1?16:-16):0);
        page.setAlpha(transition?.72f:1f);
        if(transition)page.animate().translationX(0).alpha(1f).setDuration(230)
            .setInterpolator(new android.view.animation.DecelerateInterpolator()).start();
        getPreferences(0).edit().putInt("mode",i).apply();
    }
    private WebView makePage(boolean local){
        WebView web=new WebView(this);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient(){
            boolean allowed(String url){return local ? LOCAL.equals(url) : url.startsWith(CLOUD);}
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                String url=req.getUrl().toString();
                if(allowed(url))return false;
                if(!local&&req.hasGesture()&&url.startsWith("https://")){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,req.getUrl()));}catch(ActivityNotFoundException ignored){}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                String url=req.getUrl().toString();
                if(allowed(url)){
                    if(!local)return null;
                    try{return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));}
                    catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView w,WebResourceRequest req,WebResourceError err){
                if(req.isForMainFrame()&&!local) toast("云端连接失败，可切回本地或点更多重试");
            }
        });
        if(!local)web.setDownloadListener((url,ua,disposition,type,length)->{
            if(!url.startsWith(CLOUD+"api/export"))return;
            try{
                DownloadManager.Request req=new DownloadManager.Request(Uri.parse(url));
                String cookie=CookieManager.getInstance().getCookie(url);
                if(cookie!=null)req.addRequestHeader("Cookie",cookie);
                String name=URLUtil.guessFileName(url,disposition,type);
                req.setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                if(Build.VERSION.SDK_INT>=29)req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,System.currentTimeMillis()+"-"+name);
                getSystemService(DownloadManager.class).enqueue(req);toast("已提交下载");
            }catch(Exception e){toast("无法下载，请在浏览器中导出");}
        });
        return web;
    }
    private static final String REPO="AAAacacia/growth-workbench-public";
    private boolean checking;
    private void downloads(){
        try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/"+REPO+"/releases/latest")));}
        catch(ActivityNotFoundException e){toast("请安装浏览器后重试");}
    }
    static boolean newer(String tag,String current){
        if(!tag.matches("v?[0-9]+\\.[0-9]+\\.[0-9]+"))throw new IllegalArgumentException();
        String[] next=tag.replaceFirst("^v","").split("\\."),now=current.split("\\.");
        for(int k=0;k<3;k++){
            int diff=Integer.compare(Integer.parseInt(next[k]),Integer.parseInt(now[k]));
            if(diff!=0)return diff>0;
        }
        return false;
    }
    private void checkUpdate(){
        if(checking)return;
        checking=true;toast("正在检查 GitHub 发行版…");
        new Thread(()->{
            java.net.HttpURLConnection conn=null;
            String message;
            try{
                String current=getPackageManager().getPackageInfo(getPackageName(),0).versionName;
                conn=(java.net.HttpURLConnection)new java.net.URL("https://api.github.com/repos/"+REPO+"/releases/latest").openConnection();
                conn.setRequestProperty("User-Agent","GrowthWorkbench-Android");
                conn.setConnectTimeout(6000);conn.setReadTimeout(7000);
                StringBuilder data=new StringBuilder();
                try(BufferedReader r=new BufferedReader(new InputStreamReader(conn.getInputStream(),"UTF-8"))){
                    String line;
                    while((line=r.readLine())!=null)data.append(line);
                }
                String tag=new org.json.JSONObject(data.toString()).getString("tag_name");
                message=(newer(tag,current)?"发现新版本":"当前无需更新")+"\n当前 "+current+"   ·   最新 "+tag;
            }catch(Exception e){message="暂时无法检查更新，可直接查看 GitHub 发行页。";}
            finally{if(conn!=null)conn.disconnect();}
            final String result=message;
            runOnUiThread(()->{
                checking=false;
                if(!isDestroyed()&&!isFinishing())new AlertDialog.Builder(this).setTitle("版本更新").setMessage(result)
                  .setPositiveButton("前往 GitHub",(d,i)->downloads()).setNegativeButton("关闭",null).show();
            });
        }).start();
    }
    private void configure(){
        EditText field=new EditText(this);field.setSingleLine();field.setHint("https://你的域名");field.setText(CLOUD);
        new AlertDialog.Builder(this).setTitle("云端地址").setView(field)
          .setMessage("只填写可信服务器根地址，优先 HTTPS。更换后将关闭当前云端页面并停止自动日历关联，请先保存。")
          .setNegativeButton("取消",null).setPositiveButton("保存",(d,i)->{
            try{
                java.net.URI u=new java.net.URI(field.getText().toString().trim());
                if(!("https".equals(u.getScheme())||"http".equals(u.getScheme()))||u.getHost()==null||
                  u.getHost().equalsIgnoreCase("appassets.androidplatform.net")||u.getUserInfo()!=null||
                  u.getRawQuery()!=null||u.getFragment()!=null||!u.getRawPath().matches("/?")||u.getPort()>65535)throw new Exception();
                String next=u.getScheme()+"://"+u.getRawAuthority()+"/";
                if(!next.equals(CLOUD)){
                    show(0);
                    if(pages[1]!=null){content.removeView(pages[1]);pages[1].destroy();pages[1]=null;}
                    CLOUD=next;
                    getPreferences(0).edit().putString("server",next).remove("calendar1").remove("warned").apply();
                }
                choose(1);
            }catch(Exception e){toast("地址无效，请填写完整服务器根地址");}
          }).show();
    }
    private void manual(){
        WebView reader=new WebView(this);
        reader.getSettings().setBlockNetworkLoads(true);
        reader.getSettings().setAllowContentAccess(false);
        reader.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
                return !"file".equals(r.getUrl().getScheme());
            }
        });
        android.app.Dialog dialog=new android.app.Dialog(this,android.R.style.Theme_Material_Light_NoActionBar);
        LinearLayout column=new LinearLayout(this);column.setOrientation(LinearLayout.VERTICAL);
        TextView back=tab("‹  返回工作台     ·     使用手册");
        back.setTextColor(0xff5141ac);back.setOnClickListener(v->dialog.dismiss());
        column.addView(back,-1,dp(50));column.addView(reader,new LinearLayout.LayoutParams(-1,0,1));
        dialog.setContentView(column);dialog.setOnDismissListener(d->reader.destroy());
        dialog.show();reader.loadUrl("file:///android_asset/guide.html");
    }
    private void menu(){
        new AlertDialog.Builder(this).setTitle("成长工作台  1.8.0").setItems(new String[]{"刷新当前页面","备份本地数据","使用手册","系统日历提醒","重看新手教程","检查更新","前往 GitHub 下载","配置云端地址"},(d,i)->{
            if(i==5)checkUpdate();
            if(i==6)downloads();
            if(i==7)configure();
            if(i==4)tutorial(0);
            if(i==3)calendar.settings();
            if(i==0)pages[mode].loadUrl(mode==0?LOCAL:CLOUD);
            if(i==1){
                if(pages[0]==null){toast("请先打开本地模式");return;}
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json").putExtra(Intent.EXTRA_TITLE,"成长工作台-本地备份.json"),10);
            }
            if(i==2)manual();
        }).show();
    }
    @Override protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(req!=10||result!=RESULT_OK||data==null||pages[0]==null||!LOCAL.equals(pages[0].getUrl()))return;
        pages[0].evaluateJavascript("({tasks:JSON.parse(localStorage.getItem('growth-portable-1')||'[]'),notes:JSON.parse(localStorage.getItem('journal')||'{}'),focus:JSON.parse(localStorage.getItem('focus')||'{}')})",value->{
            try(OutputStream stream=getContentResolver().openOutputStream(data.getData())){
                if(value==null||!value.startsWith("{"))throw new IOException();
                stream.write(value.getBytes("UTF-8"));stream.flush();toast("本地备份已保存");
            }catch(Exception e){toast("备份失败");}
        });
    }
    private void toast(String msg){Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    @Override protected void onPause(){calendar.pause();super.onPause();CookieManager.getInstance().flush();}
    @Override protected void onResume(){super.onResume();calendar.resume();}
    @Override protected void onDestroy(){calendar.destroy();super.onDestroy();}
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] grants){
        super.onRequestPermissionsResult(code,p,grants);
        if(code==32)calendar.pick();
        if(code==34 && grants.length>0 && grants[0]==0)Reminder.menu(this);
        if(code==33)calendar.notifyResult();
    }
    @Override public void onBackPressed(){
        if(pages[mode].canGoBack())pages[mode].goBack();else moveTaskToBack(true);
    }
}
