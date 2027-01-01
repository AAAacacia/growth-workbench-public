package com.aaaacacia.growthworkbench;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class QuickTime {
    private static final Pattern PREFIX=Pattern.compile(
        "^(今天|明天)? *(凌晨|早上|上午|中午|下午|晚上)? *([0-9]{1,2}|[一二两三四五六七八九十]{1,3})"+
        "(?:[:：]([0-5][0-9])|[点时](半|[0-5]?[0-9]分)?) *[，,、]? *([^0-9分刻到至:： ～~-].*)$");
    static String[] parse(String raw){
        Matcher m=PREFIX.matcher(raw.trim());
        if(!m.matches())return null;
        String n=m.group(3),period=m.group(2);
        int h;
        if(Character.isDigit(n.charAt(0)))h=Integer.parseInt(n);
        else {
            String[] words={"零","一","二","三","四","五","六","七","八","九","十","十一","十二"};
            h=java.util.Arrays.asList(words).indexOf(n.equals("两")?"二":n);
        }
        if(h<0||h>23)return null;
        if(period!=null){
            if(h<1||h>12)return null;
            if(period.equals("中午")){
                if(h>2&&h<11)return null;
                if(h<3)h+=12;
            }else if(period.equals("下午")||period.equals("晚上")){
                if(h==12)return null;
                h+=12;
            }else if(h==12){
                if(!period.equals("凌晨"))return null;
                h=0;
            }
        }
        String minutes=m.group(5);
        int minute=m.group(4)!=null?Integer.parseInt(m.group(4)):
            minutes==null?0:minutes.equals("半")?30:Integer.parseInt(minutes.replace("分",""));
        return new String[]{m.group(1),String.format(Locale.ROOT,"%02d:%02d",h,minute),m.group(6)};
    }
}
