package com.aaaacacia.growthworkbench;
import android.app.AlertDialog;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.provider.CalendarContract.*;
import android.webkit.WebView;
import android.widget.Toast;
import java.util.*;
import java.time.*;
import java.util.concurrent.*;
import org.json.*;

final class CalendarLink {
    private final MainActivity app;
    private final ContentResolver db;
    private final SharedPreferences pref;
    private final Handler handler=new Handler();
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final String[] permissions={"android.permission.READ_CALENDAR","android.permission.WRITE_CALENDAR"};
    private String last="";
    private boolean running,active;
    private int chosen;
    private final Runnable loop=new Runnable(){public void run(){
        if(!active)return;
        handler.postDelayed(this,2500);
        int mode=app.mode;
        if(app.pages[mode]!=null)summary(app.pages[mode],mode);
        long id=pref.getLong("calendar"+mode,-1);
        if(id<0 || !allowed() || running)return;
        WebView page=app.pages[mode];
        if(page==null || !(mode==0?MainActivity.LOCAL:MainActivity.CLOUD).equals(page.getUrl()))return;
        String js=mode==0?"typeof tasks==='undefined'?null:['offline',tasks.filter(t=>!t.done&&t.day&&t.hour&&t.id).map(t=>[t.id,t.task,t.day,t.hour,30])]":"window.workbenchCalendar?window.workbenchCalendar():null";
        page.evaluateJavascript(js,raw->{
            if(!active||mode!=app.mode||running||raw==null||raw.equals("null")||raw.equals(last)||pref.getLong("calendar"+mode,-1)!=id)return;
            running=true;
            worker.execute(()->{
                try{
                    int count=sync(new JSONArray(raw),id,mode);
                    handler.post(()->{if(last.isEmpty())notice(count==0?"已关联，请给任务设置未来的日期和时间":"日历已同步 · "+count+" 项将来日程");last=raw;});
                }catch(Exception e){
                    pref.edit().remove("calendar"+mode).apply();
                    handler.post(()->notice("同步已暂停，请检查日历权限、可写日历和提醒设置"));
                }finally{handler.post(()->running=false);}
            });
        });
    }};
    CalendarLink(MainActivity a){app=a;db=a.getContentResolver();pref=a.getPreferences(0);}
    boolean allowed(){for(String p:permissions)if(app.checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED)return false;return true;}
    void resume(){active=true;handler.removeCallbacks(loop);handler.post(loop);}
    void pause(){active=false;handler.removeCallbacks(loop);}
    void destroy(){pause();worker.shutdown();}
    void notice(String s){Toast.makeText(app,s,Toast.LENGTH_LONG).show();}
    private String shown="";
    private android.app.NotificationManager manager(){return app.getSystemService(android.app.NotificationManager.class);}
    private void clearNotice(){shown="";manager().cancel(71);}
    private void notification(){
        if(android.os.Build.VERSION.SDK_INT>=33 && app.checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED){
            app.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},33);return;
        }
        notifyResult();
    }
    void notifyResult(){
        boolean ok=manager().areNotificationsEnabled();
        pref.edit().putBoolean("summary",ok).apply();
        notice(ok?"今日待办已开启":"请在系统设置中允许通知");
        if(ok)resume();
    }
    private void summary(WebView web,int mode){
        boolean notify=pref.getBoolean("summary",false);
        if(!notify&&TodayWidget.ids(app).length==0)return;
        if(!(mode==0?MainActivity.LOCAL:MainActivity.CLOUD).equals(web.getUrl()))return;
        String js=mode==0?"typeof tasks==='undefined'?null:tasks.filter(t=>!t.done&&t.day===today()).map(t=>[t.hour||'',t.task,t.id])":"window.workbenchToday&&window.cloudPending?.()?[window.cloudPending().user,window.workbenchToday()]:null";
        web.evaluateJavascript(js,raw->{
            if(!active||mode!=app.mode)return;
            try{
                if(raw==null||raw.equals("null")){if(!shown.isEmpty())clearNotice();
                    int[] ids=TodayWidget.ids(app);if(ids.length>0)TodayWidget.paint(app,ids,"成长工作台","打开并登录后刷新",-1);return;}
                JSONArray snapshot=new JSONArray(raw);
                String account=mode==0?"":snapshot.getString(0);
                JSONArray a=mode==0?snapshot:snapshot.getJSONArray(1);
                String key=mode+raw+LocalDate.now()+java.util.Arrays.toString(TodayWidget.ids(app))+notify;
                if(!key.equals(shown))TodayWidget.show(app,mode,Reminder.sorted(a),account);
                if(!notify||!pref.getBoolean("summary",false)){shown=key;return;}
                if(key.equals(shown))return;
                if(a.length()==0){clearNotice();shown=key;return;}
                a=Reminder.sorted(a);
                String channel="today";
                manager().createNotificationChannel(new android.app.NotificationChannel(channel,"今日待办",android.app.NotificationManager.IMPORTANCE_LOW));
                android.app.Notification.InboxStyle style=new android.app.Notification.InboxStyle();
                String first="";
                for(int i=0;i<Math.min(6,a.length());i++){
                    JSONArray row=a.getJSONArray(i);
                    String t=row.optString(0,"");
                    String line=(t.isEmpty()?"待定":t)+"   ·   "+row.getString(1);
                    if(i==0)first=line;
                    style.addLine(line);
                }
                Intent open=new Intent(app,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
                long midnight=LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
                manager().notify(71,new android.app.Notification.Builder(app,channel)
                  .setSmallIcon(app.getApplicationInfo().icon).setContentTitle((mode==0?"本地":"云端")+" · 今日待办 "+a.length()+" 项")
                  .setColor(0xff5446ad).setShowWhen(false).setSubText("今日计划").setContentText(first).setStyle(style.setSummaryText(a.length()>6?"另有 "+(a.length()-6)+" 项 · 点按查看":"点按打开工作台")).setOnlyAlertOnce(true).setOngoing(true).setTimeoutAfter(Math.max(1000,midnight-System.currentTimeMillis()))
                  .setVisibility(android.app.Notification.VISIBILITY_PRIVATE)
                  .addAction(0,"查看今天",TodayWidget.open(app,mode)).setContentIntent(TodayWidget.open(app,mode)).build());
                shown=key;
            }catch(Exception e){clearNotice();}
        });
    }
    void changed(){clearNotice();last="";if(active)resume();}
    void settings(){
        chosen=app.mode;
        String key="calendar"+chosen;
        boolean linked=pref.contains(key)&&allowed(), enabled=pref.getBoolean("summary",false)&&manager().areNotificationsEnabled();
        String[] actions={
          linked?"停止自动关联（保留已有日程）":"开启自动关联 · 需日历权限",
          "单次添加到系统日历 · 无需授权",
          enabled?"关闭通知栏待办":"开启通知栏待办", "定时通知 · 新建与管理"};
        android.widget.LinearLayout body=new android.widget.LinearLayout(app);
        body.setOrientation(1);
        int pad=(int)(20*app.getResources().getDisplayMetrics().density);
        body.setPadding(pad,pad/2,pad,0);
        android.widget.TextView intro=new android.widget.TextView(app);
        intro.setText("定时通知 · 临时记一件事，指定日期与时间。独立于日历，不要重复设置。\n\n系统日历 · 把设了日期和时间的任务写进手机日程，到点由日历提醒。账号日历可能同步到其他设备。\n\n通知栏 · 全天静默显示今日待办，展开可看更多。");
        intro.setLineSpacing(3,1.12f);body.addView(intro);
        AlertDialog dialog=new AlertDialog.Builder(app).setTitle("提醒 · "+(chosen==0?"本地":"云端")).setView(body).setNegativeButton("暂不更改",null).create();
        for(int j=0;j<4;j++){
            final int i=j;
            android.widget.Button b=new android.widget.Button(app);
            b.setText(actions[i]);body.addView(b);
            b.setOnClickListener(v->{
                dialog.dismiss();
                if(i==3){Reminder.menu(app);return;}
                if(i==0){
                    if(linked){pref.edit().remove(key).apply();last="";notice("已停止，已写入的日程保留");}
                    else if(!allowed())app.requestPermissions(permissions,32);
                    else pick();
                }else if(i==1)manual();
                else if(enabled){pref.edit().putBoolean("summary",false).apply();clearNotice();}
                else notification();
            });
        }
        android.widget.ScrollView scroll=new android.widget.ScrollView(app);
        scroll.addView(body);dialog.setView(scroll);dialog.show();
    }
    void manual(){
        int mode=app.mode;
        WebView page=app.pages[mode];
        if(page==null)return;
        String js=mode==0?"typeof tasks==='undefined'?null:['offline',tasks.filter(t=>!t.done&&t.day&&t.hour).map(t=>[t.id,t.task,t.day,t.hour,30])]":"window.workbenchCalendar?window.workbenchCalendar():null";
        page.evaluateJavascript(js,raw->{
            if(!active||app.mode!=mode)return;
            try{
                JSONArray rows=new JSONArray(raw).getJSONArray(1);
                ArrayList<String> names=new ArrayList<>();
                ArrayList<Intent> intents=new ArrayList<>();
                for(int i=0;i<rows.length();i++){
                    JSONArray row=rows.getJSONArray(i);
                    long start=LocalDateTime.parse(row.getString(2)+"T"+row.getString(3)).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
                    if(start<=System.currentTimeMillis())continue;
                    names.add(row.getString(2)+" "+row.getString(3)+"   "+row.getString(1));
                    intents.add(new Intent(Intent.ACTION_INSERT,Events.CONTENT_URI)
                       .putExtra(Events.TITLE,row.getString(1))
                       .putExtra(android.provider.CalendarContract.EXTRA_EVENT_BEGIN_TIME,start)
                       .putExtra(android.provider.CalendarContract.EXTRA_EVENT_END_TIME,start+60000L*Math.max(1,Math.min(720,row.optInt(4,30)))));
                }
                if(names.isEmpty()){notice("没有未来的定时任务，请先设置日期和具体时间");return;}
                new AlertDialog.Builder(app).setTitle("选一项，在系统日历核对提醒并保存").setItems(names.toArray(new String[0]),(d,i)->{
                    try{app.startActivity(intents.get(i));}catch(Exception e){notice("系统没有可用的日历编辑器，请检查日历应用");}
                }).setNegativeButton("取消",null).show();
            }catch(Exception e){notice("请先打开任务首页，等待加载完成");}
        });
    }
    void fallback(){
        new AlertDialog.Builder(app).setTitle("手机未提供可自动写入的日历")
          .setMessage("无需新建日历。可以直接把一项定时任务交给系统日历，确认提醒时间后保存。单次添加不会跟随改期。")
          .setPositiveButton("添加到系统日程",(d,w)->manual()).setNegativeButton("跳过",null).show();
    }
    private void link(long id){
        pref.edit().putLong("calendar"+chosen,id).apply();
        last="";resume();
        if(!pref.getBoolean("askedSummary",false)&&!pref.getBoolean("summary",false)){
            pref.edit().putBoolean("askedSummary",true).apply();
            new AlertDialog.Builder(app).setTitle("在通知栏显示今日待办？").setMessage("展示当前模式未完成的任务名称和时间。")
              .setPositiveButton("开启",(d,w)->notification()).setNegativeButton("暂不",null).show();
        }
    }
    void pick(){
        if(!allowed()){notice("未获得日历权限，其他功能仍可用");return;}
        ArrayList<Long> ids=new ArrayList<>();ArrayList<String> names=new ArrayList<>();
        Long primary=null;
        try(Cursor c=db.query(Calendars.CONTENT_URI,new String[]{"_id","calendar_displayName","account_name","account_type","ownerAccount","sync_events"},"visible=1 AND calendar_access_level>=500",null,null)){
            while(c!=null&&c.moveToNext()){
                String name=c.getString(1)+" · "+c.getString(2);
                String label=name.toLowerCase(Locale.ROOT);
                if(label.matches(".*(birthday|anniversary|countdown|holiday|生日|周年|纪念|倒数|节假|花小猪).*"))continue;
                if("LOCAL".equalsIgnoreCase(c.getString(3))||"local account".equalsIgnoreCase(c.getString(2))){
                    link(c.getLong(0));return;
                }
                if(c.getInt(5)!=1)continue;
                if(c.getString(2)!=null&&c.getString(2).equals(c.getString(4)))primary=c.getLong(0);
                ids.add(c.getLong(0));names.add(name);
            }
        }catch(Exception e){fallback();return;}
        if(primary!=null&&ids.size()==1){link(primary);return;}
        if(ids.isEmpty()){fallback();return;}
        new AlertDialog.Builder(app).setTitle("未找到默认日历，请选一个").setItems(names.toArray(new String[0]),(d,i)->link(ids.get(i))).show();
    }
    int sync(JSONArray data,long calendar,int mode)throws Exception{
        String key="tag."+mode+"."+data.getString(0);
        String tag=pref.getString(key,null);
        if(tag==null){tag="成长工作台 "+UUID.randomUUID()+"/";if(!pref.edit().putString(key,tag).commit())throw new Exception();}
        Map<String,Long> old=new HashMap<>();
        long now=System.currentTimeMillis();
        try(Cursor c=db.query(Events.CONTENT_URI,new String[]{"_id","description"},"calendar_id=? AND deleted=0 AND description LIKE ? AND dtstart>?",new String[]{""+calendar,tag+"%",""+now},null)){
            if(c==null)throw new Exception();
            while(c.moveToNext())old.put(c.getString(1),c.getLong(0));
        }
        JSONArray rows=data.getJSONArray(1);
        ArrayList<ContentProviderOperation> batch=new ArrayList<>();
        int count=0;
        for(int i=0;i<rows.length();i++){
            JSONArray row=rows.getJSONArray(i);
            ZoneId zone=ZoneId.systemDefault();
            long start=LocalDateTime.parse(row.getString(2)+"T"+row.getString(3)).atZone(zone).toInstant().toEpochMilli();
            if(start<=now)continue;
            if(++count>120)throw new Exception();
            String id=tag+UUID.nameUUIDFromBytes(row.getString(0).getBytes("UTF-8"));
            String title=row.getString(1);
            ContentValues v=new ContentValues();
            v.put(Events.TITLE,title.substring(0,Math.min(title.length(),240)));
            v.put(Events.DESCRIPTION,id);
            v.put(Events.DTSTART,start);
            v.put(Events.DTEND,start+60000L*Math.max(1,Math.min(720,row.optInt(4,30))));
            v.put(Events.EVENT_TIMEZONE,zone.getId());v.put(Events.HAS_ALARM,1);
            Long eid=old.remove(id);
            if(eid!=null){
                batch.add(ContentProviderOperation.newUpdate(ContentUris.withAppendedId(Events.CONTENT_URI,eid)).withValues(v).build());
            }else{
                v.put(Events.CALENDAR_ID,calendar);
                int ref=batch.size();
                batch.add(ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(v).build());
                batch.add(ContentProviderOperation.newInsert(Reminders.CONTENT_URI).withValueBackReference(Reminders.EVENT_ID,ref)
                    .withValue(Reminders.MINUTES,0).withValue(Reminders.METHOD,Reminders.METHOD_ALERT).build());
            }
        }
        for(long id:old.values())batch.add(ContentProviderOperation.newDelete(ContentUris.withAppendedId(Events.CONTENT_URI,id)).build());
        if(!batch.isEmpty()&&pref.getLong("calendar"+mode,-1)==calendar)db.applyBatch("com.android.calendar",batch);
        return count;
    }
}
