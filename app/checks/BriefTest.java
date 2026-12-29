package com.aaaacacia.growthworkbench;

import java.util.*;

// Run with StudyIndex.java on a desktop JDK. No accounts or real documents.
public class BriefTest {
    static void check(boolean pass){if(!pass)throw new AssertionError();}
    public static void main(String[] args){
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
        System.out.println("PASS numbered preview, opt-in, dedup, invalid IDs, expiry, collision, revoke");
    }
}
