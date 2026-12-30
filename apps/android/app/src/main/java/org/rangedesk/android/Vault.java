package org.rangedesk.android;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;

final class Vault extends SQLiteOpenHelper {
    static final ExecutorService io = Executors.newSingleThreadExecutor();
    private static volatile Vault instance;
    static synchronized Vault get(Context c){
        if(instance==null) instance=new Vault(c.getApplicationContext());
        return instance;
    }
    final Context context;
    final SharedPreferences prefs;
    final File archive;
    private Vault(Context c){
        super(c,"range.db",null,1);
        context=c;
        prefs=c.getSharedPreferences("options",0);
        archive=new File(c.getNoBackupFilesDir(),"statuses");
        archive.mkdirs();
    }
    @Override public void onCreate(SQLiteDatabase db){
        db.execSQL("CREATE TABLE status(id TEXT PRIMARY KEY,name TEXT NOT NULL,mime TEXT NOT NULL,created INTEGER NOT NULL, exported TEXT, expired INTEGER DEFAULT 0)");
        db.execSQL("CREATE TABLE jobs(id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, audio TEXT NOT NULL, page TEXT NOT NULL, quality TEXT NOT NULL, created INTEGER, state TEXT, done INTEGER DEFAULT 0, total INTEGER DEFAULT -1, uri TEXT, message TEXT)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int old,int now){}
    static final class Item{
        String id,name,mime,saved;
        long created;
        File file;
        boolean video(){return mime.startsWith("video/");}
        int days(){return Rules.days(created,System.currentTimeMillis());}
        String countdown(){int d=days(); return d==1?"1 day left":d+" days left";}
    }
    boolean auto(){return prefs.getBoolean("auto",false);}
    boolean permitted(){return Environment.isExternalStorageManager();}
    List<Item> items(boolean saved){
        List<Item> list=new ArrayList<>();
        String sql=saved?"exported IS NOT NULL":"expired=0 AND created>?";
        try(Cursor cur=getReadableDatabase().query("status",null,sql,saved?null:
                new String[]{String.valueOf(System.currentTimeMillis()-Rules.TTL)},null,null,"created DESC")){
            while(cur.moveToNext()){
                Item i=new Item();
                i.id=cur.getString(0); i.name=cur.getString(1); i.mime=cur.getString(2);
                i.created=cur.getLong(3); i.saved=cur.getString(4);
                i.file=new File(archive,i.id);
                if(saved || i.file.isFile()) list.add(i);
            }
        }
        return list;
    }
    static String digest(String text) throws Exception {
        byte[] bytes=MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
        return android.util.Base64.encodeToString(bytes,android.util.Base64.URL_SAFE|android.util.Base64.NO_WRAP|android.util.Base64.NO_PADDING);
    }
    static String mime(File file){
        String name=file.getName().toLowerCase(Locale.ROOT);
        if(name.endsWith(".jpg")||name.endsWith(".jpeg"))return "image/jpeg";
        if(name.endsWith(".webp"))return "image/webp";
        if(name.endsWith(".png"))return "image/png";
        if(name.endsWith(".mp4"))return "video/mp4";
        return null;
    }
    private void capture(File file) throws Exception{
        String type=mime(file);
        if(type==null || !Files.isRegularFile(file.toPath(),LinkOption.NOFOLLOW_LINKS) || file.length()==0)return;
        long bytes=file.length(), modified=file.lastModified();
        String id=digest(file.getAbsolutePath()+"\n"+bytes+"\n"+modified);
        try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM status WHERE id=?",new String[]{id})){
            if(c.moveToFirst())return;
        }
        if(archive.getUsableSpace() < bytes+32L*1024*1024)throw new IOException("Not enough storage");
        File tmp=new File(archive,id+".tmp"), target=new File(archive,id);
        try{
            try(InputStream input=new FileInputStream(file);FileOutputStream output=new FileOutputStream(tmp)){
                copy(input,output);
                output.getFD().sync();
            }
            if(bytes!=tmp.length()||file.lastModified()!=modified||file.length()!=bytes||!auto())return;
            if(!tmp.renameTo(target))throw new IOException("Cannot store status");
            try{
                getWritableDatabase().execSQL("INSERT INTO status(id,name,mime,created) VALUES(?,?,?,?)",
                        new Object[]{id,file.getName(),type,System.currentTimeMillis()});
            }catch(Exception e){target.delete();throw e;}
        } finally{tmp.delete();}
    }
    void clean(){
        long cutoff=System.currentTimeMillis()-Rules.TTL;
        try(Cursor c=getReadableDatabase().rawQuery("SELECT id FROM status WHERE expired=0 AND created<=?",new String[]{Long.toString(cutoff)})){
            while(c.moveToNext()) discard(c.getString(0));
        }
        // Only app-private, unfinished imports are eligible for orphan cleanup.
        File[] files=archive.listFiles();
        if(files!=null)for(File f:files){
            if(f.getName().endsWith(".tmp")){f.delete();continue;}
            try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM status WHERE id=?",new String[]{f.getName()})){
                if(!c.moveToFirst())f.delete();
            }
        }
    }
    boolean discard(String id){
        if(!id.matches("[a-zA-Z0-9_-]{43}"))return false;
        File f=new File(archive,id);
        if(!f.exists() || f.delete()){
            // A fingerprint prevents an old source from being imported for another 30 days.
            getWritableDatabase().execSQL("UPDATE status SET expired=1,name=CASE WHEN exported IS NULL THEN '' ELSE name END WHERE id=?",new Object[]{id});
            return true;
        }
        return false;
    }
    boolean removeExport(Item item){
        if(item.saved==null)return false;
        try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM status WHERE id=? AND exported=?",new String[]{item.id,item.saved})){
            if(!c.moveToFirst())return false;
        }
        if(!deletePublished(item.saved))return false;
        getWritableDatabase().execSQL("UPDATE status SET exported=NULL,name=CASE WHEN expired=1 THEN '' ELSE name END WHERE id=? AND exported=?",
                new Object[]{item.id,item.saved});
        return true;
    }
    boolean deletePublished(String value){
        if(value==null)return false;
        Uri uri=Uri.parse(value);
        if(!"content".equals(uri.getScheme())||!MediaStore.AUTHORITY.equals(uri.getAuthority())||
                uri.getQuery()!=null||uri.getPath()==null||
                !uri.getPath().matches("/external(?:_primary)?/(?:downloads|images/media|video/media)/[0-9]+"))return false;
        ContentResolver resolver=context.getContentResolver();
        if(resolver.delete(uri,null,null)==1)return true;
        // An external file manager may already have removed this item.
        try(Cursor c=resolver.query(uri,new String[]{MediaStore.MediaColumns._ID},null,null,null)){
            return c!=null&&!c.moveToFirst();
        }
    }
    String scan(){
        // Turning off auto-save stops imports only. Each existing item still expires at created + TTL.
        clean();
        if(!auto())return "Auto-save is off";
        if(!permitted())return "Allow file access to check WhatsApp";
        File root=Environment.getExternalStorageDirectory();
        boolean found=false;
        int errors=0;
        for(String path:new String[]{"Android/media/com.whatsapp/WhatsApp/Media/.Statuses",
                "Android/media/com.whatsapp.w4b/WhatsApp Business/Media/.Statuses",
                "WhatsApp/Media/.Statuses","WhatsApp Business/Media/.Statuses"}){
            File dir=new File(root,path);
            try { if(!dir.getCanonicalFile().equals(dir.getAbsoluteFile()))continue; }
            catch(IOException e){continue;}
            File[] files=dir.listFiles();
            if(files==null)continue;
            found=true;
            for(File f:files) {
                if(!auto() || !permitted())break;
                try{capture(f);}catch(Exception e){errors++;}
            }
        }
        if(errors!=0)return "Some files could not be copied. Check free space.";
        return found?"Status check complete":"Open a status in WhatsApp, then refresh here";
    }
    static void copy(InputStream in,OutputStream out)throws IOException{
        byte[] data=new byte[128*1024];int n;
        while((n=in.read(data))!=-1)out.write(data,0,n);
    }
    Uri publish(File source, String name,String mime,boolean gallery) throws IOException{
        ContentResolver cr=context.getContentResolver();
        boolean video=mime.startsWith("video/");
        String folder=gallery?(video?Environment.DIRECTORY_MOVIES:Environment.DIRECTORY_PICTURES):Environment.DIRECTORY_DOWNLOADS;
        Uri table=gallery?(video?MediaStore.Video.Media.EXTERNAL_CONTENT_URI:MediaStore.Images.Media.EXTERNAL_CONTENT_URI):MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        ContentValues v=new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME,Rules.safe(name));
        v.put(MediaStore.MediaColumns.RELATIVE_PATH,folder+"/RangeDesk");
        v.put(MediaStore.MediaColumns.MIME_TYPE,mime);
        v.put(MediaStore.MediaColumns.IS_PENDING,1);
        Uri dest=cr.insert(table,v);
        if(dest==null)throw new IOException("Cannot add to device storage");
        try{
            try(InputStream input=new FileInputStream(source);OutputStream output=cr.openOutputStream(dest,"w")){
                if(output==null)throw new IOException("Cannot write file");
                copy(input,output);
            }
            v.clear();v.put(MediaStore.MediaColumns.IS_PENDING,0);
            if(cr.update(dest,v,null,null)!=1)throw new IOException("Could not publish file");
            return dest;
        }catch(Exception error){
            cr.delete(dest,null,null);throw new IOException("Unable to save the copy",error);
        }
    }
    Uri keep(Item i) throws IOException {
        if(i.days()==0 || !i.file.exists())throw new IOException("This status has expired");
        try(Cursor c=getReadableDatabase().rawQuery("SELECT exported FROM status WHERE id=?",new String[]{i.id})){
            if(c.moveToFirst()&&!c.isNull(0)){
                Uri saved=Uri.parse(c.getString(0));
                try(InputStream existing=context.getContentResolver().openInputStream(saved)){
                    if(existing!=null)return saved;
                }catch(IOException ignored){}
            }
        }
        Uri saved=publish(i.file,"Status-"+i.created+"-"+i.id.substring(0,5)+i.name.substring(i.name.lastIndexOf('.')),i.mime,true);
        getWritableDatabase().execSQL("UPDATE status SET exported=? WHERE id=?",new Object[]{saved.toString(),i.id});
        return saved;
    }
}
