package org.rangedesk.android;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** A chooser grant covers one unexpired archive item, never a directory or a WhatsApp path. */
public final class StatusProvider extends ContentProvider {
    static Uri uri(Context context,String id){
        return new Uri.Builder().scheme("content").authority(context.getPackageName()+".status").appendPath(id).build();
    }
    @Override public boolean onCreate(){return true;}

    private Vault.Item find(Uri address){
        String id=address.getLastPathSegment();
        if(id==null||!id.matches("[a-zA-Z0-9_-]{43}")||!address.equals(uri(getContext(),id)))return null;
        Vault vault=Vault.get(getContext());
        try(Cursor c=vault.getReadableDatabase().rawQuery(
                "SELECT name,mime FROM status WHERE id=? AND expired=0 AND created>?",
                new String[]{id,Long.toString(System.currentTimeMillis()-Rules.TTL)})){
            if(!c.moveToFirst())return null;
            Vault.Item item=new Vault.Item();
            item.file=new File(vault.archive,id);
            item.name=c.getString(0);
            item.mime=c.getString(1);
            return item.file.isFile()?item:null;
        }
    }
    @Override public String getType(Uri address){
        Vault.Item item=find(address);
        return item==null?null:item.mime;
    }
    @Override public Cursor query(Uri address,String[] projection,String selection,String[] args,String order){
        String[] columns=projection!=null?projection:new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor result=new MatrixCursor(columns);
        Vault.Item item=find(address);
        if(item!=null){
            MatrixCursor.RowBuilder row=result.newRow();
            for(String col:columns)row.add(switch(col){
                case OpenableColumns.DISPLAY_NAME -> Rules.safe(item.name);
                case OpenableColumns.SIZE -> item.file.length();
                case "mime_type" -> item.mime;
                default -> null;
            });
        }
        return result;
    }
    @Override public ParcelFileDescriptor openFile(Uri address,String mode)throws FileNotFoundException{
        if(!"r".equals(mode))throw new FileNotFoundException();
        Vault.Item item=find(address);
        if(item==null)throw new FileNotFoundException();
        return ParcelFileDescriptor.open(item.file,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String where,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String where,String[] args){throw new UnsupportedOperationException();}
}
