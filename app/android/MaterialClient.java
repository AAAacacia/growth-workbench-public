package com.aaaacacia.growthworkbench;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

/** Same-origin requests only. Credentials and excerpts live only for the request. */
final class MaterialClient {
    static final int LIMIT=1800;
    static String excerpt(String source){
        String s=source.trim();
        if(s.length()<=LIMIT)return s;
        int end=Character.isHighSurrogate(s.charAt(LIMIT-1))?LIMIT-1:LIMIT;
        return s.substring(0,end);
    }
    static String request(String base,String cookie,String account,String body)throws Exception{
        URI origin=new URI(base);
        if(!("http".equals(origin.getScheme())||"https".equals(origin.getScheme()))||
           origin.getHost()==null||origin.getUserInfo()!=null||origin.getQuery()!=null||
           origin.getFragment()!=null||!"/".equals(origin.getRawPath()))throw new IOException();
        if(cookie==null||cookie.isEmpty())throw new SecurityException();
        String endpoint=body==null?"api/me":"api/coach";
        HttpURLConnection c=(HttpURLConnection)origin.resolve(endpoint).toURL().openConnection();
        try{
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(7000);c.setReadTimeout(26000);
            c.setRequestProperty("Cookie",cookie);
            if(body!=null){
                if(account==null||account.isEmpty())throw new SecurityException();
                c.setRequestMethod("POST");c.setDoOutput(true);
                c.setRequestProperty("Origin",base.substring(0,base.length()-1));
                c.setRequestProperty("X-Workbench-Account",account);
                c.setRequestProperty("Content-Type","application/json; charset=utf-8");
                byte[] payload=body.getBytes(StandardCharsets.UTF_8);
                c.setFixedLengthStreamingMode(payload.length);
                try(OutputStream out=c.getOutputStream()){out.write(payload);}
            }
            int code=c.getResponseCode();
            if(code==401||code==403)throw new SecurityException();
            if(code!=200)throw new IOException();
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[1024];int n;
                while((n=in.read(buffer))!=-1){
                    if(out.size()+n>16384)throw new IOException();
                    out.write(buffer,0,n);
                }
                return out.toString("UTF-8");
            }
        }finally{c.disconnect();}
    }
}