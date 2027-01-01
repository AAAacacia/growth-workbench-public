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
        return action(c,mode,user,row,false);
    }
    static PendingIntent action(Context c,int mode,String user,JSONArray row,boolean defer){
        Intent intent=new Intent(c,Action.class).setAction(java.util.UUID.randomUUID().toString())
            .putExtra("user",user).putExtra("day",LocalDate.now().toString())
            .putExtra("url",mode==0?MainActivity.LOCAL:c.getSharedPreferences("MainActivity",0).getString("server",MainActivity.CLOUD));
        if(defer)intent.putExtra("defer",true);
        if(row!=null)intent.putExtra("row",row.toString());
        return PendingIntent.getActivity(c,0,intent,PendingIntent.FLAG_IMMUTABLE);
    }
    static PendingIntent browse(Context c,int mode,String user,int offset){
        Intent intent=new Intent(c,Action.class).setAction(java.util.UUID.randomUUID().toString())
            .putExtra("user",user).putExtra("offset",offset)
            .putExtra("url",mode==0?MainActivity.LOCAL:c.getSharedPreferences("MainActivity",0).getString("server",MainActivity.CLOUD));
        return PendingIntent.getActivity(c,0,intent,PendingIntent.FLAG_IMMUTABLE);
    }
    static void paint(Context c,int[] widgets,String title,String lines,int mode){
        draw(c,widgets,title,lines,mode,new JSONArray(),"",0);
    }
    static void draw(Context c,int[] widgets,String title,String lines,int mode,JSONArray rows,String user,int offset){
        RemoteViews view=new RemoteViews(c.getPackageName(),res(c,"layout","today_widget"));
        view.setTextViewText(res(c,"id","heading"),title);
        view.setTextViewText(res(c,"id","lines"),lines);
        view.setViewVisibility(res(c,"id","lines"),rows.length()==0?View.VISIBLE:View.GONE);
        view.setOnClickPendingIntent(res(c,"id","card"),open(c,mode));
        int plus=res(c,"id","quick_add");
        view.setViewVisibility(plus,mode<0?View.GONE:View.VISIBLE);
        if(mode>=0)view.setOnClickPendingIntent(plus,action(c,mode,user,null));
        int more=res(c,"id","more"),refresh=res(c,"id","refresh");
        view.setViewVisibility(refresh,mode<0?View.GONE:View.VISIBLE);
        if(mode>=0)view.setOnClickPendingIntent(refresh,browse(c,mode,user,0));
        view.setViewVisibility(more,rows.length()>3?View.VISIBLE:View.GONE);
        if(rows.length()>3){
            int next=offset+3<rows.length()?offset+3:0;
            view.setTextViewText(more,(offset/3+1)+"/"+((rows.length()+2)/3)+" ›");
            view.setContentDescription(more,next==0?"回到第一页":"下一页待办");
            view.setOnClickPendingIntent(more,browse(c,mode,user,next));
        }
        for(int i=0;i<3;i++){
            int item=res(c,"id","task"+i);
            JSONArray row=rows.optJSONArray(offset+i);
            int tick=res(c,"id","tick"+i);
            view.setViewVisibility(res(c,"id","row"+i),row==null?View.GONE:View.VISIBLE);
            view.setViewVisibility(item,row==null?View.GONE:View.VISIBLE);
            if(row==null)continue;
            String hour=row.optString(0,"");
            String label=(hour.isEmpty()?"待定":hour)+"    "+row.optString(1).replace('\n',' ');
            int stamp=res(c,"id","time"+i),move=res(c,"id","defer"+i);
            view.setTextViewText(stamp,hour.isEmpty()?"全天":hour);
            view.setTextColor(stamp,hour.isEmpty()?0xffbdccda:0xffffd18a);
            view.setTextViewText(item,row.optString(1).replace('\n',' '));
            view.setContentDescription(move,"移到明天 "+label);
            view.setOnClickPendingIntent(move,action(c,mode,user,row,true));
            view.setOnClickPendingIntent(item,open(c,mode));
            view.setContentDescription(tick,"标记完成 "+label);
            view.setOnClickPendingIntent(tick,action(c,mode,user,row));
        }
        AppWidgetManager.getInstance(c).updateAppWidget(widgets,view);
    }
    static void show(Context c,int mode,JSONArray rows,String user){
        show(c,mode,rows,user,0);
    }
    static void show(Context c,int mode,JSONArray rows,String user,int offset){
        int[] widgets=ids(c);if(widgets.length==0)return;
        draw(c,widgets,(mode==0?"本地":"云端")+" "+LocalDate.now().toString().substring(5)+" · "+rows.length()+"项",
            "今天没有待办，点 ＋ 新建",mode,rows,user,offset>=rows.length()?0:offset);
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
            if(getIntent().hasExtra("offset")){
                getIntent().putExtra("day",LocalDate.now().toString());run("");return;
            }
            if(getIntent().getBooleanExtra("defer",false)){
                try{
                    String title=new JSONArray(getIntent().getStringExtra("row")).getString(1);
                    new AlertDialog.Builder(this,android.R.style.Theme_Material_Light_Dialog_Alert)
                        .setTitle("移到明天？").setMessage(title+"\n\n"+(user.isEmpty()?"保留原时间与步骤。":"只改计划日期，保留截止日。"))
                        .setPositiveButton("移到明天",(d,i)->run("")).setNegativeButton("取消",(d,i)->finish())
                        .setOnCancelListener(d->finish()).show();
                }catch(Exception e){end("请刷新桌面待办");}
                return;
            }
            if(getIntent().hasExtra("row")){run("");return;}
            if(getIntent().hasExtra("inbox")){run(getIntent().getStringExtra("taskName"));return;}
            showComposer();
        }
        private String hour="";
        private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
        private android.graphics.drawable.GradientDrawable surface(int color,int radius){
            android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();
            shape.setColor(color);shape.setCornerRadius(dp(radius));return shape;
        }
        private TextView label(Context c,String text,int size,int color){
            TextView view=new TextView(c);
            view.setText(text);view.setTextSize(size);view.setTextColor(color);
            view.setTypeface(android.graphics.Typeface.create("sans-serif-medium",0));
            return view;
        }
        private Button button(Context c,String name,int fg,int bg){
            Button b=new Button(c);
            b.setAllCaps(false);b.setText(name);b.setTextSize(14);b.setTextColor(fg);
            b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(46));b.setMinimumHeight(dp(46));
            b.setPadding(dp(6),0,dp(6),0);
            b.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x308596ae),surface(bg,14),null));
            b.setStateListAnimator(null);
            return b;
        }
        private void part(LinearLayout row,View v,float weight){
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,weight);
            if(row.getChildCount()>0)lp.leftMargin=dp(6);
            row.addView(v,lp);
        }
        private void showComposer(){
            boolean dark=(getResources().getConfiguration().uiMode&48)==32;
            int theme=dark?android.R.style.Theme_Material_Dialog_NoActionBar:android.R.style.Theme_Material_Light_Dialog_NoActionBar;
            int paper=dark?0xff142337:0xfffbfcff,ink=dark?0xfff1f6ff:0xff152943,
                soft=dark?0xff20344b:0xffedf2f8,muted=dark?0xffb6c7dd:0xff536782,
                green=dark?0xff6ae3c4:0xff006856,amber=dark?0xffffce80:0xff93520a;
            Dialog sheet=new Dialog(this,theme);
            Context c=sheet.getContext();
            LinearLayout box=new LinearLayout(c);box.setOrientation(LinearLayout.VERTICAL);
            box.setPadding(dp(20),dp(18),dp(20),dp(18));box.setBackground(surface(paper,24));
            LinearLayout heading=new LinearLayout(c);heading.setGravity(android.view.Gravity.CENTER_VERTICAL);
            part(heading,label(c,"新建任务",21,ink),1);
            TextView account=label(c,user.isEmpty()?"本地":"云端 · "+user,13,green);
            account.setSingleLine();account.setEllipsize(android.text.TextUtils.TruncateAt.END);
            account.setGravity(android.view.Gravity.END);part(heading,account,1);
            box.addView(heading);
            EditText field=new EditText(c);
            field.setSingleLine(true);field.setHint("要做什么？");field.setTextSize(16);
            field.setTextColor(ink);field.setHintTextColor(muted);field.setBackground(surface(soft,14));
            field.setPadding(dp(14),dp(14),dp(14),dp(14));
            field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(240)});
            field.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
            LinearLayout.LayoutParams fp=new LinearLayout.LayoutParams(-1,-2);
            fp.setMargins(0,dp(16),0,dp(10));box.addView(field,fp);
            LinearLayout options=new LinearLayout(c);
            Button today=button(c,"今天",ink,soft),tomorrow=button(c,"明天",ink,soft);
            String hint=user.isEmpty()?"设时间":"设截止时间";
            Button clock=button(c,hint,amber,soft),clear=button(c,"×",muted,soft);
            clear.setContentDescription("清除时间");clear.setVisibility(View.GONE);
            part(options,today,1);part(options,tomorrow,1);part(options,clock,1.7f);part(options,clear,.8f);
            box.addView(options);
            LocalDate base=LocalDate.now();
            Runnable refresh=()->{
                for(Button b:new Button[]{today,tomorrow}){
                    boolean active=b.isSelected();
                    b.setTextColor(active?paper:ink);
                    b.setBackground(surface(active?green:soft,14));
                }
            };
            today.setSelected(true);refresh.run();
            View.OnClickListener choose=v->{today.setSelected(v==today);tomorrow.setSelected(v==tomorrow);refresh.run();};
            today.setOnClickListener(choose);tomorrow.setOnClickListener(choose);
            clock.setOnClickListener(v->{
                java.time.LocalTime t=hour.isEmpty()?java.time.LocalTime.now().plusMinutes(30):java.time.LocalTime.parse(hour);
                new TimePickerDialog(this,theme,(picker,h,m)->{
                    hour=String.format(java.util.Locale.ROOT,"%02d:%02d",h,m);
                    clock.setText(hour);clear.setVisibility(View.VISIBLE);
                },t.getHour(),t.getMinute(),true).show();
            });
            clear.setOnClickListener(v->{hour="";clock.setText(hint);clear.setVisibility(View.GONE);});
            Button suggestion=button(c,"",green,paper);
            suggestion.setVisibility(View.GONE);box.addView(suggestion);
            field.addTextChangedListener(new android.text.TextWatcher(){
                public void beforeTextChanged(CharSequence s,int a,int b,int d){}
                public void onTextChanged(CharSequence s,int a,int b,int d){}
                public void afterTextChanged(android.text.Editable s){
                    String[] proposal=QuickTime.parse(s.toString());
                    suggestion.setVisibility(proposal==null?View.GONE:View.VISIBLE);
                    if(proposal!=null)suggestion.setText("使用 "+(proposal[0]==null?"":proposal[0]+" ")+proposal[1]+"  ↗");
                }
            });
            suggestion.setOnClickListener(v->{
                String[] proposal=QuickTime.parse(field.getText().toString());
                if(proposal==null)return;
                if(proposal[0]!=null)choose.onClick("明天".equals(proposal[0])?tomorrow:today);
                hour=proposal[1];clock.setText(hour);clear.setVisibility(View.VISIBLE);
                field.setText(proposal[2]);field.setSelection(field.length());
            });
            LinearLayout actions=new LinearLayout(c);actions.setPadding(0,dp(18),0,0);
            Button cancel=button(c,"取消",muted,paper),add=button(c,"添加任务",paper,green);
            part(actions,cancel,1);part(actions,add,2);box.addView(actions);
            ScrollView scroller=new ScrollView(c);scroller.addView(box);
            sheet.setContentView(scroller);sheet.setOnCancelListener(d->finish());
            cancel.setOnClickListener(v->sheet.cancel());
            add.setOnClickListener(v->{
                String title=field.getText().toString().trim();
                if(title.isEmpty()){field.setError("请填写任务");return;}
                LocalDate plan=tomorrow.isSelected()?base.plusDays(1):base;
                if(!hour.isEmpty()&&!plan.atTime(java.time.LocalTime.parse(hour)).isAfter(java.time.LocalDateTime.now())){
                    field.setError("时间已过，请换个时间或选明天");return;
                }
                getIntent().putExtra("day",base.toString()).putExtra("planDay",plan.toString());
                sheet.dismiss();run(title);
            });
            field.setOnEditorActionListener((v,i,e)->{if(i!=6)return false;add.performClick();return true;});
            android.view.Window w=sheet.getWindow();
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0));
            w.setGravity(android.view.Gravity.BOTTOM);w.setDimAmount(.36f);
            w.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|
                android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            field.requestFocus();sheet.show();
            w.setLayout(Math.min(dp(460),getResources().getDisplayMetrics().widthPixels-dp(20)),-2);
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
                if(getIntent().hasExtra("offset"))args.put("readOnly",true);
                if(getIntent().hasExtra("inbox"))args.put("inbox",getIntent().getStringExtra("inbox"));
                if(getIntent().getBooleanExtra("defer",false))args.put("defer",true);
                if(!hour.isEmpty())args.put("hour",hour);
                if(getIntent().hasExtra("planDay"))args.put("planDay",getIntent().getStringExtra("planDay"));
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
                    show(this,user.isEmpty()?0:1,rows,user,getIntent().getIntExtra("offset",0));
                    if(getIntent().hasExtra("offset")){finish();return;}
                    if(getIntent().hasExtra("inbox"))Inbox.processed(this,getIntent().getStringExtra("inbox"));
                    try{Reminder.today(this,user.isEmpty()?0:1,rows,user);}catch(Exception ignored){}
                    end(getIntent().getBooleanExtra("defer",false)?"已移到明天":getIntent().hasExtra("row")?"已完成":getIntent().hasExtra("planDay")?"已安排到 "+getIntent().getStringExtra("planDay"):"已添加到今天");
                }catch(Exception e){end(raw.contains("fixed")?"有固定时段或截止日期不晚于今天，请进入任务详情调整":raw.contains("scheduled")?"这份资料已安排在所选日期，保留原任务":raw.contains("expired")?"日期已变化，请点标题刷新":raw.contains("changed")?"任务已变化或同名，请打开工作台核对":"请检查登录、网络或未保存的编辑，刷新后核对");}
            });
        }
        @Override protected void onDestroy(){
            handler.removeCallbacksAndMessages(null);
            if(own&&web!=null)web.destroy();
            super.onDestroy();
        }
    }
}
