package org.rangedesk.android;

import android.content.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.widget.TextView;
import java.io.*;
import java.util.*;

/** A snapshot keeps confirmation and execution scoped to exactly the same files. */
final class BatchActions {
    static final class Entry {
        final String id,uri;
        final Vault.Item status;
        Entry(String id,String uri){this.id=id;this.uri=uri;this.status=null;}
        Entry(Vault.Item item,boolean saved){
            this.id=item.id;this.status=item;this.uri=saved?item.saved:null;
        }
        boolean shareable(){return status!=null||uri!=null;}
    }
    enum Action { SAVE, SHARE, DELETE }
    private final MainActivity screen;
    private final int tab;
    private final ArrayList<Entry> files=new ArrayList<>();

    BatchActions(MainActivity screen){
        this.screen=screen;
        this.tab=screen.tab;
        for(String id:screen.selection.ids){
            Entry item=screen.visibleFiles.get(id);
            if(item!=null)files.add(item);
        }
    }

    void start(Action action){
        if(files.isEmpty())return;
        if(action!=Action.DELETE){run(action);return;}
        int n=files.size();
        String message;
        if(tab==1)message="Only the temporary copies will be removed. WhatsApp originals and saved gallery copies will stay on your device.";
        else if(tab==2)message="This permanently deletes the selected gallery copies. WhatsApp originals and temporary statuses will stay on your device.";
        else{
            int complete=0;
            for(Entry f:files)if(f.uri!=null)complete++;
            message=complete==n?"This permanently deletes the selected files from Downloads and clears their history.":
                complete==0?"This cancels the selected transfers and removes their partial files and saved progress.":
                "This permanently deletes "+complete+" completed "+(complete==1?"file":"files")+" from Downloads and removes "+(n-complete)+" unfinished "+(n-complete==1?"transfer":"transfers")+" with saved progress.";
        }
        screen.modal("trash","Delete "+n+(n==1?" item?":" items?")).text(message)
                .secondary("Cancel").confirm("Delete",()->run(action)).open();
    }

    private void run(Action action){
        String title=switch(action){case SAVE->"Saving to gallery";case SHARE->"Preparing to share";case DELETE->"Deleting items";};
        Modal dialog=screen.modal("busy",title);
        TextView progress=screen.label(screen.getString(R.string.batch_count,0,files.size()),15,Screen.GRAY,false);
        dialog.setCancelable(false);
        dialog.add(progress).open();
        Vault.io.execute(()->{
            LinkedHashSet<String> failed=new LinkedHashSet<>();
            ArrayList<Uri> attachments=new ArrayList<>();
            String mime=null;
            int done=0;
            Vault vault=screen.vault;
            for(Entry entry:files){
                try{
                    switch(action){
                        case SAVE -> vault.keep(entry.status);
                        case DELETE -> {
                            boolean removed=switch(tab){
                                case 0->TransferService.deleteSelected(vault,entry.id,entry.uri);
                                case 1->vault.discard(entry.id);
                                default->vault.removeExport(entry.status);
                            };
                            if(!removed)failed.add(entry.id);
                        }
                        case SHARE -> {
                            Uri uri=tab==1?StatusProvider.uri(screen,entry.id):Uri.parse(entry.uri);
                            ContentResolver resolver=screen.getContentResolver();
                            try(ParcelFileDescriptor file=resolver.openFileDescriptor(uri,"r")){
                                if(file==null)throw new FileNotFoundException();
                            }
                            mime=Selection.combineTypes(mime,resolver.getType(uri));
                            attachments.add(uri);
                        }
                    }
                }catch(Exception error){failed.add(entry.id);}
                int count=++done;
                if(count%10==0||count==files.size())screen.ui.post(()->progress.setText(screen.getString(R.string.batch_count,count,files.size())));
            }
            String type=mime;
            screen.ui.post(()->{
                if(screen.isDestroyed()||screen.isFinishing())return;
                dialog.dismiss();
                if(tab!=screen.tab)return;
                if(action==Action.SHARE){
                    if(!screen.visible)return;
                    if(!failed.isEmpty()){
                        screen.toast("Some files are unavailable. Remove them from the selection and try again.");
                        return;
                    }
                    if(!share(attachments,type))return;
                }else{
                    if(tab!=0)for(Entry entry:files)MainActivity.cache.remove(entry.id+":"+(tab==2||action==Action.SAVE));
                    int n=files.size()-failed.size();
                    String result=n+(n==1?" item":" items")+(action==Action.SAVE?" in gallery":" deleted");
                    screen.toast(result+(failed.isEmpty()?"":" · "+failed.size()+" skipped or unavailable"));
                }
                screen.selection.ids.retainAll(failed);
                screen.refreshSelection();
            });
        });
    }

    private boolean share(ArrayList<Uri> files,String type){
        try{
            boolean single=files.size()==1;
            Intent send=new Intent(single?Intent.ACTION_SEND:Intent.ACTION_SEND_MULTIPLE).setType(type);
            if(single)send.putExtra(Intent.EXTRA_STREAM,files.get(0));
            else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM,files);
            ClipData clip=new ClipData("RangeDesk",new String[]{type},new ClipData.Item(files.get(0)));
            for(int i=1;i<files.size();i++)clip.addItem(new ClipData.Item(files.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            screen.startActivity(Intent.createChooser(send,"Share files"));
            return true;
        }catch(RuntimeException error){
            screen.toast("Unable to share. Try fewer files or another sharing app.");
            return false;
        }
    }
}
