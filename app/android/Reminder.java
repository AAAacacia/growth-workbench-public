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
        if(id.startsWith("later:")){
            String text=intent.getStringExtra("title");
            if(text==null)return;
            long ms=System.currentTimeMillis()+600000;
            String next="alarm:"+ms+":"+UUID.randomUUID();
            store(c).edit().putString(next,text).apply();schedule(c,next,ms);
            c.getSystemService(NotificationManager.class).cancel(id.substring(6),72);return;
        }
        String title=store(c).getString(id,null);
        if(title==null)return;
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("timed","定时提醒",NotificationManager.IMPORTANCE_HIGH));
        Intent open=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification n=new Notification.Builder(c,"timed").setSmallIcon(c.getApplicationInfo().icon)
            .setColor(0xff00796b).setSubText("定时提醒").setContentTitle(title)
            .setContentText(when(time(id))+"   ·   计划时间已到").setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_IMMUTABLE))
            .addAction(0,"10 分钟后提醒",PendingIntent.getBroadcast(c,0,new Intent(c,Reminder.class).setAction("later:"+id).putExtra("title",title),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_ONE_SHOT))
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
        for(String id:keys)labels.add(when(time(id))+"\n"+store(a).getString(id,""));
        AlertDialog.Builder b=new AlertDialog.Builder(a).setTitle("本机提醒 · "+keys.size()+" 项")
          .setItems(labels.toArray(new String[0]),(d,i)->{
            if(i==0){create(a);return;}
            String id=keys.get(i-1);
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
                    String id="alarm:"+ms+":"+UUID.randomUUID();
                    store(a).edit().putString(id,title).apply();
                    try{
                        boolean exact=schedule(a,id,ms);
                        Toast.makeText(a,when(ms)+(exact?" 已设置":" 已设置，系统可能延迟"),Toast.LENGTH_LONG).show();
                    }catch(RuntimeException e){
                        store(a).edit().remove(id).apply();Toast.makeText(a,"设置失败，请检查系统闹钟权限",Toast.LENGTH_LONG).show();
                    }
                },next.getHour(),next.getMinute(),true).show();
            },next.getYear(),next.getMonthValue()-1,next.getDayOfMonth());
            date.getDatePicker().setMinDate(System.currentTimeMillis());date.show();
          }).show();
    }
}
