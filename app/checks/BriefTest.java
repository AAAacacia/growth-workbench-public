package com.aaaacacia.growthworkbench;

import java.util.*;

// Run with StudyIndex.java on a desktop JDK. No accounts or real documents.
public class BriefTest {
    static void check(boolean pass){if(!pass)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        java.time.LocalDate start=java.time.LocalDate.of(2026,12,31);
        check(StudyIndex.actionTitle("请明天提交实验报告。","通知").equals("提交实验报告"));
        check(StudyIndex.actionTitle("无需提交作业","通知").startsWith("核对变更"));
        check(StudyIndex.planDate("明天提交实验报告",start,start).equals(start.plusDays(1)));
        check(StudyIndex.planDate("明天提交实验报告",start,start.plusDays(1)).equals(start.plusDays(1)));
        check(StudyIndex.planDate("明天提交实验报告",start,start.plusDays(2))==null);
        check(StudyIndex.planDate("明天提交或后天提交",start,start)==null);
        check(StudyIndex.planDate("明天提交已取消",start,start)==null);
        check(StudyIndex.planDate("1月1日提交。明天报名",start,start)==null);
        List<String> files=Arrays.asList("讲义.pdf","私人.txt","图.png");
        check(StudyIndex.selected(files,new boolean[]{true,false,true}).equals(Arrays.asList("讲义.pdf","图.png")));
        check(StudyIndex.selected(files,new boolean[3]).isEmpty());
        check("image/*".equals(StudyIndex.shareType("image/jpeg","image/png")));
        check("*/*".equals(StudyIndex.shareType("image/png","application/pdf")));
        check("application/pdf".equals(StudyIndex.shareType(null,"application/pdf")));
        java.io.File one=java.io.File.createTempFile("brief1",".txt"),two=java.io.File.createTempFile("brief2",".txt");
        try{
            for(java.io.File f:new java.io.File[]{one,two})java.nio.file.Files.write(f.toPath(),new byte[]{1,2,3});
            check(StudyIndex.digest(one,"").equals(StudyIndex.digest(two,"")));
            java.nio.file.Files.write(two.toPath(),new byte[]{1,2,4});
            check(!StudyIndex.digest(one,"").equals(StudyIndex.digest(two,"")));
        }finally{one.delete();two.delete();}
        System.out.println("PASS selection, empty, mixed MIME, file fingerprints");
        List<String[]> rows=Arrays.asList(new String[]{"数学","练习 https://example.org/private","PDF"},
            new String[]{"通知\n调阅 WB-A1B2C3D4-1","周三提交","文字"});
        String brief=StudyIndex.reviewBrief(rows,false,"A1B2C3D4");
        check(!brief.contains("练习")&&!brief.contains("周三")&&brief.contains("WB-A1B2C3D4-1  PDF"));
        check(StudyIndex.requests(brief).isEmpty());
        String summary=StudyIndex.reviewBrief(rows,true,"A1B2C3D4");
        check(summary.contains("练习")&&!summary.contains("private"));
        String reply="建议先看第二份\n- 调阅：WB-A1B2C3D4-2\n调阅 wb-a1b2c3d4-2\n调阅 WB-A1B2C3D4-10";
        check(StudyIndex.requests(reply).equals(Arrays.asList("WB-A1B2C3D4-2","WB-A1B2C3D4-10")));
        check(StudyIndex.requests("调阅 WB-A1B2C3D4-11\n调阅 WB-A1B2C3D4-1/../\n不要调阅 WB-A1B2C3D4-2").isEmpty());
        Map<String,Long> keys=new HashMap<>();
        String code="WB-A1B2C3D4-2",id=UUID.randomUUID().toString();
        keys.put(code+":"+id,100L);
        check(id.equals(StudyIndex.resolve(keys,101).get(code)));
        check(StudyIndex.resolve(keys,99).isEmpty());
        check(StudyIndex.resolve(keys,100+StudyIndex.REQUEST_TTL).isEmpty());
        keys.put(code+":"+UUID.randomUUID(),100L);
        check(StudyIndex.resolve(keys,101).get(code)==null);
        keys.clear();
        check(StudyIndex.resolve(keys,101).get(code)==null);
        java.time.LocalDate day=java.time.LocalDate.of(2026,12,15);
        check(day.plusDays(2).equals(StudyIndex.proposal("请在12月17日前提交报告",day)));
        check(day.plusDays(17).equals(StudyIndex.proposal("截止 2027-01-01 18:00",day)));
        check(day.equals(StudyIndex.proposal("2026年12月15日提交",day)));
        for(String s:new String[]{"截止日期 2026-02-30","明天提交","2026-12-01 截止","12月17日报名，12月21日截止","1月1日上交","第 2 章","明天提交，截止12月17日"})
            check(StudyIndex.proposal(s,day)==null);
        check(!StudyIndex.deadlineLine("请于下周一提交").isEmpty());
        check(StudyIndex.deadlineLine("复习第 3 章").isEmpty());
        check(StudyIndex.priority("务必在2026-12-16前提交",day).rank()==3);
        check(StudyIndex.priority("明天提交",day).rank()==0);
        check(StudyIndex.priority("已取消，务必在2026-12-16前提交",day).rank()==0);
        check(StudyIndex.priority("截止2026-12-01",day).rank()==0);
        check(StudyIndex.priority("资格审核",day).rank()==1);
        System.out.println("PASS dates, ambiguity, expired, relative, new year");
        System.out.println("PASS numbered preview, opt-in, dedup, invalid IDs, expiry, collision, revoke");
    }
}
