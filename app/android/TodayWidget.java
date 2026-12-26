package com.aaaacacia.growthworkbench;
import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;
import java.time.LocalDate;
import org.json.*;

public class TodayWidget extends AppWidgetProvider {
    static int[] ids(Context c){
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,TodayWidget.class));
    }
    static int res(Context c,String kind,String key){
        return c.getResources().getIdentifier(key,kind,c.getPackageName());
    }
    static PendingIntent open(Context c,int mode){
        Intent intent=new Intent(c,MainActivity.class).setAction("workbench.today."+mode)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c,200+mode,intent,PendingIntent.FLAG_IMMUTABLE);
    }
    static void paint(Context c,int[] widgets,String title,String lines,int mode){
        RemoteViews view=new RemoteViews(c.getPackageName(),res(c,"layout","today_widget"));
        view.setTextViewText(res(c,"id","heading"),title);
        view.setTextViewText(res(c,"id","lines"),lines);
        view.setOnClickPendingIntent(res(c,"id","card"),open(c,mode));
        AppWidgetManager.getInstance(c).updateAppWidget(widgets,view);
    }
    static void show(Context c,int mode,JSONArray rows)throws Exception{
        int[] widgets=ids(c);if(widgets.length==0)return;
        StringBuilder body=new StringBuilder();
        for(int i=0;i<Math.min(rows.length(),3);i++){
            JSONArray row=rows.getJSONArray(i);
            String t=row.optString(0,"");
            if(i>0)body.append("\n");
            body.append(t.isEmpty()?"待定":t).append("   ").append(row.getString(1).replace('\n',' '));
        }
        paint(c,widgets,(mode==0?"本地":"云端")+"  ·  "+LocalDate.now().toString().substring(5)+"  ·  待办 "+rows.length()+" 项",rows.length()==0?"今天没有待办，点此打开":body.toString(),mode);
    }
    @Override public void onUpdate(Context c,AppWidgetManager manager,int[] widgets){
        paint(c,widgets,"成长工作台   ·   今日计划","点此打开并刷新待办",-1);
    }
}
