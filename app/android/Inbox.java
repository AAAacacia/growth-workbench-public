package com.aaaacacia.growthworkbench;

import android.app.*;
import android.content.*;
import android.database.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.time.*;
import java.util.*;
import java.util.regex.*;
import org.json.*;

public class Inbox extends Activity {
    static final String AUTH="com.aaaacacia.growthworkbench.inbox";
    static final long LIMIT=32L*1024*1024;
    static final Map<String,String> types=new LinkedHashMap<>();
    static {
        types.put("pdf","application/pdf");
        types.put("doc","application/msword");
        types.put("docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        types.put("png","image/png");types.put("jpg","image/jpeg");types.put("jpeg","image/jpeg");
        types.put("webp","image/webp");types.put("gif","image/gif");types.put("heic","image/heic");
        types.put("txt","text/plain");
    }
    static SharedPreferences records(Context c){return c.getSharedPreferences("inbox-v1",0);}
    static File file(Context c,String id){
        if(id==null||!id.matches("[0-9a-f-]{36}"))throw new IllegalArgumentException();
        return new File(c.getFilesDir(),"item-"+id);
    }
    static JSONObject get(Context c,String id){
        try{return new JSONObject(records(c).getString(id,""));}catch(Exception e){return null;}
    }
    private LinearLayout list;
    private boolean importing;
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private void tip(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private TextView line(LinearLayout parent,String s,int size,int color,boolean bold){
        TextView v=new TextView(this);v.setText(s);v.setTextSize(size);v.setTextColor(color);
        if(bold)v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setPadding(dp(14),dp(9),dp(14),dp(9));v.setLineSpacing(dp(3),1);
        parent.addView(v,new LinearLayout.LayoutParams(-1,-2));return v;
    }
    private void card(TextView v,int color){
        GradientDrawable bg=new GradientDrawable();bg.setColor(color);bg.setCornerRadius(dp(16));
        v.setBackground(bg);v.setMinHeight(dp(50));v.setGravity(Gravity.CENTER_VERTICAL);
        ((LinearLayout.LayoutParams)v.getLayoutParams()).topMargin=dp(10);
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().setStatusBarColor(0xff132e46);
        Intent in=getIntent();
        if(Intent.ACTION_SEND.equals(in.getAction())){
            if(saved!=null){finish();return;}
            importing=true;
            try{
                Uri stream=in.getParcelableExtra(Intent.EXTRA_STREAM);
                ClipData clip=in.getClipData();
                if(stream==null&&clip!=null&&clip.getItemCount()==1)stream=clip.getItemAt(0).getUri();
                CharSequence body=in.getCharSequenceExtra(Intent.EXTRA_TEXT);
                String text=body==null?"":body.toString().trim();
                if(stream!=null&&("http".equals(stream.getScheme())||"https".equals(stream.getScheme()))){
                    text=(text+"\n"+stream).trim();stream=null;
                }
                receive(stream,text,in.getStringExtra(Intent.EXTRA_SUBJECT));
            }catch(Exception e){fail();}
            return;
        }
        if(!"inbox".equals(in.getAction())){finish();return;}
        ScrollView scroll=new ScrollView(this);scroll.setBackgroundColor(0xfff1f6f8);
        LinearLayout box=new LinearLayout(this);box.setOrientation(1);box.setPadding(dp(16),dp(22),dp(16),dp(32));
        scroll.addView(box);setContentView(scroll);
        if(Build.VERSION.SDK_INT>=35)scroll.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets a=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(a.left,a.top,a.right,a.bottom);return i;
        });
        line(box,"‹  返回工作台",15,0xff086754,true).setOnClickListener(v->finish());
        line(box,"随手收集",29,0xff132e46,true);
        line(box,"仅在这台手机保存。可从其他应用分享，也可导入单个文件。",14,0xff506579,false);
        TextView pick=line(box,"＋  导入文件     ·     每份最多 32 MB",16,Color.WHITE,true);
        card(pick,0xff126052);
        pick.setOnClickListener(v->{try{
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_MIME_TYPES,types.values().toArray(new String[0])),7);
        }catch(ActivityNotFoundException e){tip("未找到文件选择器");}});
        list=new LinearLayout(this);list.setOrientation(1);box.addView(list);refresh();
        String id=in.getStringExtra("item");
        if(saved==null&&id!=null)detail(id);
    }
    void refresh(){
        if(list==null)return;
        list.removeAllViews();
        List<String> keys=new ArrayList<>(records(this).getAll().keySet());
        keys.sort((a,b)->Long.compare(stamp(b),stamp(a)));
        line(list,"最近收集   ·   "+keys.size(),14,0xff486376,true);
        if(keys.isEmpty())line(list,"在浏览器里点「分享 → 成长工作台」，试着收藏第一篇文章。",16,0xff132e46,false);
        for(String id:keys){
            JSONObject item=get(this,id);if(item==null)continue;
            String date=Instant.ofEpochMilli(item.optLong("time")).atZone(ZoneId.systemDefault()).toLocalDate().toString();
            TextView v=line(list,item.optString("name")+"\n"+item.optString("kind")+"   ·   "+date,16,0xff132e46,true);
            card(v,Color.WHITE);v.setOnClickListener(w->detail(id));
        }
    }
    long stamp(String id){JSONObject o=get(this,id);return o==null?0:o.optLong("time");}
    @Override protected void onActivityResult(int code,int result,Intent in){
        super.onActivityResult(code,result,in);
        if(code==7&&result==RESULT_OK&&in!=null)receive(in.getData(),"",null);
    }
    void fail(){tip("无法读取这份资料。请尝试从文件管理器导入 PDF、Word、TXT 或常见图片，单份不超过 32 MB。");if(importing)finish();}
    void receive(Uri uri,String text,String subject){
        if(text.length()>20000){tip("文字超过两万字，请改用文件导入");if(importing)finish();return;}
        if(uri==null){
            if(text.isEmpty()){fail();return;}
            preview(null,text,subject==null||subject.trim().isEmpty()?text.split("\n",2)[0]:subject,"","",0);return;
        }
        if(!"content".equals(uri.getScheme())||AUTH.equals(uri.getAuthority())
            ||checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)!=0){fail();return;}
        new Thread(()->{
            try{
                String name="";long size=-1;
                try(Cursor cur=getContentResolver().query(uri,new String[]{"_display_name","_size"},null,null,null)){
                    if(cur!=null&&cur.moveToFirst()){
                        name=cur.getString(0);if(!cur.isNull(1))size=cur.getLong(1);
                    }
                }
                if(size>LIMIT)throw new IOException();
                String mime=getContentResolver().getType(uri);
                if(name==null)name="";
                name=name.replaceAll("[\\p{Cntrl}/\\\\\u202a-\u202e\u2066-\u2069]","").trim();
                String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                if(!types.containsKey(ext)||!types.get(ext).equals(mime)){
                    if(types.containsValue(mime)){
                        for(String e:types.keySet())if(types.get(e).equals(mime)){ext=e;break;}
                    }else if(!types.containsKey(ext)||mime!=null&&!mime.equals("application/octet-stream"))throw new IOException();
                }
                final String suffix=ext,original=name.isEmpty()?"文件."+ext:name;
                final long bytes=size;
                runOnUiThread(()->preview(uri,text,original,suffix,original,bytes));
            }catch(Exception e){runOnUiThread(this::fail);}
        }).start();
    }
    static List<String> links(String text){
        ArrayList<String> result=new ArrayList<>();
        Matcher m=Pattern.compile("https?://[^\\s<>\"，。！？；、）】]+",Pattern.CASE_INSENSITIVE).matcher(text);
        while(m.find()&&result.size()<10){
            String url=m.group().replaceAll("[.,;!?)]+$","");
            Uri u=Uri.parse(url);
            if(u.getHost()!=null&&u.getUserInfo()==null&&!result.contains(url))result.add(url);
        }
        return result;
    }
    void preview(Uri src,String text,String title,String ext,String original,long bytes){
        if(isFinishing()||isDestroyed())return;
        String kind=src!=null?ext.toUpperCase(Locale.ROOT):links(text).isEmpty()?"文字":"网页";
        LinearLayout box=new LinearLayout(this);box.setOrientation(1);box.setPadding(dp(16),dp(8),dp(16),dp(8));
        EditText name=new EditText(this);name.setSingleLine();name.setHint("给资料起个名字");
        name.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(120)});
        name.setText(title.trim());name.setSelection(0);box.addView(name);
        line(box,kind+(bytes>0?"  ·  "+android.text.format.Formatter.formatFileSize(this,bytes):"")+"  ·  只存本机",14,0xff08715d,true);
        if(!text.isEmpty())line(box,text,15,0xff233b52,false).setMaxLines(6);
        line(box,"卸载会清除原件，任务备份不含资料。",13,0xff526477,false);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("收进工作台").setView(box)
            .setPositiveButton("保存",null).setNeutralButton("存并安排今天",null)
            .setNegativeButton("取消",(d,i)->{if(importing)finish();}).setOnCancelListener(d->{if(importing)finish();}).create();
        dialog.show();
        for(int which:new int[]{-1,-3})dialog.getButton(which).setOnClickListener(v->{
            String label=name.getText().toString().trim();if(label.isEmpty()){name.setError("请填写名称");return;}
            dialog.setCancelable(false);
            for(int b:new int[]{-1,-2,-3})dialog.getButton(b).setEnabled(false);
            dialog.setTitle("正在保存…");
            new Thread(()->{
                String id=UUID.randomUUID().toString();File target=file(this,id);
                try{
                    if(src!=null)copy(src,target);
                    JSONObject o=new JSONObject().put("name",label).put("kind",kind).put("text",text)
                        .put("time",System.currentTimeMillis()).put("ext",ext).put("original",original);
                    if(!records(this).edit().putString(id,o.toString()).commit())throw new IOException();
                    runOnUiThread(()->{
                        if(isDestroyed())return;
                        dialog.dismiss();refresh();tip("已保存到随手收集");
                        if(which==-3)task(id,label);
                        if(importing)finish();
                    });
                }catch(Exception e){target.delete();runOnUiThread(()->{if(!isDestroyed()){dialog.dismiss();fail();}});}
            }).start();
        });
    }
    void copy(Uri src,File dest)throws IOException{
        try(InputStream in=getContentResolver().openInputStream(src);OutputStream out=new FileOutputStream(dest)){
            byte[] block=new byte[32768];int n;long count=0;
            while((n=in.read(block))!=-1){
                if((count+=n)>LIMIT)throw new IOException();
                out.write(block,0,n);
            }
            if(count==0)throw new IOException();
        }
    }
    void task(String id,String name){
        startActivity(new Intent(this,TodayWidget.Action.class).putExtra("user","").putExtra("url",MainActivity.LOCAL)
            .putExtra("day",LocalDate.now().toString()).putExtra("inbox",id).putExtra("taskName",name));
    }

    void detail(String id){
        JSONObject o=get(this,id);
        if(o==null){tip("找不到资料，可能已从本机删除");return;}
        String name=o.optString("name"),text=o.optString("text"),ext=o.optString("ext");
        ScrollView scroll=new ScrollView(this);LinearLayout box=new LinearLayout(this);box.setOrientation(1);scroll.addView(box);
        box.setPadding(dp(14),0,dp(14),0);
        if(!ext.isEmpty()){
            TextView open=line(box,"打开 "+ext.toUpperCase(Locale.ROOT)+"   ›",16,Color.WHITE,true);card(open,0xff126052);
            open.setOnClickListener(v->{
                Uri uri=Uri.parse("content://"+AUTH+"/"+id);
                try{startActivity(Intent.createChooser(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,types.get(ext))
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),"选择查看应用"));}
                catch(Exception e){tip("请安装支持此文件的查看应用");}
            });
        }
        if(!text.isEmpty())line(box,text,16,0xff132e46,false).setTextIsSelectable(true);
        for(String url:links(text)){
            TextView link=line(box,"打开 "+Uri.parse(url).getHost()+"   ↗",15,0xff126052,true);card(link,0xffe0f4ef);
            link.setOnClickListener(v->{try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));}
                catch(Exception e){tip("无法打开链接");}});
        }
        new AlertDialog.Builder(this).setTitle(name).setView(scroll).setPositiveButton("安排今天",(d,i)->task(id,name))
            .setNegativeButton("返回",null).setNeutralButton("删除",(d,i)->new AlertDialog.Builder(this)
                .setMessage("删除本机收集的副本？已有任务将保留，但无法再查看此资料。")
                .setNegativeButton("取消",null).setPositiveButton("删除",(a,b)->{
                    File f=file(this,id);if(f.exists()&&!f.delete()){tip("删除失败");return;}
                    records(this).edit().remove(id).apply();refresh();
                }).show()).show();
    }
    public static class Share extends Inbox {
        @Override public void onCreate(Bundle saved){
            if(!Intent.ACTION_SEND.equals(getIntent().getAction()))setIntent(new Intent());
            super.onCreate(saved);
        }
    }
    // Only the selected viewer receives a temporary read grant to one private copy.
    public static class Reader extends ContentProvider {
        public boolean onCreate(){return true;}
        private String key(Uri u){
            String id=u.getLastPathSegment();
            if(!AUTH.equals(u.getAuthority())||id==null||!id.matches("[0-9a-f-]{36}")||!("/"+id).equals(u.getPath()))throw new SecurityException();
            return id;
        }
        public String getType(Uri u){
            JSONObject o=get(getContext(),key(u));return o==null?null:types.get(o.optString("ext"));
        }
        public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{
            if(!"r".equals(mode)||getType(u)==null)throw new FileNotFoundException();
            return ParcelFileDescriptor.open(file(getContext(),key(u)),ParcelFileDescriptor.MODE_READ_ONLY);
        }
        public Cursor query(Uri u,String[] fields,String s,String[] args,String order){
            String id=key(u);JSONObject o=get(getContext(),id);
            if(fields==null)fields=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
            MatrixCursor c=new MatrixCursor(fields);
            if(o==null)return c;
            MatrixCursor.RowBuilder row=c.newRow();
            for(String field:fields){
                if(OpenableColumns.DISPLAY_NAME.equals(field))row.add("workbench-"+id.substring(0,8)+"."+o.optString("ext"));
                else if(OpenableColumns.SIZE.equals(field))row.add(file(getContext(),id).length());
                else row.add(null);
            }
            return c;
        }
        public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
        public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
        public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    }
}
