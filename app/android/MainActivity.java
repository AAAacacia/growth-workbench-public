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
    static java.lang.ref.WeakReference<MainActivity> current=new java.lang.ref.WeakReference<>(null);
    final WebView[] pages=new WebView[2];
    CalendarLink calendar;
    private TextView modeTitle;
    private LinearLayout bar;
    private ScrollView welcome;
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
        current=new java.lang.ref.WeakReference<>(this);
        calendar=new CalendarLink(this);
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xfff5f5fc);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        if(Build.VERSION.SDK_INT>=35) root.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets a=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
            v.setPadding(a.left,a.top,a.right,a.bottom);return WindowInsets.CONSUMED;
        });
        bar=new LinearLayout(this);
        bar.setPadding(dp(18),dp(3),dp(8),dp(3));
        bar.setBackgroundColor(0xffffffff);
        modeTitle=tab("");
        modeTitle.setTextColor(0xff15233f);
        modeTitle.setGravity(Gravity.CENTER_VERTICAL);
        modeTitle.setOnClickListener(v->drawer());
        bar.addView(modeTitle,new LinearLayout.LayoutParams(0,dp(48),1));
        TextView remind=tab("提醒");
        remind.setTextColor(0xff354083);
        remind.setOnClickListener(v->calendar.settings());
        bar.addView(remind,dp(60),dp(48));
        TextView more=tab("☰");
        more.setTextSize(23);more.setTextColor(0xff172541);
        more.setContentDescription("展开工作台菜单");
        more.setOnClickListener(v->drawer());
        bar.addView(more,dp(50),dp(48));
        bar.setVisibility(View.GONE);
        root.addView(bar);
        content=new FrameLayout(this);
        root.addView(content,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        CLOUD=getPreferences(0).getString("server",CLOUD);
        if(!CLOUD.isEmpty())getPreferences(0).edit().putString("server",CLOUD).apply();
        welcome=landing();content.addView(welcome);
        if(state==null)openToday(getIntent());
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);openToday(intent);}
    private void openToday(Intent intent){
        String action=intent.getAction();
        int target="workbench.today.0".equals(action)?0:"workbench.today.1".equals(action)?1:-1;
        if(target<0)return;
        boolean loaded=pages[target]!=null;
        choose(target);
        if(loaded&&mode==target)navigate(0);
    }
    private TextView label(String title,int size,int color,boolean bold){
        TextView v=new TextView(this);
        v.setText(title);v.setTextSize(size);v.setTextColor(color);
        v.setTypeface(android.graphics.Typeface.create(bold?"sans-serif-medium":"sans-serif",0));
        return v;
    }
    private void animateIn(View v,int x,int y,int delay){
        if(!android.animation.ValueAnimator.areAnimatorsEnabled())return;
        v.setAlpha(0);v.setTranslationY(dp(y));v.setTranslationX(dp(x));
        v.animate().alpha(1).translationY(0).translationX(0).setStartDelay(delay)
          .setDuration(300).setInterpolator(new android.view.animation.DecelerateInterpolator()).start();
    }
    private TextView action(String title,int bg,int fg,Runnable click){
        TextView v=label(title,16,fg,true);
        GradientDrawable shape=new GradientDrawable();
        shape.setCornerRadius(dp(16));shape.setColor(bg);
        v.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x35508bb5),shape,null));
        v.setGravity(Gravity.CENTER_VERTICAL);v.setPadding(dp(18),dp(13),dp(16),dp(13));
        v.setMinHeight(dp(52));v.setOnClickListener(w->click.run());v.setFocusable(true);
        return v;
    }
    private ScrollView landing(){
        ScrollView scroll=new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(26),dp(38),dp(26),dp(36));
        box.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xff101d38,0xff262c62,0xff16525b}));
        scroll.addView(box);
        ImageView logo=new ImageView(this);logo.setImageResource(getApplicationInfo().icon);
        box.addView(logo,dp(60),dp(60));
        TextView name=label("成长工作台",34,0xffffffff,true);
        name.setLetterSpacing(.045f);name.setPadding(0,dp(24),0,dp(8));box.addView(name);
        TextView subtitle=label("安排今天，记下每一步。",17,0xffc3eae7,false);
        subtitle.setPadding(0,0,0,dp(44));box.addView(subtitle);
        TextView local=action("本地继续     ›",0xffffffff,0xff19244d,()->choose(0));
        TextView cloud=action("云端登录     ›",0xffacf1de,0xff073e39,()->choose(1));
        box.addView(local);box.addView(hint("无需账号，任务和笔记保存在这台设备。"));
        box.addView(cloud);box.addView(hint("使用账号同步云端记录，本地数据不会上传。"));
        box.addView(action("使用手册",0x20ffffff,0xfff6f8ff,this::manual));
        animateIn(name,0,12,0);animateIn(local,0,16,60);animateIn(cloud,0,16,115);
        return scroll;
    }
    private TextView hint(String text){
        TextView v=label(text,14,0xffe0e4f7,false);
        v.setPadding(dp(4),dp(9),0,dp(24));return v;
    }
    private final String[][] sections={{"计划","日程","复盘","工具中心","长期目标","智能周计划","任务收集箱","查找任务"},{"今天","任务","日历","复盘","工具中心","长期目标","智能周计划"}};
    private final String[] routes={"today","tasks","week","review","tasks","review","week"};
    private void refreshTitle(){
        pages[0].evaluateJavascript("Array.from(document.querySelectorAll('nav button')).findIndex(b=>b.classList.contains('active'))",v->{
            if(mode==0&&v!=null&&v.matches("[01234]"))modeTitle.setText("本地  /  "+sections[0][Integer.parseInt(v)]);
        });
    }
    private void navigate(int index){
        WebView web=pages[mode];
        if(mode==0&&index>=6){
            web.evaluateJavascript("(()=>{document.querySelector('nav button').click();const x=document.getElementById('"+(index==6?"local-capture":"local-search")+"');x.open=true;requestAnimationFrame(()=>{x.scrollIntoView({block:'center'});x.querySelector('textarea,input').focus()})})()",null);
            refreshTitle();return;
        }
        if(mode==0&&index==5){
            web.evaluateJavascript("document.querySelector('nav button:nth-child(2)').click();document.getElementById('local-week').click()",null);
            refreshTitle();return;
        }
        String selector=mode==0?"nav button:nth-child("+(index+1)+")":"#workspace:not([hidden]) [data-view="+routes[index]+"]";
        web.evaluateJavascript("(()=>{const b=document.querySelector('"+selector+"');if(!b)return false;b.click();window.scrollTo(0,0);"+(mode==1&&index>=4?"const tool=document.getElementById('"+(index==4?"cloud-tools":index==5?"cloud-goals":"smart-week")+"');if(!tool)return false;tool.click();":"")+"return true})()",v->{
            if(!"true".equals(v))toast(mode==0?"页面正在加载":"请先返回工作台并登录云端");
            else if(mode==0)refreshTitle();
        });
    }
    private boolean cardBusy;
    private void actionCard(WebView web,String ticket){
        if(!LOCAL.equals(web.getUrl())||!ticket.matches("[0-9]{1,16}"))return;
        web.evaluateJavascript("window.cardTitle?.('"+ticket+"')",raw->{
            if(isDestroyed()||isFinishing()||!LOCAL.equals(web.getUrl()))return;
            String title;
            try{
                Object value=new org.json.JSONTokener(raw).nextValue();
                if(!(value instanceof String))return;
                title=((String)value).trim();
            }catch(Exception invalid){return;}
            if(title.isEmpty()||title.length()>240)return;
            String base=CLOUD;
            if(base.isEmpty()){cardResult(web,ticket,null,"请先配置云端并登录");return;}
            String cookie=CookieManager.getInstance().getCookie(base);
            if(cookie==null||cookie.isEmpty()){cardResult(web,ticket,null,"请先登录云端");return;}
            new AlertDialog.Builder(this).setTitle("用 AI 拆成步骤？")
                .setMessage("只发送任务标题给云端 AI，不含备注或附件。\n\n"+title+"\n\n服务地址 "+base+
                    (base.startsWith("http:")?"\n当前连接为明文，请勿发送敏感内容。":""))
                .setNegativeButton("取消",(d,i)->cardResult(web,ticket,null,"未发送"))
                .setOnCancelListener(d->cardResult(web,ticket,null,"未发送"))
                .setPositiveButton("发送标题",(d,which)->{
                    if(cardBusy||!base.equals(CLOUD)){cardResult(web,ticket,null,"服务变更或请求处理中，请稍后重试");return;}
                    cardBusy=true;
                    new Thread(()->{
                        try{
                            org.json.JSONObject user=new org.json.JSONObject(MaterialClient.request(base,cookie,null,null)).optJSONObject("user");
                            if(user==null)throw new SecurityException();
                            String request=new org.json.JSONObject().put("kind","split").put("title",title).toString();
                            org.json.JSONArray parts=new org.json.JSONObject(MaterialClient.request(base,cookie,user.getString("username"),request)).getJSONArray("parts");
                            if(parts.length()<2||parts.length()>4)throw new IOException();
                            for(int i=0;i<parts.length();i++){
                                Object s=parts.get(i);
                                if(!(s instanceof String)||s.toString().trim().isEmpty()||s.toString().length()>120)throw new IOException();
                            }
                            runOnUiThread(()->{cardBusy=false;
                                if(base.equals(CLOUD))cardResult(web,ticket,parts,"AI 建议 · 请核对");
                                else cardResult(web,ticket,null,"云端地址已变化");
                            });
                        }catch(Exception e){
                            runOnUiThread(()->{cardBusy=false;cardResult(web,ticket,null,e instanceof SecurityException?"请重新登录云端":"AI 暂不可用，保留当前草稿");});
                        }
                    }).start();
                }).show();
        });
    }
    private void cardResult(WebView web,String ticket,org.json.JSONArray parts,String message){
        if(isDestroyed()||isFinishing()||!LOCAL.equals(web.getUrl()))return;
        String payload=android.util.Base64.encodeToString((parts==null?"null":parts.toString()).getBytes(java.nio.charset.StandardCharsets.UTF_8),android.util.Base64.NO_WRAP);
        web.evaluateJavascript("window.cardResult?.('"+ticket+"',JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"+payload+"'),c=>c.charCodeAt(0)))),"+org.json.JSONObject.quote(message)+")",null);
    }
    private Intent launcher(){
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
    }
    private void openShortcut(String pkg){
        if(!pkg.matches("[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+")||pkg.equals(getPackageName()))return;
        try{
            Intent launch=launcher().setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            startActivity(launch);
        }catch(RuntimeException e){toast("应用不可用，请检查是否已安装或重新关联");}
    }
    private void selectShortcut(WebView web,String kind){
        boolean document=kind.equals("file");
        if(!document&&!kind.equals("pin")&&!kind.equals("app"))return;
        java.util.Map<String,String> options=new java.util.LinkedHashMap<>();
        if(document){
            for(String id:Inbox.records(this).getAll().keySet()){
                org.json.JSONObject o=Inbox.get(this,id);
                if(o!=null)options.put(id,o.optString("name")+" · "+o.optString("kind"));
            }
        }else{
            android.content.pm.PackageManager pm=getPackageManager();
            for(android.content.pm.ResolveInfo r:pm.queryIntentActivities(launcher(),0)){
                String pkg=r.activityInfo.packageName;
                if(r.activityInfo.exported&&!pkg.equals(getPackageName()))options.put(pkg,r.loadLabel(pm).toString());
            }
        }
        if(options.isEmpty()){toast(document?"请先在随手收集导入资料":"没有可启动的应用");return;}
        java.util.List<String> keys=new java.util.ArrayList<>(options.keySet());
        java.text.Collator collator=java.text.Collator.getInstance(java.util.Locale.CHINA);
        keys.sort((a,b)->collator.compare(options.get(a),options.get(b)));
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(16),0,dp(16),0);
        EditText search=new EditText(this);search.setSingleLine(true);search.setHint(document?"搜索资料名称":"搜索应用名称或包名");box.addView(search);
        ListView list=new ListView(this);box.addView(list,new LinearLayout.LayoutParams(-1,dp(310)));
        java.util.List<String> ids=new java.util.ArrayList<>();
        ArrayAdapter<String> labels=new ArrayAdapter<>(this,android.R.layout.simple_list_item_1);
        list.setAdapter(labels);labels.setNotifyOnChange(false);
        Runnable filter=()->{
            String query=search.getText().toString().trim().toLowerCase(java.util.Locale.ROOT);
            ids.clear();labels.setNotifyOnChange(false);labels.clear();
            for(String id:keys){
                String name=options.get(id);
                if(!(name+" "+id).toLowerCase(java.util.Locale.ROOT).contains(query))continue;
                ids.add(id);labels.add(name);
            }
            labels.notifyDataSetChanged();
        };
        filter.run();
        search.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int i,int n,int m){}
            public void onTextChanged(CharSequence s,int i,int n,int m){}
            public void afterTextChanged(android.text.Editable s){filter.run();}
        });
        AlertDialog d=new AlertDialog.Builder(this).setTitle(document?"关联本机资料":kind.equals("pin")?"置顶应用":"关联应用")
            .setView(box).setNegativeButton("取消",null).show();
        list.setOnItemClickListener((p,v,i,l)->{
            d.dismiss();
            if(!LOCAL.equals(web.getUrl()))return;
            String id=ids.get(i);
            org.json.JSONArray data=new org.json.JSONArray().put(kind).put(id).put(options.get(id));
            String encoded=android.util.Base64.encodeToString(data.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8),android.util.Base64.NO_WRAP);
            web.evaluateJavascript("window.acceptShortcut(...JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"+encoded+"'),c=>c.charCodeAt(0)))))",null);
        });
    }
    private void drawer(){
        Dialog d=new Dialog(this,android.R.style.Theme_Material_Light_NoActionBar);
        Window win=d.getWindow();win.setGravity(Gravity.END);
        win.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xfff6f7fc));
        win.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);win.setDimAmount(.38f);
        d.setCanceledOnTouchOutside(true);
        ScrollView scroll=new ScrollView(this);
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(22),dp(50),dp(22),dp(42));scroll.addView(box);
        box.addView(action((mode==0?"本地":"云端")+"工作台      ×  收起",0xff1c284b,0xffffffff,d::dismiss));
        LinearLayout extra=new LinearLayout(this);
        extra.setOrientation(LinearLayout.VERTICAL);extra.setVisibility(View.GONE);
        int daily=mode==0?3:4;
        for(int i=0;i<sections[mode].length;i++){
            if(i==0){
                TextView group=label("日常",14,0xff28685f,true);
                group.setPadding(dp(10),dp(22),0,dp(5));box.addView(group);
            }
            final int index=i;
            String text=sections[mode][i];
            if(text.equals("工具中心"))text=mode==0?"应用与网址":"打开常用网址";
            if(text.equals("智能周计划"))text="安排未来七天";
            if(text.equals("长期目标"))text="拆解长期目标";
            if(text.equals("任务收集箱"))text="粘贴多条任务";
            TextView item=action(text,0xffffffff,0xff16233f,()->{d.dismiss();navigate(index);});
            LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);
            params.topMargin=dp(7);
            boolean common=i<daily||(mode==0&&(i==7||i==3));
            (common?box:extra).addView(item,params);
            if(common)animateIn(item,12,0,18*i);
        }
        box.addView(new View(this),1,dp(8));
        box.addView(action("随手收集    ·    本机资料",0xffe7f4f0,0xff125c51,()->{d.dismiss();startActivity(new Intent(this,Inbox.class).setAction("inbox"));}));
        box.addView(new View(this),1,dp(12));
        TextView expand=action("进阶工具   ·   目标与周计划  ＋",0xffe7f4f0,0xff125c51,()->{});
        expand.setOnClickListener(v->{
            boolean open=extra.getVisibility()==View.GONE;
            extra.setVisibility(open?View.VISIBLE:View.GONE);
            expand.setText(open?"收起进阶工具   −":"进阶工具   ·   目标与周计划  ＋");
            if(open){
                animateIn(extra,0,6,0);
                extra.post(()->scroll.smoothScrollTo(0,Math.max(0,Math.min(expand.getTop()-dp(28),extra.getBottom()-scroll.getHeight()+dp(24)))));
            }
        });
        box.addView(expand);box.addView(extra);
        box.addView(new View(this),1,dp(16));
        box.addView(action(mode==0?"切换到云端":"切换到本地",0xffd6f3eb,0xff10594c,()->{d.dismiss();choose(1-mode);}));
        box.addView(action("使用手册",0xfff6f7fc,0xff354083,()->{d.dismiss();manual();}));

        extra.addView(action("任务互传",0xfff6f7fc,0xff125c51,()->{d.dismiss();exchangeTasks();}));
        box.addView(action("更多   ·   备份与设置",0xfff6f7fc,0xff354083,()->{d.dismiss();menu();}));
        d.setContentView(scroll);d.show();
        win.setLayout(Math.min(dp(320),(int)(getResources().getDisplayMetrics().widthPixels*.83f)),-1);
        animateIn(scroll,64,0,0);
    }
    private void firstRun(){
        if(!getPreferences(0).getBoolean("intro13",false)){
            getPreferences(0).edit().putBoolean("intro13",true).apply();
            tutorial(0);
        }
    }
    private void tutorial(int page){
        String[] titles={"记下一件小事","查看日程","回看一天","收藏常用工具","关联多个入口","设置提醒"};
        String[] copy={
          "写下“做两道高数题”，点添加。默认安排今天，点「今天」改时间，点「行动卡」拆成小步骤。",
          "点右上角 ☰，本地选日程，云端选日历。也可长按桌面添加「今日待办」，点圆圈完成，点文字打开。",
          "在复盘写下一条收获。需要工具关联和提醒时，再从 ☰ → 更多打开进阶指引。",
          "本地 → ☰ → 应用与网址。点置顶应用或收藏网址，点「用于任务」即可关联。",
          "本地计划展开「更多」可关联多个工具。想分阶段安排，打开 ☰ → 进阶工具 → 拆解长期目标，填名称和日期，预览后确认。",
          "顶部提醒可以开启全天清单或定时通知。已设日历提醒的事项不必再设一次。"
        };
        AlertDialog.Builder card=new AlertDialog.Builder(this)
          .setTitle((page>=3?"进阶 ":"基础 ")+(page%3+1)+" / 3   "+titles[page]).setMessage(copy[page])
          .setNegativeButton(page%3==2?"关闭":"跳过",null)
          .setPositiveButton(page==5?"设置提醒":page==2?"开始使用":"下一步",(d,i)->{
              if(page==5)calendar.settings();else if(page!=2)tutorial(page+1);
          });
        if(page%3>0)card.setNeutralButton("上一步",(d,i)->tutorial(page-1));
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
        bar.setVisibility(View.VISIBLE);
        welcome.setVisibility(View.GONE);
        modeTitle.setText(i==0?"本地  /  计划":"云端工作台");
        if(pages[1-i]!=null)pages[1-i].setVisibility(View.GONE);
        if(pages[i]==null){
            pages[i]=makePage(i==0);
            content.addView(pages[i],new FrameLayout.LayoutParams(-1,-1));
            pages[i].loadUrl(i==0?LOCAL:CLOUD);
        }
        WebView page=pages[i];
        page.setVisibility(View.VISIBLE);
        if(i==0)refreshTitle();
        page.animate().cancel();
        page.setTranslationX(transition?dp(i==1?16:-16):0);
        page.setAlpha(transition?.72f:1f);
        if(transition)page.animate().translationX(0).alpha(1f).setDuration(230)
            .setInterpolator(new android.view.animation.DecelerateInterpolator()).start();
        getPreferences(0).edit().putInt("mode",i).apply();
        firstRun();
    }
    private WebView makePage(boolean local){
        WebView web=new WebView(this);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebChromeClient(new WebChromeClient(){@Override public void onReceivedTitle(WebView w,String title){if(local&&pages[0]==w&&mode==0)refreshTitle();}});
        web.setWebViewClient(new WebViewClient(){
            boolean allowed(String url){return local ? LOCAL.equals(url) : url.startsWith(CLOUD);}
            @Override public void onPageFinished(WebView w,String url){
                if(local){refreshTitle();return;}
                if(!allowed(url))return;
                try(BufferedReader reader=new BufferedReader(new InputStreamReader(getAssets().open("mobile-folds.js"),"UTF-8"))){
                    StringBuilder script=new StringBuilder();
                    String line;
                    while((line=reader.readLine())!=null)script.append(line).append('\n');
                    w.evaluateJavascript(script.toString(),null);
                }catch(IOException ignored){}
                w.evaluateJavascript("(()=>{if(document.getElementById('mobile-theme'))return;const l=document.createElement('link');l.id='mobile-theme';l.rel='stylesheet';l.href='/__android-ui.css';document.head.append(l)})()",null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                String url=req.getUrl().toString();
                if(local&&LOCAL.equals(w.getUrl())&&req.isForMainFrame()&&req.hasGesture()&&url.startsWith("growth-tools://")){
                    String value=req.getUrl().getLastPathSegment();
                    if(value!=null){
                        if("pick".equals(req.getUrl().getHost()))selectShortcut(w,value);
                        if("open".equals(req.getUrl().getHost()))openShortcut(value);
                    }
                    return true;
                }
                if(local&&req.isForMainFrame()&&req.hasGesture()&&url.startsWith("growth-card://split/")){
                    actionCard(w,url.substring("growth-card://split/".length()));return true;
                }
                if(local&&req.isForMainFrame()&&req.hasGesture()&&url.startsWith("growth-inbox://item/")){
                    startActivity(new Intent(MainActivity.this,Inbox.class).setAction("inbox").putExtra("item",req.getUrl().getLastPathSegment()));
                    return true;
                }
                if(allowed(url))return false;
                if(req.isForMainFrame()&&req.hasGesture()&&(url.startsWith("https://")||url.startsWith("http://"))
                    &&req.getUrl().getUserInfo()==null&&req.getUrl().getHost()!=null){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,req.getUrl()).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(ActivityNotFoundException ignored){toast("请先安装可打开此链接的浏览器或应用");}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                String url=req.getUrl().toString();
                if(!local&&url.equals(CLOUD+"__android-ui.css")){
                    try{return new WebResourceResponse("text/css","utf-8",getAssets().open("mobile.css"));}
                    catch(IOException ignored){return null;}
                }
                if(allowed(url)){
                    if(!local)return null;
                    try{return new WebResourceResponse("text/html","utf-8",getAssets().open("index.html"));}
                    catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView w,WebResourceRequest req,WebResourceError err){
                if(req.isForMainFrame()&&!local) toast("云端连接失败，可切回本地或点 ☰ → 更多重试");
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
    private void exchangeTasks(){
        if(mode!=1||pages[1]==null||!CLOUD.equals(pages[1].getUrl())){toast("切换到云端，登录后在菜单中打开任务互传");return;}
        if(pages[0]==null||!LOCAL.equals(pages[0].getUrl())){toast("请先打开一次本地计划，再切回云端");return;}
        new AlertDialog.Builder(this).setTitle("复制未完成任务").setItems(new String[]{"本地 → 云端","云端 → 本地"},(d,i)->previewCopy(i)).setNegativeButton("取消",null).show();
    }
    private void previewCopy(int source){
        pages[0].evaluateJavascript("window.localPending?.()",local->pages[1].evaluateJavascript("window.cloudPending?.()",cloud->{
            try{
                org.json.JSONObject account=new org.json.JSONObject(cloud);
                org.json.JSONArray[] lists={new org.json.JSONArray(local),account.getJSONArray("items")};
                boolean rich=account.optInt("transferVersion",2)==3;
                int skipped=0;
                java.util.HashSet<String> seen=new java.util.HashSet<>();
                java.util.ArrayList<String> labels=new java.util.ArrayList<>();
                java.util.ArrayList<org.json.JSONObject> choices=new java.util.ArrayList<>();
                for(int side:new int[]{1-source,source}){
                    for(int j=0;j<lists[side].length();j++){
                        org.json.JSONObject task=lists[side].getJSONObject(j);
                        String title=task.getString("title"),date=task.optString("date","");
                        String hour=rich?task.optString("hour",""):"";
                        boolean fresh=seen.add(date+"|"+hour+"|"+title.trim());
                        if(side==source&&!fresh)skipped++;
                        if(fresh&&side==source){
                            String detail=date.isEmpty()?"待安排":date;
                            if(!hour.isEmpty())detail+=" "+hour;
                            String group=task.optString("group","");
                            if(rich&&!group.isEmpty())detail+=" · "+group;
                            org.json.JSONArray steps=task.optJSONArray("steps");
                            if(rich&&steps!=null&&steps.length()>0){
                                int done=0;
                                for(int k=0;k<steps.length();k++)if(steps.getJSONObject(k).optBoolean("done"))done++;
                                detail+=" · 步骤 "+done+"/"+steps.length();
                            }
                            labels.add(title+"\n"+detail);
                            if(!rich){
                                task.remove("hour");
                                task.remove("steps");
                                task.remove("group");
                            }
                            choices.add(task);
                        }
                    }
                }
                if(choices.isEmpty()){toast("没有新待办，已跳过重复项 "+skipped+" 条");return;}
                boolean[] selected=new boolean[choices.size()];
                String user=account.getString("user");
                new AlertDialog.Builder(this).setTitle((source==0?"复制到云端 ":"从云端复制 ")+user+"\n可选 "+choices.size()+" · 跳过 "+skipped+" · 最多 16 项")
                .setMultiChoiceItems(labels.toArray(new String[0]),selected,(d,i,v)->selected[i]=v)
                .setNegativeButton("取消",null).setPositiveButton("下一步",(d,i)->{
                    org.json.JSONArray data=new org.json.JSONArray();
                    for(int k=0;k<selected.length;k++)if(selected[k])data.put(choices.get(k));
                    if(data.length()==0||data.length()>16){toast("请选择 1 至 16 项");return;}
                    if(mode!=1||!CLOUD.equals(pages[1].getUrl())||!LOCAL.equals(pages[0].getUrl()))return;
                    String json=org.json.JSONObject.quote(data.toString());
                    new AlertDialog.Builder(this).setTitle("复制 "+data.length()+" 项 · "+user)
                    .setMessage((rich?"包含标题、计划日期、备注、链接、清单和步骤进度。定时任务按开始时间安排 30 分钟。":"旧版服务仅复制标题、日期、备注和链接，时间、清单和步骤不会复制。")+"原任务保留。")
                    .setNegativeButton("取消",null).setPositiveButton("复制",(ok,which)->{
                    if(mode!=1||!CLOUD.equals(pages[1].getUrl())||!LOCAL.equals(pages[0].getUrl()))return;
                    if(source==0)pages[1].evaluateJavascript("window.copyToCloud("+org.json.JSONObject.quote(user)+",JSON.parse("+json+"))",null);
                    else pages[0].evaluateJavascript("window.copyToLocal(JSON.parse("+json+"))",result->toast("true".equals(result)?"已复制到本地计划":"未复制，请检查任务或存储空间"));
                    }).show();
                }).show();
            }catch(Exception e){toast("请先登录并等待两端任务加载完成");}
        }));
    }
    private void menu(){
        new AlertDialog.Builder(this).setTitle("成长工作台  4.2.2").setItems(new String[]{"刷新当前页面","备份、恢复与回收站","使用手册","系统日历提醒","基础指引","检查更新","前往 GitHub 下载","配置云端地址","进阶指引"},(d,i)->{
            if(i==5)checkUpdate();
            if(i==6)downloads();
            if(i==7)configure();
            if(i==4)tutorial(0);
            if(i==8)tutorial(3);
            if(i==3)calendar.settings();
            if(i==0)pages[mode].loadUrl(mode==0?LOCAL:CLOUD);
            if(i==1){
                if(!localReady()){toast("请先切换到本地模式");return;}
                new AlertDialog.Builder(this).setTitle("本地数据").setItems(new String[]{"导出备份","从备份合并恢复","回收站 · 最近 30 项"},(dialog,index)->{
                    if(!localReady())return;
                    if(index==0)startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE,"成长工作台-本地备份.json"),10);
                    if(index==1)startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),11);
                    if(index==2)pages[0].evaluateJavascript("openTrash()",null);
                }).show();
            }
            if(i==2)manual();
        }).show();
    }
    private boolean localReady(){
        return mode==0&&pages[0]!=null&&LOCAL.equals(pages[0].getUrl());
    }
    private void readBackup(Intent data){
        new Thread(()->{
            try(InputStream in=getContentResolver().openInputStream(data.getData())){
                ByteArrayOutputStream out=new ByteArrayOutputStream();
                byte[] block=new byte[8192];
                for(int n;(n=in.read(block))!=-1;){
                    if(out.size()+n>8388608){runOnUiThread(()->toast("备份超过 8 MB，未导入"));return;}
                    out.write(block,0,n);
                }
                String encoded=android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);
                runOnUiThread(()->{
                    if(localReady())pages[0].evaluateJavascript("reviewBackup('"+encoded+"')",null);
                    else toast("本地页面已关闭，未导入");
                });
            }catch(Exception e){runOnUiThread(()->toast("无法读取备份文件"));}
        }).start();
    }
    @Override protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(result!=RESULT_OK||data==null||data.getData()==null||!localReady())return;
        if(req==11){readBackup(data);return;}
        if(req!=10)return;
        pages[0].evaluateJavascript("({format:'growth-local-2.9',appPins:JSON.parse(localStorage.getItem('local-app-pins-v1')||'[]'),pinnedTools:JSON.parse(localStorage.getItem('pinnedTools')||'[]'),tasks:JSON.parse(localStorage.getItem('growth-portable-1')||'[]'),notes:JSON.parse(localStorage.getItem('journal')||'{}'),focus:JSON.parse(localStorage.getItem('focus')||'{}')})",value->{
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
        if(pages[mode]!=null&&pages[mode].canGoBack())pages[mode].goBack();else moveTaskToBack(true);
    }
}
