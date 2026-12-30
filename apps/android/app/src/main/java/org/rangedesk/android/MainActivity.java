package org.rangedesk.android;


import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.text.TextUtils;
import android.text.InputType;
import android.util.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public class MainActivity extends Screen {
    Vault vault;
    LinearLayout root,body,downloads;
    final Selection selection=new Selection();
    final LinkedHashMap<String,BatchActions.Entry> visibleFiles=new LinkedHashMap<>();
    LinearLayout normalHeader,selectionHeader,nav,selectionActions,downloadActions,share;
    TextView selectionCount,allButton;
    boolean holdingRow;
    Object selectionBack;
    final Handler ui=new Handler(Looper.getMainLooper());
    int tab,filter;
    boolean visible,asking,scanning;
    List<Vault.Item> items=new ArrayList<>();
    GridView grid;
    Dialog preview;
    long cutoff;
    final static ExecutorService images=Executors.newFixedThreadPool(2);
    final static LruCache<String,Bitmap> cache=new LruCache<>(18*1024*1024){
        @Override protected int sizeOf(String k,Bitmap b){return b.getAllocationByteCount();}
    };
    final Runnable tick=new Runnable(){
        int seconds=0;
        public void run(){
            if(!visible)return;
            if(tab==0)drawJobs();
            if(preview!=null&&preview.isShowing()&&cutoff>0&&System.currentTimeMillis()>=cutoff)preview.dismiss();
            if(++seconds%15==0&&(tab==1||tab==2))loadItems();
            ui.postDelayed(this,tab==0&&TransferService.running!=null?180:1000);
        }
    };
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        vault=Vault.get(this);StatusJob.schedule(this);
        if(b!=null){
            tab=b.getInt("tab");asking=b.getBoolean("asking");filter=b.getInt("filter");
            if(b.getStringArrayList("selection")!=null)selection.ids.addAll(b.getStringArrayList("selection"));
        }
        if(TransferService.init(vault))TransferService.start(this);
        root=stack(false);mount(root);render();
        if(b==null)receive(getIntent());
    }
    @Override protected void onSaveInstanceState(Bundle b){
        super.onSaveInstanceState(b);b.putInt("tab",tab);b.putBoolean("asking",asking);b.putInt("filter",filter);
        if(selection.ids.size()<=1000)b.putStringArrayList("selection",new ArrayList<>(selection.ids));
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);receive(intent);}
    void receive(Intent i){
        if(Intent.ACTION_SEND.equals(i.getAction())){
            String text=i.getStringExtra(Intent.EXTRA_TEXT);
            if(text!=null)root.post(()->{show(0);add(text);});
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==7&&result==RESULT_OK&&data!=null){
            String media=data.getStringExtra("media");
            List<String> streams=data.getStringArrayListExtra("streams");
            if(streams!=null&&!streams.isEmpty())pickStream(streams);
            else if(media!=null&&Rules.web(media))queue(new Media.Choice(media));
            else add(data.getStringExtra("link"),data.getStringExtra("file"),data.getLongExtra("length",-1));
        }
    }
    @Override public void onResume(){
        super.onResume();visible=true;
        if(asking){
            asking=false;
            if(vault.permitted())vault.prefs.edit().putBoolean("auto",true).apply();
            else toast("All files access is off. You can still download files.");
        }
        if(!vault.permitted()&&vault.auto())vault.prefs.edit().putBoolean("auto",false).apply();
        if(tab!=0)render();
        scan(false);tick.run();
    }
    @Override public void onPause(){super.onPause();visible=false;ui.removeCallbacks(tick);}
    @Override protected void onDestroy(){if(preview!=null)preview.dismiss();super.onDestroy();}
    void show(int t){selection.ids.clear();tab=t;filter=0;render();}
    // Android 11–12 call this method. API 33+ registers a predictive callback in updateSelection().
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed(){
        if(selection.active())cancelSelection();else super.onBackPressed();
    }
    void cancelSelection(){selection.ids.clear();refreshSelection();}
    void toggleSelection(String id){
        selection.toggle(id);refreshSelection();
    }
    void refreshSelection(){
        if(tab==0){lastRender="";drawJobs();}
        else if(tab==1||tab==2)loadItems();
    }
    LinearLayout batchButton(String glyph,String name,int color,BatchActions.Action action){
        LinearLayout button=stack(false);button.setGravity(Gravity.CENTER);pad(button,1,7);
        button.addView(icon(glyph,color,null,null),box(26,26,0));gap(button,4);
        TextView caption=label(name,13,color,true);caption.setGravity(Gravity.CENTER);button.addView(caption);
        button.setOnClickListener(v->new BatchActions(this).start(action));
        return button;
    }
    void selectionControls(){
        selectionHeader=stack(true);
        selectionHeader.addView(icon("close",INK,"Cancel selection",v->cancelSelection()));
        gap(selectionHeader,6);selectionCount=label("",21,INK,true);grow(selectionHeader,selectionCount);
        selectionCount.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        allButton=label("Select all",15,BLUE,true);pad(allButton,12,10);allButton.setBackground(round(SKY,22,0));
        allButton.setOnClickListener(v->{
            if(selection.ids.size()==visibleFiles.size())selection.ids.clear();
            else selection.selectAll(visibleFiles.keySet());
            refreshSelection();
        });
        selectionHeader.addView(allButton);selectionHeader.setVisibility(View.GONE);
        body.addView(selectionHeader);
        selectionActions=stack(true);pad(selectionActions,8,6);
        if(tab==1)grow(selectionActions,batchButton("down","Save to gallery",BLUE,BatchActions.Action.SAVE));
        share=batchButton("share","Share",BLUE,BatchActions.Action.SHARE);grow(selectionActions,share);
        grow(selectionActions,batchButton("trash","Delete",0xffba3040,BatchActions.Action.DELETE));
    }
    void updateSelection(){
        selection.retain(visibleFiles.keySet());
        boolean active=selection.active();
        if(Build.VERSION.SDK_INT>=33){
            if(active&&selectionBack==null){
                android.window.OnBackInvokedCallback callback=this::cancelSelection;
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,callback);
                selectionBack=callback;
            }else if(!active&&selectionBack!=null){
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback)selectionBack);
                selectionBack=null;
            }
        }
        normalHeader.setVisibility(active?View.GONE:View.VISIBLE);
        selectionHeader.setVisibility(active?View.VISIBLE:View.GONE);
        selectionActions.setVisibility(active?View.VISIBLE:View.GONE);
        nav.setVisibility(active?View.GONE:View.VISIBLE);
        if(downloadActions!=null)downloadActions.setVisibility(active?View.GONE:View.VISIBLE);
        if(!active)return;
        String title=selection.ids.size()+" selected";
        if(!title.contentEquals(selectionCount.getText()))selectionCount.setText(title);
        allButton.setText(selection.ids.size()==visibleFiles.size()?"Clear all":"Select all");
        boolean canShare=true;
        for(String id:selection.ids)if(!visibleFiles.get(id).shareable()){canShare=false;break;}
        share.setEnabled(canShare);share.setAlpha(canShare?1f:.38f);
        share.setContentDescription(canShare?"Share":"Share requires completed downloads");
    }
    void render(){
        root.removeAllViews();body=stack(false);body.setGravity(Gravity.TOP);
        body.setPadding(dp(16),dp(12),dp(16),0);grow(root,body);
        nav=stack(true);downloadActions=null;holdingRow=false;visibleFiles.clear();
        selectionControls();
        if(tab==0)home();else if(tab==3)settings();else status();
        rule(root);pad(nav,6,7);root.addView(nav);root.addView(selectionActions);updateSelection();
        String[] names={"Downloads","Status","Saved","Settings"};
        String[] icons={"down","status","saved","settings"};
        for(int n=0;n<4;n++){
            int idx=n,color=tab==idx?BLUE:INK;
            LinearLayout col=stack(false);col.setGravity(Gravity.CENTER);pad(col,1,5);
            if(tab==idx)col.setBackground(round(SKY,26,0));
            col.addView(icon(icons[n],color,null,null),box(32,26,0));
            gap(col,3);TextView caption=label(names[n],12,color,tab==idx);caption.setGravity(Gravity.CENTER);
            col.addView(caption);grow(nav,col);col.setOnClickListener(v->show(idx));
        }
    }
    void header(String icon,String title,String action,String desc,View.OnClickListener tap){
        LinearLayout l=stack(true);
        normalHeader=l;
        if(tab==0){
            ImageView logo=new ImageView(this);logo.setImageResource(R.drawable.brand);l.addView(logo,box(37,37,0));
        }else l.addView(icon(icon,tab==1?GREEN:BLUE,null,null),box(30,38,0));
        gap(l,10);grow(l,label(title,25,INK,true));
        if(action!=null)l.addView(icon(action,INK,desc,tap));
        body.addView(l);gap(body,16);
    }
    void chips(String... names){
        LinearLayout l=stack(true);
        for(int i=0;i<names.length;i++){
            int idx=i;
            TextView chip=label(names[i],14,i==filter?WHITE:INK,i==filter);
            chip.setGravity(Gravity.CENTER);pad(chip,1,10);
            chip.setBackground(round(i==filter?BLUE:CLOUD,32,i==filter?0:LINE));
            chip.setOnClickListener(v->{if(filter!=idx){selection.ids.clear();filter=idx;render();}});
            if(i>0)gap(l,7);l.addView(chip,box(0,39,i==2&&tab==0?1.32f:1f));
        }
        body.addView(l);gap(body,16);
    }
    LinearLayout empty(String graphic,String title,String sub){
        LinearLayout l=stack(false);l.setGravity(Gravity.CENTER);pad(l,12,30);
        View sign=icon(graphic,BLUE,null,null);sign.setBackground(round(SKY,24,0));l.addView(sign,box(64,64,0));
        gap(l,16);TextView h=label(title,21,INK,true);h.setGravity(Gravity.CENTER);l.addView(h);gap(l,8);
        TextView hint=label(sub,15,GRAY,false);hint.setLineSpacing(dp(3),1);hint.setGravity(Gravity.CENTER);l.addView(hint);return l;
    }
    void browser(){startActivityForResult(new Intent(this,BrowserActivity.class),7);}
    void home(){
        header("","RangeDesk","globe","Open browser",v->browser());
        body.addView(label("Downloads",33,INK,true));gap(body,16);chips("All","Active","Completed");
        ScrollView scroll=new ScrollView(this){
            @Override public boolean dispatchTouchEvent(MotionEvent event){
                // Preserve the pressed row across progress updates without consuming accessibility clicks.
                int type=event.getActionMasked();
                if(type==MotionEvent.ACTION_DOWN)holdingRow=true;
                if(type==MotionEvent.ACTION_CANCEL||type==MotionEvent.ACTION_UP)holdingRow=false;
                return super.dispatchTouchEvent(event);
            }
        };
        downloads=stack(false);scroll.addView(downloads);grow(body,scroll);
        drawJobs();
        LinearLayout actions=stack(true);pad(actions,2,14);
        downloadActions=actions;
        TextView open=label("Open browser",15,BLUE,true);pad(open,6,12);open.setOnClickListener(v->browser());grow(actions,open);
        TextView add=button("＋  Add URL",v->add(null));add.setBackground(round(BLUE,29,0));add.setElevation(dp(3));
        actions.addView(add);body.addView(actions);
    }
    String lastRender="";
    void drawJobs(){
        if(holdingRow)return;
        visibleFiles.clear();
        LinearLayout all=stack(false);
        StringBuilder fingerprint=new StringBuilder();
        boolean completeHeading=false;
        try(Cursor c=vault.getReadableDatabase().rawQuery("SELECT id,name,state,done,total,uri,message,quality FROM jobs ORDER BY (state='completed'),created DESC",null)){
            while(c.moveToNext()){
                String id=c.getString(0),name=c.getString(1),state=c.getString(2),uri=c.getString(5),error=c.getString(6),quality=c.getString(7);
                long done=c.getLong(3),total=c.getLong(4);
                boolean complete=state.equals("completed"),active=state.equals("active"),waiting=state.equals("queued");
                if((filter==2&&!complete)||(filter==1&&complete))continue;
                visibleFiles.put(id,new BatchActions.Entry(id,complete?uri:null));
                boolean marked=selection.ids.contains(id);
                Downloader d=id.equals(TransferService.current)?TransferService.running:null;
                if(d!=null&&active){done=d.done.get();total=d.total;}
                fingerprint.append(id).append(state).append(done).append(total).append(TransferService.speed).append(d==null?-1:d.parts);
                int segments=d==null?0:d.segmentTotal,saved=segments==0?0:d.segmentDone.get();
                fingerprint.append('/').append(saved);
                if(complete&&!completeHeading&&filter==0){
                    gap(all,10);all.addView(label("Completed",22,INK,true));gap(all,6);completeHeading=true;
                }
                LinearLayout l=stack(true);pad(l,active||selection.active()?12:4,15);
                if(marked)l.setBackground(round(SKY,18,BLUE));
                else if(active)l.setBackground(round(selection.active()?CLOUD:SKY,18,0));
                l.setSelected(marked);
                String ext=name.contains(".")?name.substring(name.lastIndexOf('.')+1).toUpperCase(Locale.ROOT):"FILE";
                int tint=switch(ext){case "MP4","MKV","WEBM"->BLUE;case "ZIP","RAR","7Z"->0xffbe6800;case "PDF"->0xffcb313b;default->0xff6751bd;};
                TextView file=label(ext.length()<=4?ext:"FILE",12,tint,true);file.setGravity(Gravity.CENTER);
                file.setBackground(round(active?WHITE:(tint&0x00ffffff)|0x16000000,12,0));
                l.addView(file,box(46,52,0));gap(l,12);
                LinearLayout text=stack(false);grow(l,text);
                TextView h=label(name,17,INK,true);h.setMaxLines(2);h.setEllipsize(TextUtils.TruncateAt.END);text.addView(h);gap(text,6);
                String summary=complete?Rules.size(done):waiting?"Queued":state.equals("failed")?"Failed · "+error:"Paused · "+Rules.size(done);
                if(complete&&error!=null&&!error.isEmpty())summary+="\n"+error;
                if(active){
                    int pct=total<=0?0:(int)Math.min(100,done*100.0/total);
                    if(segments>0)pct=saved*100/segments;
                    String progress=segments>0?saved+" / "+segments+" segments   ·   "+Rules.size(done):
                            total<=0?"Connecting…":pct+"%   ·   "+Rules.size(done)+" of "+Rules.size(total);
                    text.addView(label(progress,13,INK,false));gap(text,7);
                    ProgressBar bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
                    bar.setIndeterminate(total<=0&&segments==0);bar.setProgress(pct);text.addView(bar,W,dp(9));gap(text,7);
                    long rate=d==null?0:d.meter.displayRate(SystemClock.elapsedRealtime());
                    summary=d==null||total<0&&done==0?"Waiting for server":d.parts==0?"Processing file…":
                        (rate==0?"Measuring…":TransferMeter.format(rate))+"   ·   "+d.parts+(d.parts==1?" connection":" connections");
                }
                text.addView(label(summary,13,state.equals("failed")?0xffaf3342:GRAY,false));
                gap(l,6);
                View action=icon(complete?"check":active||waiting?"pause":"play",complete?GREEN:BLUE,complete?"Open":active||waiting?"Pause":"Resume",v->{
                    if(complete)open(uri);else{TransferService.toggle(this,id,!active&&!waiting);drawJobs();}
                });
                if(selection.active()){
                    action=icon("check",WHITE,null,null);
                    action.setBackground(round(marked?BLUE:WHITE,20,marked?0:0xffafbed4));
                    l.addView(action,box(28,28,0));
                    l.setStateDescription(marked?"Selected":"Not selected");
                }else{
                    action.setBackground(round(WHITE,28,complete?0:LINE));l.addView(action,box(42,42,0));
                }
                String detail=summary+(active&&d!=null&&d.freshOnly?"\nThis server cannot verify partial files. Resuming will restart this track.":"");
                l.setOnLongClickListener(v->{holdingRow=false;toggleSelection(id);return true;});
                l.setOnClickListener(v->{
                    if(selection.active()){toggleSelection(id);return;}
                    Modal dialog=modal(complete?"check":"down",complete?"Download complete":"Download details");
                    dialog.add(label(name,17,INK,true)).space(8).text((quality.isEmpty()?"":quality+"   ·   ")+detail+(complete?"\nDownloads/RangeDesk":""))
                        .danger(complete?"Clear history":"Remove download",()->{
                            if(complete){TransferService.remove(this,id);drawJobs();}
                            else modal("trash","Remove download?").text("This will remove the partial file and its saved progress.")
                                    .secondary("Cancel").confirm("Remove",()->{TransferService.remove(this,id);drawJobs();}).open();
                        }).secondary("Close");
                    if(complete)dialog.confirm("Open",()->open(uri));
                    else dialog.confirm(active||waiting?"Pause":"Resume",()->{TransferService.toggle(this,id,!active&&!waiting);drawJobs();});
                    dialog.open();
                });
                all.addView(l);if(!active&&!selection.active())rule(all);else gap(all,6);
            }
        }
        boolean selecting=selection.active();
        updateSelection();
        if(selecting&&!selection.active()){lastRender="";drawJobs();return;}
        if(lastRender.equals(fingerprint.toString())&&downloads.getChildCount()>0)return;
        lastRender=fingerprint.toString();
        downloads.removeAllViews();
        if(all.getChildCount()==0){
            gap(all,35);all.addView(empty("down",filter==1?"No active transfers":filter==2?"No completed files":"Ready to download",
                    "Add a link, browse a website or use Share → RangeDesk from another app."));
        }
        downloads.addView(all);
    }
    void open(String value){
        try{Uri uri=Uri.parse(value);startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,getContentResolver().getType(uri)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));}
        catch(Exception e){toast("Open the file from Downloads/RangeDesk with a compatible app.");}
    }

    void add(String shared){add(shared,null,-1);}
    void add(String shared,String file,long length){
        Modal dialog=modal("down","Add download");
        LinearLayout form=dialog.content;
        if(file!=null){
            LinearLayout row=stack(true);row.setBackground(round(SKY,14,0));pad(row,12,12);
            row.addView(icon("down",BLUE,null,null));gap(row,8);LinearLayout meta=stack(false);
            meta.addView(label(file,16,INK,true));gap(meta,4);meta.addView(label(Rules.size(length),14,GRAY,false));
            grow(row,meta);form.addView(row);gap(form,8);
        }
        EditText input=new EditText(this);input.setTextSize(15);input.setMinLines(2);input.setMaxLines(6);
        input.setHint("Paste one or more links");input.setGravity(Gravity.TOP);input.setTextColor(INK);input.setHintTextColor(GRAY);
        input.setBackground(round(CLOUD,16,LINE));pad(input,14,14);input.setLineSpacing(dp(2),1);
        input.setOnFocusChangeListener((v,focused)->input.setBackground(round(focused?WHITE:CLOUD,16,focused?BLUE:LINE)));
        input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_VARIATION_URI);
        if(shared==null){
            ClipboardManager cm=getSystemService(ClipboardManager.class);
            ClipData clip=cm.getPrimaryClip();
            if(clip!=null&&clip.getItemCount()>0)shared=String.valueOf(clip.getItemAt(0).getText());
        }
        if(shared!=null)input.setText(String.join("\n",Rules.links(shared)));
        form.addView(label("Link or webpage",14,INK,true));gap(form,8);
        form.addView(input);gap(form,9);
        TextView hint=label(file==null?"Paste a video page to find its files. Batches use the best available quality for supported social links.":"Check the source and file name before you start.",13,GRAY,false);
        hint.setLineSpacing(dp(2),1);form.addView(hint);gap(form,15);rule(form);gap(form,13);
        LinearLayout folder=stack(true);folder.addView(icon("saved",BLUE,null,null),box(22,24,0));gap(folder,10);
        grow(folder,label("Downloads/RangeDesk",14,INK,true));form.addView(folder);
        String original=shared;
        TextView start=dialog.secondary("Cancel").primary("Start",null);
        start.setOnClickListener(v->{
            List<String> links=Rules.links(input.getText().toString());
            if(links.isEmpty()){hint.setTextColor(0xffba3040);hint.setText("Enter an HTTP or HTTPS link.");input.requestFocus();return;}
            dialog.dismiss();show(0);
            if(file!=null&&links.size()==1&&links.get(0).equals(original)&&Rules.site(original).isEmpty()&&!WebMedia.playlist(original)){
                Media.Choice ch=new Media.Choice(original);ch.name=file;queue(ch);
            }else resolve(links);
        });
        dialog.open();
    }
    void queue(Media.Choice choice){
        TransferService.enqueue(this,choice);
        if(tab==0){
            drawJobs();
            if(visible){ui.removeCallbacks(tick);ui.postDelayed(tick,170);}
        }
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=android.content.pm.PackageManager.PERMISSION_GRANTED&&!vault.prefs.getBoolean("notified",false)){
            vault.prefs.edit().putBoolean("notified",true).apply();
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},5);
        }
    }
    void pickStream(List<String> streams){
        if(streams.size()==1){resolve(streams,false,true);return;}
        String[] names=new String[streams.size()],labels=new String[streams.size()];
        for(int i=0;i<names.length;i++){
            names[i]=StreamRules.title(streams.get(i))+" · "+Uri.parse(streams.get(i)).getHost();
            labels[i]=StreamRules.kind(streams.get(i));
        }
        int[] selected={0};
        Modal picker=modal("quality","Choose a stream");
        picker.choices(names,labels,0,n->selected[0]=n);
        picker.secondary("Cancel").confirm("Next",()->resolve(List.of(streams.get(selected[0])),false,true)).open();
    }
    void resolve(List<String> links){
        resolve(links,false);
    }
    void resolve(List<String> links,boolean fresh){
        resolve(links,fresh,false);
    }
    void resolve(List<String> links,boolean fresh,boolean manifest){
        TextView progress=label("Looking for available files and video qualities…",15,GRAY,false);
        Modal loading=modal("busy","Checking links").add(progress).secondary("Cancel").open();
        Media.lookup.execute(()->{
            List<Media.Choice> ready=new ArrayList<>();
            List<String> failures=new ArrayList<>();
            List<String> retry=new ArrayList<>();
            for(String link:links){
                if(!loading.isShowing()||isDestroyed())return;
                try{
                    if(manifest){
                        ready.addAll(StreamCatalog.read(new Downloader(),link).choices());continue;
                    }
                    String page=Media.page(link);
                    if(page.isEmpty()){
                        WebMedia found=WebMedia.discover(link);
                        if(found==null)ready.add(new Media.Choice(link));
                        else if(!found.manifests.isEmpty()){
                            List<String> streams=found.sources();
                            if(links.size()==1&&streams.size()>1){
                                ui.post(()->{if(loading.isShowing()&&!isDestroyed()){loading.dismiss();pickStream(streams);}});
                                return;
                            }
                            String stream=streams.get(0);
                            if(links.size()>1&&(streams.size()>1||!Uri.parse(link).getHost().equalsIgnoreCase(Uri.parse(stream).getHost())))
                                failures.add(Uri.parse(link).getHost()+"\nOpen this page separately to confirm the stream.");
                            else{
                                List<Media.Choice> options=StreamCatalog.read(new Downloader(),stream).choices();
                                if(links.size()==1)ready.addAll(options);else ready.add(options.get(0));
                            }
                        }else if(links.size()==1){
                            ui.post(()->{
                                if(!loading.isShowing()||isDestroyed())return;
                                loading.dismiss();
                                if(found.files.isEmpty()){
                                    modal("globe","No complete file found").text(found.message()).secondary("Cancel")
                                        .confirm("Open browser",()->startActivityForResult(new Intent(this,BrowserActivity.class).putExtra("page",link),7)).open();
                                }else chooseFiles(found,u->queue(new Media.Choice(u)));
                            });
                            return;
                        }else if(found.files.size()==1){
                            String candidate=found.files.keySet().iterator().next();
                            if(WebMedia.fileUrl(candidate)&&Uri.parse(link).getHost().equalsIgnoreCase(Uri.parse(candidate).getHost()))
                                ready.add(new Media.Choice(candidate));
                            else failures.add(Uri.parse(link).getHost()+"\nOpen this page separately to confirm the media source.");
                        }else failures.add(Uri.parse(link).getHost()+"\n"+(found.files.isEmpty()?found.message():"Open this page separately to choose a file."));
                    }
                    else{
                        List<Media.Choice> options=Media.resolve(this,page,fresh,()->!loading.isShowing()||isDestroyed(),
                            ()->ui.post(()->progress.setText("The site did not respond. Trying once more…")));
                        if(links.size()==1)ready.addAll(options);else ready.add(options.get(0));
                    }
                }catch(Exception ex){
                    if(!(ex instanceof Media.LookupFailure f&&f.reason.equals("restricted")))retry.add(link);
                    android.util.Log.w("RangeDesk","Lookup error "+ex.getClass().getSimpleName());
                    failures.add(Uri.parse(link).getHost()+"\n"+(ex instanceof IOException?ex.getMessage():"Could not load the video helper."));
                }
            }
            ui.post(()->{
                if(!loading.isShowing()||isDestroyed())return;
                loading.dismiss();
                boolean adaptive=!ready.isEmpty()&&StreamRules.adaptive(ready.get(0).quality);
                if(links.size()==1&&!ready.isEmpty()&&(adaptive||!ready.get(0).page.isEmpty())){
                    Modal quality=modal("quality","Choose quality");
                    String[] labels=new String[ready.size()],sizes=new String[ready.size()];
                    String title=ready.get(0).name.replaceFirst(" - [0-9]+p\\.mp4$","");
                    if(adaptive)title=ready.get(0).quality.split(" ")[0]+"   ·   "+Uri.parse(ready.get(0).url).getHost()+"\nMP4   ·   Estimated file sizes";
                    quality.add(label(title,14,GRAY,false)).space(12);
                    for(int i=0;i<labels.length;i++){
                        Media.Choice m=ready.get(i);
                        boolean audio=m.quality.equals("Audio only");
                        labels[i]=audio?"Audio only":(adaptive?m.quality.substring(m.quality.indexOf(' ')+1):m.quality)+(i==0&&ready.size()>1?"  ·  Best":"");
                        sizes[i]=audio?"M4A":adaptive&&m.size<0?"MP4":Rules.size(m.size);
                    }
                    final int[] selected={0};
                    quality.choices(labels,sizes,0,n->selected[0]=n);
                    quality.secondary("Cancel").confirm("Download",()->queue(ready.get(selected[0]))).open();
                }else for(Media.Choice ch:ready)queue(ch);
                if(!failures.isEmpty()){
                    Modal issue=modal("alert",ready.isEmpty()?"Video unavailable":ready.size()+" queued")
                        .text(String.join("\n\n",failures));
                    if(links.size()==1&&!Rules.site(links.get(0)).isEmpty()){
                        TextView visit=label("Open video in browser   ↗",15,BLUE,true);pad(visit,0,14);
                        visit.setOnClickListener(v->{issue.dismiss();startActivityForResult(new Intent(this,BrowserActivity.class).putExtra("page",links.get(0)),7);});
                        issue.add(visit);
                    }
                    issue.secondary("Close");
                    if(!retry.isEmpty())issue.confirm(links.size()==1?"Try again":"Retry failed",()->resolve(retry,true,manifest));
                    issue.open();
                }
            });
        });
    }
    void access(){
        try{startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,Uri.parse("package:"+getPackageName())));}
        catch(Exception e){
            try{startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));}
            catch(Exception ex){asking=false;toast("Open Android Settings → Special app access → All files access.");}
        }
    }
    void auto(boolean on){
        if(!on){
            vault.prefs.edit().putBoolean("auto",false).apply();
            toast("Auto-save off. Existing statuses keep their original expiry dates.");
            render();return;
        }
        LinearLayout retention=stack(true);pad(retention,12,12);retention.setBackground(round(MINT,16,0));
        retention.addView(icon("time",GREEN,null,null),box(26,26,0));gap(retention,10);
        grow(retention,label("30 days on this device",15,GREEN,true));
        modal("status","Auto-save statuses").add(retention).space(14)
            .text("Android’s All files access covers most shared storage. RangeDesk checks only WhatsApp and WhatsApp Business status folders.\n\nUse Save to gallery to keep a photo or video past 30 days. Only save media you have permission to keep.")
            .secondary("Cancel").confirm(vault.permitted()?"Turn on":"Open settings",()->{
                if(vault.permitted()){vault.prefs.edit().putBoolean("auto",true).apply();render();scan(true);}
                else{asking=true;access();}
            }).open();
    }
    LinearLayout banner(){
        boolean enabled=vault.auto()&&vault.permitted();
        LinearLayout row=stack(true);row.setBackground(round(enabled?MINT:CLOUD,16,0));pad(row,12,12);
        row.addView(icon("time",enabled?GREEN:INK,null,null),box(30,32,0));gap(row,10);
        LinearLayout info=stack(false);info.addView(label("Auto-save for 30 days",16,INK,true));gap(info,3);
        info.addView(label(enabled?"Only on this device":"New imports off · Existing timers continue",13,GRAY,false));grow(row,info);
        Switch sw=new Switch(this);sw.setContentDescription("Auto-save for 30 days");sw.setChecked(enabled);sw.setClickable(false);sw.setFocusable(false);
        sw.setThumbTintList(ColorStateList.valueOf(WHITE));sw.setTrackTintList(ColorStateList.valueOf(enabled?GREEN:0xff939eae));
        row.addView(sw);row.setOnClickListener(v->auto(!enabled));return row;
    }
    void settings(){
        header("settings","Settings",null,null,null);
        ScrollView scroll=new ScrollView(this);grow(body,scroll);LinearLayout list=stack(false);scroll.addView(list);
        list.addView(label("Background downloads",19,INK,true));gap(list,8);
        list.addView(label("Downloads continue when you switch apps or lock the screen. Allow notifications to see speed and pause a transfer.",15,GRAY,false));
        TextView notices=label("Download notifications    ·    "+(getSystemService(NotificationManager.class).areNotificationsEnabled()?"Allowed":"Off")+"    ↗",16,BLUE,true);
        pad(notices,0,14);
        notices.setOnClickListener(v->startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName())));
        list.addView(notices);gap(list,10);
        list.addView(label("WhatsApp Status",19,INK,true));gap(list,12);list.addView(banner());gap(list,14);
        TextView manage=label("All files access    ·    "+(vault.permitted()?"Allowed":"Off")+"    ↗",16,BLUE,true);
        pad(manage,0,12);manage.setOnClickListener(v->access());list.addView(manage);
        list.addView(label("Android grants broad access to shared files. Automatic checks read only status folders. You can revoke access at any time.",15,GRAY,false));
        gap(list,18);rule(list);gap(list,18);list.addView(label("Downloads",19,INK,true));gap(list,10);
        list.addView(label("Downloads/RangeDesk\nUp to 16 connections per file\nResume on compatible servers",16,GRAY,false));
        gap(list,20);rule(list);gap(list,18);list.addView(label("Browser data",19,INK,true));gap(list,10);
        list.addView(label("Public video lookup uses the post URL without your browser cookies. Only download files you have permission to save.",15,GRAY,false));
        TextView clear=label("Clear website data",16,BLUE,true);pad(clear,0,16);list.addView(clear);
        clear.setOnClickListener(v->modal("trash","Clear website data?").text("This will sign you out of sites in RangeDesk’s built-in browser.")
            .secondary("Cancel").confirm("Clear data",()->{android.webkit.CookieManager.getInstance().removeAllCookies(null);android.webkit.WebStorage.getInstance().deleteAllData();
                android.webkit.WebView web=new android.webkit.WebView(this);web.clearCache(true);web.destroy();toast("Website data cleared");}).open());
        gap(list,10);list.addView(label("RangeDesk for Android   ·   0.1.5",14,GRAY,false));
    }
    void scan(boolean report){
        if(scanning)return;
        scanning=true;
        Vault.io.execute(()->{
            String message=vault.scan();
            ui.post(()->{scanning=false;if(!visible||isDestroyed())return;
                if(report)toast(message);if(tab==1||tab==2)loadItems();
            });
        });
    }
    void status(){
        boolean saved=tab==2;
        header(saved?"saved":"status",saved?"Saved":"WhatsApp Status","refresh","Refresh",v->scan(true));
        if(!saved)body.addView(banner());else body.addView(label("Gallery copies stay on your device until you delete them.",15,GRAY,false));
        gap(body,14);chips("All","Photos","Videos");
        FrameLayout frame=new FrameLayout(this);grow(body,frame);
        LinearLayout placeholder=empty(saved?"saved":"status",saved?"No saved copies":"No statuses here yet",
            saved?"Open a status and tap Save to gallery.":"Enable auto-save, view a photo or video in WhatsApp, then tap refresh here.");
        frame.addView(placeholder,new FrameLayout.LayoutParams(W,H,Gravity.TOP));
        grid=new GridView(this);grid.setNumColumns(2);grid.setHorizontalSpacing(dp(7));grid.setVerticalSpacing(dp(7));grid.setEmptyView(placeholder);
        frame.addView(grid);grid.setAdapter(new BaseAdapter(){
            public int getCount(){return items.size();}
            public Object getItem(int n){return items.get(n);}
            public long getItemId(int n){return n;}
            public View getView(int n,View recycled,ViewGroup parent){
                Vault.Item item=items.get(n);
                FrameLayout card=new FrameLayout(MainActivity.this);
                card.setBackground(round(CLOUD,15,0));card.setClipToOutline(true);
                card.setLayoutParams(new AbsListView.LayoutParams(W,Math.max(dp(125),(int)(parent.getWidth()*.436))));
                ImageView photo=new ImageView(MainActivity.this);photo.setScaleType(ImageView.ScaleType.CENTER_CROP);card.addView(photo,W,W);
                picture(photo,item,saved,500);
                TextView desc=label((item.video()?"▷   ":"")+(saved?"Saved":item.countdown()),14,WHITE,true);pad(desc,12,12);
                desc.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0x00000000,0xbb000000}));
                card.addView(desc,new FrameLayout.LayoutParams(W,H,Gravity.BOTTOM));
                if(selection.active()){
                    boolean marked=selection.ids.contains(item.id);
                    if(marked)card.setForeground(round(0x28114feb,15,BLUE));
                    View check=icon("check",WHITE,null,null);
                    check.setBackground(round(marked?BLUE:WHITE,16,WHITE));
                    FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(dp(28),dp(28),Gravity.TOP|Gravity.END);
                    lp.topMargin=dp(10);lp.setMarginEnd(dp(10));card.addView(check,lp);
                    card.setStateDescription(marked?"Selected":"Not selected");
                }
                card.setContentDescription((item.video()?"Video":"Photo")+" "+(n+1)+", "+(saved?"Saved":item.countdown()));
                return card;
            }
        });
        grid.setOnItemLongClickListener((parent,v,n,id)->{toggleSelection(items.get(n).id);return true;});
        grid.setOnItemClickListener((parent,v,n,id)->{
            if(selection.active())toggleSelection(items.get(n).id);else view(items.get(n),saved);
        });
        loadItems();
    }
    void loadItems(){
        items=vault.items(tab==2);if(filter>0)items.removeIf(i->i.video()!=(filter==2));
        visibleFiles.clear();
        for(Vault.Item item:items)visibleFiles.put(item.id,new BatchActions.Entry(item,tab==2));
        updateSelection();
        ((BaseAdapter)grid.getAdapter()).notifyDataSetChanged();
    }

    void picture(ImageView v,Vault.Item item,boolean saved,int max){
        String key=item.id+":"+saved;
        Bitmap cached=cache.get(key);
        if(cached!=null&&max==500){v.setImageBitmap(cached);return;}
        images.execute(()->{
            try{
                Bitmap bitmap;
                if(item.video()){
                    try(MediaMetadataRetriever r=new MediaMetadataRetriever()){
                        if(saved)r.setDataSource(this,Uri.parse(item.saved));else r.setDataSource(item.file.getPath());
                        bitmap=r.getScaledFrameAtTime(0,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,max,max);
                    }
                }else{
                    ImageDecoder.Source source=saved?ImageDecoder.createSource(getContentResolver(),Uri.parse(item.saved)):ImageDecoder.createSource(item.file);
                    bitmap=ImageDecoder.decodeBitmap(source,(decoder,info,src)->{
                        int w=info.getSize().getWidth(),h=info.getSize().getHeight();
                        double scale=Math.max(w,h)/(double)max;
                        if(scale>1)decoder.setTargetSize(Math.max(1,(int)(w/scale)),Math.max(1,(int)(h/scale)));
                    });
                }
                if(bitmap==null)throw new IOException();
                if(max==500)cache.put(key,bitmap);
                ui.post(()->{if(!isDestroyed())v.setImageBitmap(bitmap);});
            }catch(Exception ex){ui.post(()->{v.setImageResource(android.R.drawable.ic_dialog_alert);if(max>500)toast("File no longer available");});}
        });
    }
    void view(Vault.Item item,boolean saved){
        if(!saved&&item.days()==0){loadItems();return;}
        Dialog d=new Dialog(this,android.R.style.Theme_Material_NoActionBar);
        preview=d;cutoff=saved?0:item.created+Rules.TTL;
        LinearLayout pane=stack(false);pane.setBackgroundColor(0xff0d111c);
        pane.setOnApplyWindowInsetsListener((v,in)->{
            Insets p=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            pane.setPadding(p.left,p.top,p.right,p.bottom);return WindowInsets.CONSUMED;
        });
        d.setContentView(pane);
        LinearLayout title=stack(true);pad(title,12,8);title.addView(icon("back",WHITE,"Back",v->d.dismiss()));gap(title,12);
        grow(title,label("Status preview",22,WHITE,true));
        if(!saved)title.addView(icon("more",WHITE,"Remove temporary copy",v->modal("trash","Delete temporary copy?")
            .text("WhatsApp and gallery files will stay on your device.").secondary("Cancel")
            .confirm("Delete",()->Vault.io.execute(()->{vault.discard(item.id);cache.remove(item.id+":false");ui.post(()->{d.dismiss();loadItems();});})).open()));
        pane.addView(title);
        if(item.video()){
            FrameLayout frame=new FrameLayout(this);grow(pane,frame);
            VideoView video=new VideoView(this);frame.addView(video,new FrameLayout.LayoutParams(W,W,Gravity.CENTER));
            MediaController ctrl=new MediaController(this);ctrl.setAnchorView(video);video.setMediaController(ctrl);
            if(saved)video.setVideoURI(Uri.parse(item.saved));else video.setVideoPath(item.file.getPath());
            video.setOnPreparedListener(p->{p.setLooping(true);video.start();});
            video.setOnErrorListener((p,a,b)->{toast("Cannot play this video");return true;});
            d.setOnDismissListener(di->{video.stopPlayback();ctrl.hide();});
        }else{
            ImageView image=new ImageView(this);image.setScaleType(ImageView.ScaleType.FIT_CENTER);grow(pane,image);picture(image,item,saved,2200);
        }
        LinearLayout sheet=stack(false);sheet.setBackground(round(WHITE,24,0));pad(sheet,20,20);
        sheet.addView(label(saved?"Saved to gallery":item.countdown(),24,INK,true));gap(sheet,6);
        String expiry=saved?"This copy has no expiry date.":"Expires "+java.text.DateFormat.getDateTimeInstance(
                java.text.DateFormat.MEDIUM,java.text.DateFormat.SHORT).format(new Date(cutoff))+"\nSave a copy before it expires.";
        sheet.addView(label(expiry,16,GRAY,false));gap(sheet,20);
        sheet.addView(button(saved?"Open in gallery":"↓   Save to gallery",v->{
            if(saved){open(item.saved);return;}
            v.setEnabled(false);
            Vault.io.execute(()->{
                try{
                    vault.keep(item);
                    ui.post(()->{toast("Saved to gallery");d.dismiss();if(tab==1||tab==2)loadItems();});
                }catch(Exception ex){ui.post(()->{v.setEnabled(true);toast("Unable to save. Check storage or expiration.");});}
            });
        }));
        pane.addView(sheet);d.show();
    }
}
