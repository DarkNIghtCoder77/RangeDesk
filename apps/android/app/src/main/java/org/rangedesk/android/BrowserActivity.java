package org.rangedesk.android;


import android.content.*;
import android.os.*;
import android.view.*;
import android.view.inputmethod.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.util.*;

public class BrowserActivity extends Screen {
    WebView web;
    EditText address;
    TextView capture;
    boolean watching;
    final LinkedHashSet<String> observed=new LinkedHashSet<>();
    final LinkedHashMap<String,String> typed=new LinkedHashMap<>();
    private String lastPage;
    private void reset(){
        synchronized(observed){observed.clear();typed.clear();}
        capture.setVisibility(View.GONE);
    }
    private void navigate(String page){
        if(!Objects.equals(lastPage,page)){
            reset();
            lastPage=page;
        }
    }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
        LinearLayout root=stack(false),bar=stack(true);mount(root);
        pad(bar,8,6);root.addView(bar);
        bar.addView(icon("back",INK,"Go back",v->back()));
        address=new EditText(this);address.setTextSize(15);address.setSingleLine();address.setSelectAllOnFocus(true);
        address.setHint("Enter a website or video URL");address.setBackground(round(CLOUD,18,0));pad(address,12,10);
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((v,a,e)->{go();return true;});grow(bar,address);
        TextView go=button("Go",v->go());pad(go,12,8);go.setMinHeight(dp(40));gap(bar,6);bar.addView(go);
        FrameLayout stage=new FrameLayout(this);grow(root,stage);
        web=new WebView(this);stage.addView(web,new FrameLayout.LayoutParams(W,W));
        capture=button("↓  Download video",v->find());
        capture.setTextSize(14);capture.setMinHeight(dp(40));pad(capture,14,7);
        capture.setBackground(round(BLUE,24,0));capture.setElevation(dp(5));
        FrameLayout.LayoutParams pin=new FrameLayout.LayoutParams(H,H,Gravity.TOP|Gravity.END);
        pin.setMargins(dp(10),dp(10),dp(10),0);
        stage.addView(capture,pin);capture.setVisibility(View.GONE);
        WebSettings s=web.getSettings();s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest r){return !Rules.web(r.getUrl().toString());}
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap favicon){reset();lastPage=url;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest r){
                if(!r.isForMainFrame()&&r.getMethod().equals("GET")){
                    String url=r.getUrl().toString();
                    for(Map.Entry<String,String> header:r.getRequestHeaders().entrySet()){
                        if(!header.getKey().equalsIgnoreCase("Accept"))continue;
                        String kind=WebMedia.streamType(header.getValue());
                        if(!kind.isEmpty()&&Rules.web(url))synchronized(observed){
                            if(typed.size()<WebMedia.LIMIT)typed.put(url,kind);
                        }
                    }
                    if(WebMedia.plausibleRequest(url,r.getRequestHeaders())){
                        synchronized(observed){
                            if(observed.size()<48||observed.size()<72&&WebMedia.playlist(url))observed.add(url);
                        }
                    }
                }
                return null;
            }
            @Override public void doUpdateVisitedHistory(WebView view,String url,boolean reload){
                navigate(url);
                if(!address.hasFocus()&&Rules.web(url))address.setText(url);
            }
        });
        web.setDownloadListener((url,ua,cd,mime,len)->{
            if(Rules.web(url)){
                if(WebMedia.playlist(url)||!WebMedia.streamType(mime).isEmpty()){
                    streams(List.of(url));return;
                }
                String file=Rules.safe(URLUtil.guessFileName(url,cd,mime));
                setResult(RESULT_OK,new Intent().putExtra("link",url).putExtra("file",file).putExtra("length",len));
                finish();
            }else toast("This site uses a browser-only stream.");
        });
        LinearLayout foot=stack(false);pad(foot,16,10);foot.addView(button("↓   Find video or audio",v->find()));root.addView(foot);
        LinearLayout intro=stack(false);pad(intro,20,24);intro.addView(label("Open a website",26,INK,true));gap(intro,10);
        intro.addView(label("Play a public video, then tap the download button on the player. You can also search this page for video or audio.",16,GRAY,false));gap(intro,20);
        for(String host:new String[]{"YouTube","Facebook","Instagram"}){
            TextView link=button(host+"    ↗",v->{address.setText("https://www."+host.toLowerCase(Locale.ROOT)+".com/");go();});
            link.setBackground(round(SKY,12,0));link.setTextColor(BLUE);intro.addView(link);gap(intro,10);
        }
        web.addView(intro,new android.widget.AbsoluteLayout.LayoutParams(W,H,0,0));
        String page=getIntent().getStringExtra("page");
        if(page!=null&&Rules.web(page)){address.setText(page);go();}
    }
    void go(){
        String url=address.getText().toString().trim();
        if(!url.contains("://"))url="https://"+url;
        if(!Rules.web(url)){toast("Enter an HTTP or HTTPS address");return;}
        web.removeAllViews();web.requestFocus();getSystemService(InputMethodManager.class).hideSoftInputFromWindow(address.getWindowToken(),0);
        web.loadUrl(url);
    }
    private final Runnable detect=new Runnable(){
        @Override public void run(){
            if(!watching)return;
            web.postDelayed(this,1100);
            String url=web.getUrl();
            if(!Rules.web(url))return;
            web.evaluateJavascript(WebMedia.PLAYER,value->{
                if(!watching||!url.equals(web.getUrl()))return;
                JSONObject p=null;
                try{p=new JSONObject(value);}catch(Exception ignored){}
                String kind="";
                boolean file=false;
                synchronized(observed){
                    for(String u:observed){
                        kind=StreamRules.kind(u);
                        if(!kind.isEmpty())break;
                        if(WebMedia.fileUrl(u)&&!WebMedia.PART.matcher(android.net.Uri.parse(u).getPath()).matches())file=true;
                    }
                    if(kind.isEmpty()&&!typed.isEmpty())kind=typed.values().iterator().next();
                }
                if(p!=null){
                    String src=p.optString("url");
                    String manifest=p.optString("manifest");
                    if(kind.isEmpty()&&Rules.web(manifest)){
                        kind=StreamRules.kind(manifest);
                        if(kind.isEmpty())kind=WebMedia.streamType(p.optString("mime"));
                    }
                    if(kind.isEmpty())kind=StreamRules.kind(src);
                    file|=Rules.web(src)||!Rules.canonical(url).isEmpty();
                }
                if(p!=null&&p.optBoolean("blocked")||kind.isEmpty()&&!file){
                    capture.setVisibility(View.GONE);return;
                }
                float y=p==null?0:(float)(p.optDouble("top",0)*web.getWidth()/Math.max(1,p.optDouble("w",1)));
                capture.setTranslationY(Math.max(0,Math.min(web.getHeight()-dp(62),y)));
                capture.setText("↓  Download "+(!Rules.canonical(url).isEmpty()||kind.isEmpty()?"video":kind));
                capture.setVisibility(View.VISIBLE);
            });
        }
    };
    @Override protected void onResume(){super.onResume();watching=true;web.onResume();web.post(detect);}
    @Override protected void onPause(){watching=false;web.removeCallbacks(detect);web.onPause();super.onPause();}
    void find(){
        String url=web.getUrl();
        if(url==null){toast("Open a page first");return;}
        if(!Rules.canonical(url).isEmpty()){send(url);return;}
        web.evaluateJavascript(WebMedia.SCAN,value->{
            if(isFinishing()||isDestroyed()||!url.equals(web.getUrl()))return;
            WebMedia media=new WebMedia();
            boolean observedAllowed=false;
            try{
                JSONObject page=new JSONObject(value);
                media.stream=page.optBoolean("stream")||page.optBoolean("protectedMedia");
                observedAllowed=!page.optBoolean("protectedMedia");
                JSONArray arr=page.getJSONArray("files");
                if(observedAllowed)for(int i=0;i<arr.length();i++)media.offer(arr.getString(i),"");
                JSONArray lists=page.optJSONArray("manifests");
                if(observedAllowed&&lists!=null)for(int i=0;i<lists.length();i++)media.manifest(lists.optString(i));
            }catch(Exception ignored){}
            if(observedAllowed)synchronized(observed){
                for(String candidate:observed)media.offer(candidate,"");
                for(String candidate:typed.keySet())media.manifest(candidate);
            }
            if(!media.manifests.isEmpty()){
                streams(media.sources());return;
            }
            if(media.files.isEmpty()&&!Rules.site(url).isEmpty()&&observedAllowed){send(url);return;}
            chooseFiles(media,chosen->{
                setResult(RESULT_OK,new Intent().putExtra("media",chosen));finish();
            });
        });
    }
    void streams(List<String> urls){
        setResult(RESULT_OK,new Intent().putStringArrayListExtra("streams",new ArrayList<>(urls)));
        finish();
    }
    void send(String url){setResult(RESULT_OK,new Intent().putExtra("link",url));finish();}
    void back(){if(web.canGoBack())web.goBack();else finish();}
    // API 33+ uses the OnBackInvokedDispatcher registered in onCreate.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed(){back();}
    @Override protected void onDestroy(){web.destroy();super.onDestroy();}
}
