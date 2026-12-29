package com.aaaacacia.growthworkbench;

import android.app.*;
import android.content.*;
import android.os.Build;
import android.widget.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.json.*;

// Device-only alarms. The intent carries an opaque ID, never task text.
public class Reminder extends BroadcastReceiver {
    static SharedPreferences store(Context c){return c.getSharedPreferences("timed",0);}
    static JSONArray sorted(JSONArray a)throws JSONException{
        List<JSONArray> rows=new ArrayList<>();
        for(int i=0;i<a.length();i++)rows.add(a.getJSONArray(i));
        rows.sort(Comparator.comparing(row->row.optString(0,"").isEmpty()?"99":row.optString(0)));
        JSONArray result=new JSONArray();
        for(JSONArray row:rows)result.put(row);
        return result;
    }
    static String when(long ms){
        return Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("MM月dd日  HH:mm"));
    }
    static PendingIntent alarm(Context c,String id){
        return PendingIntent.getBroadcast(c,0,new Intent(c,Reminder.class).setAction(id),PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean precise(Context c){
        return Build.VERSION.SDK_INT<31||c.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }
    static boolean schedule(Context c,String id,long time){
        AlarmManager m=c.getSystemService(AlarmManager.class);
        PendingIntent p=alarm(c,id);
        if(precise(c))try{
            m.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,time,p);return true;
        }catch(SecurityException ignored){}
        m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,time,p);return false;
    }
    static long time(String id){return Long.parseLong(id.split(":")[1]);}
    // Keep at most six rows in the immutable action, never in shared storage.
    static void today(Context c,int mode,JSONArray rows,String user) throws JSONException{
        SharedPreferences prefs=c.getSharedPreferences("MainActivity",0);
        if(!prefs.getBoolean("summary",false))return;
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        String version=UUID.randomUUID().toString();
        prefs.edit().putString("summaryVersion",version).apply();
        if(rows.length()==0){nm.cancel(71);return;}
        JSONArray slice=new JSONArray();
        for(int i=0;i<Math.min(6,rows.length());i++)slice.put(rows.getJSONArray(i));
        present(c,mode,slice,user,0,rows.length(),version);
    }
    static void present(Context c,int mode,JSONArray rows,String user,int index,int count,String version)throws JSONException{
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        String channel="today";
        nm.createNotificationChannel(new NotificationChannel(channel,"今日待办",NotificationManager.IMPORTANCE_LOW));
        JSONArray item=rows.getJSONArray(index);
        String hour=item.optString(0,"");
        String label=(hour.isEmpty()?"待安排时间":hour)+"   ·   "+(index+1)+" / "+count;
        Notification.InboxStyle style=new Notification.InboxStyle();
        for(int i=0;i<rows.length();i++){
            JSONArray row=rows.getJSONArray(i);
            String time=row.optString(0,"");
            style.addLine((i==index?"▶  ":"    ")+(time.isEmpty()?"待定":time)+"   "+row.getString(1));
        }
        long midnight=LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
        Notification.Builder b=new Notification.Builder(c,channel).setSmallIcon(c.getApplicationInfo().icon)
            .setColor(0xff007961).setShowWhen(false).setSubText((mode==0?"本地":"云端")+" · 今日待办 "+count+" 项")
            .setContentTitle(item.getString(1)).setContentText(label)
            .setStyle(style.setBigContentTitle("当前 · "+item.getString(1)).setSummaryText(count>rows.length()?"另有 "+(count-rows.length())+" 项 · 点开查看":label))
            .setOnlyAlertOnce(true).setOngoing(true).setTimeoutAfter(Math.max(1000,midnight-System.currentTimeMillis()))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(TodayWidget.open(c,mode))
            .addAction(0,"完成当前",TodayWidget.action(c,mode,user,item));
        if(rows.length()>1){
            Intent next=new Intent(c,Reminder.class).setAction("rotate:"+version+":"+index)
                .putExtra("mode",mode).putExtra("user",user).putExtra("rows",rows.toString())
                .putExtra("index",(index+1)%rows.length()).putExtra("count",count)
                .putExtra("day",LocalDate.now().toString());
            b.addAction(0,"换一件",PendingIntent.getBroadcast(c,0,next,PendingIntent.FLAG_IMMUTABLE));
        }
        b.addAction(0,"＋ 添加",TodayWidget.action(c,mode,user,null));
        nm.notify(71,b.build());
    }
    static PendingIntent snooze(Context c,String id,String title,int delay){
        Intent i=new Intent(c,Reminder.class).setAction("delay:"+delay+":"+id).putExtra("title",title);
        return PendingIntent.getBroadcast(c,0,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT);
    }
    static long morning(long now,boolean nextDay){
        ZonedDateTime z=Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault());
        LocalDate date=z.toLocalDate();
        if(nextDay||!z.toLocalTime().isBefore(LocalTime.of(22,30)))date=date.plusDays(1);
        else if(!z.toLocalTime().isBefore(LocalTime.of(8,0)))return now;
        return date.atTime(8,0).atZone(z.getZone()).toInstant().toEpochMilli();
    }
    static long effective(Context c,long ms){
        return c.getSharedPreferences("noticeOptions",0).getBoolean("quiet",false)?morning(ms,false):ms;
    }
    static boolean save(Context c,String title,long ms){
        String id="alarm:"+ms+":"+UUID.randomUUID();
        store(c).edit().putString(id,title).apply();
        try{
            boolean exact=schedule(c,id,ms);
            Toast.makeText(c,when(effective(c,ms))+(exact?" 已设置":" 已设置，系统可能延迟"),Toast.LENGTH_LONG).show();
            return true;
        }catch(RuntimeException e){
            store(c).edit().remove(id).apply();Toast.makeText(c,"设置失败，请检查系统闹钟权限",Toast.LENGTH_LONG).show();return false;
        }
    }
    static String mark(long ms,String title){return UUID.nameUUIDFromBytes((ms+":"+title.trim()).getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();}
    @Override public void onReceive(Context c,Intent intent){
        String id=intent.getAction();
        if(id==null)return;
        if(Intent.ACTION_BOOT_COMPLETED.equals(id)||Intent.ACTION_MY_PACKAGE_REPLACED.equals(id)){
            for(String key:store(c).getAll().keySet()){
                if(time(key)>System.currentTimeMillis())schedule(c,key,time(key));
                else store(c).edit().remove(key).apply();
            }
            return;
        }
        if(id.startsWith("rotate:")){
            SharedPreferences prefs=c.getSharedPreferences("MainActivity",0);
            String version=prefs.getString("summaryVersion","");
            if(version.isEmpty()||!id.startsWith("rotate:"+version+":")||!prefs.getBoolean("summary",false)
                ||!LocalDate.now().toString().equals(intent.getStringExtra("day")))return;
            try{
                present(c,intent.getIntExtra("mode",0),new JSONArray(intent.getStringExtra("rows")),intent.getStringExtra("user"),
                    intent.getIntExtra("index",0),intent.getIntExtra("count",0),version);
            }catch(Exception ignored){}
            return;
        }
        if(id.startsWith("later:")||id.startsWith("delay:")){
            String text=intent.getStringExtra("title");
            if(text==null)return;
            boolean old=id.startsWith("later:");
            int delay=old?10:Integer.parseInt(id.split(":")[1]);
            long now=System.currentTimeMillis();
            if(!save(c,text,delay==0?morning(now,true):now+delay*60000L))return;
            c.getSystemService(NotificationManager.class).cancel(old?id.substring(6):id.split(":",3)[2],72);return;
        }
        String title=store(c).getString(id,null);
        if(title==null)return;
        long now=System.currentTimeMillis(),later=effective(c,now);
        if(later>now){
            String next="alarm:"+later+":"+UUID.randomUUID();
            try{
                schedule(c,next,later);
                store(c).edit().remove(id).putString(next,title).apply();
                return;
            }catch(RuntimeException ignored){}
        }
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("timed","定时提醒",NotificationManager.IMPORTANCE_HIGH));
        Intent open=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification n=new Notification.Builder(c,"timed").setSmallIcon(c.getApplicationInfo().icon)
            .setColor(0xff00796b).setSubText("定时提醒").setContentTitle(title)
            .setContentText(when(time(id))+"   ·   计划时间已到").setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_IMMUTABLE))
            .addAction(0,"10 分钟",snooze(c,id,title,10))
            .addAction(0,"30 分钟",snooze(c,id,title,30))
            .addAction(0,"明早 8 点",snooze(c,id,title,0))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build();
        nm.notify(id,72,n);
        store(c).edit().remove(id).apply();
    }
    static void menu(MainActivity a){
        if(Build.VERSION.SDK_INT>=33&&a.checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0){
            a.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},34);return;
        }
        if(!a.getSystemService(NotificationManager.class).areNotificationsEnabled()){
            Toast.makeText(a,"请先在系统设置中允许通知",Toast.LENGTH_LONG).show();return;
        }
        List<String> keys=new ArrayList<>(store(a).getAll().keySet());
        Collections.sort(keys);
        List<String> labels=new ArrayList<>();
        labels.add("＋  新建一次提醒");
        SharedPreferences options=a.getSharedPreferences("noticeOptions",0);
        boolean quiet=options.getBoolean("quiet",false);
        labels.add("夜间安静 · 22:30 至 08:00  "+(quiet?"已开":"已关"));
        for(String id:keys)labels.add(when(effective(a,time(id)))+"\n"+store(a).getString(id,""));
        AlertDialog.Builder b=new AlertDialog.Builder(a).setTitle("本机提醒 · "+keys.size()+" 项")
          .setItems(labels.toArray(new String[0]),(d,i)->{
            if(i==0){create(a);return;}
            if(i==1){
                options.edit().putBoolean("quiet",!quiet).apply();
                Toast.makeText(a,quiet?"已关闭，已顺延的提醒保留":"夜间临时提醒延至早上 8 点，不影响系统日历",Toast.LENGTH_LONG).show();
                menu(a);return;
            }
            String id=keys.get(i-2);
            new AlertDialog.Builder(a).setMessage(labels.get(i)).setNegativeButton("保留",null)
              .setPositiveButton("取消提醒",(dlg,j)->{
                  store(a).edit().remove(id).apply();
                  a.getSystemService(AlarmManager.class).cancel(alarm(a,id));menu(a);
              }).show();
          }).setNegativeButton("关闭",null);
        if(!precise(a))b.setNeutralButton("允许精确闹钟",(d,i)->{
            try{a.startActivity(new Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM",android.net.Uri.parse("package:"+a.getPackageName())));}
            catch(ActivityNotFoundException e){Toast.makeText(a,"请在系统设置中开启闹钟权限",Toast.LENGTH_LONG).show();}
        });
        b.show();
    }
    static void create(MainActivity a){
        EditText field=new EditText(a);field.setHint("例如，去取快递");field.setSingleLine();
        field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(80)});
        new AlertDialog.Builder(a).setTitle("提醒我做什么？").setView(field)
          .setMessage(precise(a)?"仅保存在本机，不随任务改动。":"普通提醒可能延迟。需要准时请先允许精确闹钟。")
          .setNegativeButton("取消",null).setPositiveButton("选择日期",(d,i)->{
            String title=field.getText().toString().trim();
            if(title.isEmpty()){Toast.makeText(a,"请填写提醒内容",Toast.LENGTH_SHORT).show();return;}
            LocalDateTime next=LocalDateTime.now().plusMinutes(10);
            DatePickerDialog date=new DatePickerDialog(a,(v,y,m,day)->{
                new TimePickerDialog(a,(view,h,min)->{
                    long ms=LocalDateTime.of(y,m+1,day,h,min).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
                    if(ms<=System.currentTimeMillis()){Toast.makeText(a,"时间已过，请重新选择",Toast.LENGTH_LONG).show();return;}
                    for(String existing:store(a).getAll().keySet()){
                        if(effective(a,time(existing))==effective(a,ms)&&title.equals(store(a).getString(existing,""))){
                            Toast.makeText(a,"已设置相同提醒，无需重复添加",Toast.LENGTH_LONG).show();return;
                        }
                    }
                    if(a.getPreferences(0).contains("calendar"+a.mode)&&a.getPreferences(0).getStringSet("linkedTimes"+a.mode,Collections.emptySet()).contains(mark(ms,title))){
                        new AlertDialog.Builder(a).setTitle("系统日历已有同名日程")
                            .setMessage("上次同步时这个时间已有提醒。建议只保留日历提醒。")
                            .setNegativeButton("仍然添加",(dialog,index)->save(a,title,ms)).setPositiveButton("不重复添加",null).show();
                    }else save(a,title,ms);
                },next.getHour(),next.getMinute(),true).show();
            },next.getYear(),next.getMonthValue()-1,next.getDayOfMonth());
            date.getDatePicker().setMinDate(System.currentTimeMillis());date.show();
          }).show();
    }
}
