package com.aaaacacia.growthworkbench;
import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.widget.*;
import android.webkit.*;
import android.view.View;
import java.io.*;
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
    static PendingIntent action(Context c,int mode,String user,JSONArray row){
        Intent intent=new Intent(c,Action.class).setAction(java.util.UUID.randomUUID().toString())
            .putExtra("user",user).putExtra("day",LocalDate.now().toString())
            .putExtra("url",mode==0?MainActivity.LOCAL:c.getSharedPreferences("MainActivity",0).getString("server",MainActivity.CLOUD));
        if(row!=null)intent.putExtra("row",row.toString());
        return PendingIntent.getActivity(c,0,intent,PendingIntent.FLAG_IMMUTABLE);
    }
    static void paint(Context c,int[] widgets,String title,String lines,int mode){
        draw(c,widgets,title,lines,mode,new JSONArray(),"");
    }
    static void draw(Context c,int[] widgets,String title,String lines,int mode,JSONArray rows,String user){
        RemoteViews view=new RemoteViews(c.getPackageName(),res(c,"layout","today_widget"));
        view.setTextViewText(res(c,"id","heading"),title);
        view.setTextViewText(res(c,"id","lines"),lines);
        view.setViewVisibility(res(c,"id","lines"),rows.length()==0?View.VISIBLE:View.GONE);
        view.setOnClickPendingIntent(res(c,"id","card"),open(c,mode));
        int plus=res(c,"id","quick_add");
        view.setViewVisibility(plus,mode<0?View.GONE:View.VISIBLE);
        if(mode>=0)view.setOnClickPendingIntent(plus,action(c,mode,user,null));
        for(int i=0;i<3;i++){
            int item=res(c,"id","task"+i);
            JSONArray row=rows.optJSONArray(i);
            view.setViewVisibility(item,row==null?View.GONE:View.VISIBLE);
            if(row==null)continue;
            String hour=row.optString(0,"");
            String label=(hour.isEmpty()?"待定":hour)+"    "+row.optString(1).replace('\n',' ');
            view.setTextViewText(item,"◯    "+label);
            view.setContentDescription(item,"标记完成 "+label);
            view.setOnClickPendingIntent(item,action(c,mode,user,row));
        }
        AppWidgetManager.getInstance(c).updateAppWidget(widgets,view);
    }
    static void show(Context c,int mode,JSONArray rows,String user){
        int[] widgets=ids(c);if(widgets.length==0)return;
        draw(c,widgets,(mode==0?"本地":"云端")+" · "+LocalDate.now().toString().substring(5)+" · 待办 "+rows.length()+" 项",
            "今天没有待办，点 ＋ 新建",mode,rows,user);
    }
    @Override public void onUpdate(Context c,AppWidgetManager manager,int[] widgets){
        paint(c,widgets,"成长工作台   ·   今日计划","点此打开并刷新待办",-1);
    }

    // Only immutable widget PendingIntents can start this private activity.
    public static class Action extends Activity {
        private WebView web;
        private boolean own,started;
        private String user,url;
        private final android.os.Handler handler=new android.os.Handler(android.os.Looper.getMainLooper());
        private final Runnable timeout=()->end("未确认结果，请打开工作台刷新后核对");
        private void end(String text){
            handler.removeCallbacksAndMessages(null);
            if(!isFinishing()&&!isDestroyed()){Toast.makeText(this,text,Toast.LENGTH_LONG).show();finish();}
        }
        @Override protected void onCreate(android.os.Bundle saved){
            super.onCreate(saved);
            user=getIntent().getStringExtra("user");url=getIntent().getStringExtra("url");
            if(saved!=null||user==null||url==null){finish();return;}
            if(getIntent().hasExtra("row")){run("");return;}
            if(getIntent().hasExtra("inbox")){run(getIntent().getStringExtra("taskName"));return;}
            EditText field=new EditText(this);
            field.setSingleLine(true);field.setHint("写一件今天要做的事");
            field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(240)});
            field.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
            AlertDialog dialog=new AlertDialog.Builder(this).setTitle(user.isEmpty()?"本地 · 添加到今天":"云端 · "+user+" · 今天")
                .setView(field).setPositiveButton("添加",null).setNegativeButton("取消",(d,i)->finish())
                .setOnCancelListener(d->finish()).create();
            dialog.show();
            dialog.getButton(-1).setOnClickListener(v->{
                String title=field.getText().toString().trim();
                if(title.isEmpty()){field.setError("请填写任务");return;}
                dialog.dismiss();run(title);
            });
            field.setOnEditorActionListener((v,i,e)->{if(i!=6)return false;dialog.getButton(-1).performClick();return true;});
            field.requestFocus();
            dialog.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        }
        private void run(String title){
            if(started)return;
            started=true;
            String server=getSharedPreferences("MainActivity",0).getString("server",MainActivity.CLOUD);
            if(!(user.isEmpty()?MainActivity.LOCAL:server).equals(url)){end("地址已变化，请刷新组件");return;}
            handler.postDelayed(timeout,14000);
            MainActivity main=MainActivity.current.get();
            if(user.isEmpty()&&main!=null&&!main.isDestroyed()&&main.pages[0]!=null){
                web=main.pages[0];
                if(!url.equals(web.getUrl())){end("请先返回本地计划");return;}
                execute(title);return;
            }
            own=true;
            web=new WebView(this);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.setWebViewClient(new WebViewClient(){
                boolean ready;
                @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                    if(r.isForMainFrame())return new WebResourceResponse("text/html","utf-8",new ByteArrayInputStream("<!doctype html>".getBytes()));
                    return null;
                }
                @Override public void onPageFinished(WebView w,String location){
                    if(!ready&&url.equals(location)){ready=true;execute(title);}
                }
            });
            web.loadUrl(url);
        }
        private void execute(String title){
            if(isFinishing()||isDestroyed())return;
            try(InputStream in=getAssets().open("widget.js")){
                JSONObject args=new JSONObject().put("title",title).put("user",user)
                    .put("id",java.util.UUID.randomUUID().toString()).put("day",getIntent().getStringExtra("day"));
                if(getIntent().hasExtra("inbox"))args.put("inbox",getIntent().getStringExtra("inbox"));
                if(getIntent().hasExtra("inbox")&&getIntent().hasExtra("planDay"))args.put("planDay",getIntent().getStringExtra("planDay"));
                if(getIntent().hasExtra("row"))args.put("row",new JSONArray(getIntent().getStringExtra("row")));
                String code=new java.util.Scanner(in,"UTF-8").useDelimiter("\\A").next();
                String token="w"+java.util.UUID.randomUUID().toString().replace("-","");
                String payload=android.util.Base64.encodeToString(args.toString().getBytes("UTF-8"),android.util.Base64.NO_WRAP);
                String input="JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"+payload+"'),c=>c.charCodeAt(0))))";
                web.evaluateJavascript("(()=>{"+code+"\nwidgetUpdate("+input+").then(r=>window."+token+"=r).catch(e=>window."+token+"=String(e.message))})()",x->poll(token));
            }catch(Exception e){end("请打开工作台检查任务");}
        }
        private void poll(String token){
            if(isFinishing()||isDestroyed())return;
            web.evaluateJavascript("(()=>{let r=window."+token+";delete window."+token+";return r})()",raw->{
                if(isFinishing()||isDestroyed())return;
                if(raw==null||raw.equals("null")){handler.postDelayed(()->poll(token),150);return;}
                try{
                    JSONArray rows=Reminder.sorted(new JSONArray(raw));
                    show(this,user.isEmpty()?0:1,rows,user);
                    try{Reminder.today(this,user.isEmpty()?0:1,rows,user);}catch(Exception ignored){}
                    end(getIntent().hasExtra("row")?"已完成":getIntent().hasExtra("planDay")?"已安排到 "+getIntent().getStringExtra("planDay"):"已添加到今天");
                }catch(Exception e){end(raw.contains("scheduled")?"这份资料已安排在所选日期，保留原任务":raw.contains("expired")?"日期已变化，请点标题刷新":raw.contains("changed")?"任务已变化或同名，请打开工作台核对":"请检查登录、网络或未保存的编辑，刷新后核对");}
            });
        }
        @Override protected void onDestroy(){
            handler.removeCallbacksAndMessages(null);
            if(own&&web!=null)web.destroy();
            super.onDestroy();
        }
    }
}
