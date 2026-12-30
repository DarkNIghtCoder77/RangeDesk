package org.rangedesk.android;


import android.app.Activity;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import android.content.res.ColorStateList;

abstract class Screen extends Activity {
    static final int BLUE=0xff114feb, INK=0xff101528, GRAY=0xff576176, LINE=0xffdce2ec,
            CLOUD=0xfff3f6fb, SKY=0xffe0ecff, GREEN=0xff087e40, MINT=0xffdef8ec, WHITE=Color.WHITE, W=-1,H=-2;
    int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    LinearLayout stack(boolean horiz){
        LinearLayout l=new LinearLayout(this);l.setOrientation(horiz?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;
    }
    void mount(View v){
        v.setOnApplyWindowInsetsListener((view,in)->{
            Insets pad=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
            view.setPadding(pad.left,pad.top,pad.right,pad.bottom);return WindowInsets.CONSUMED;
        });setContentView(v);
    }
    void pad(View v,int x,int y){v.setPadding(dp(x),dp(y),dp(x),dp(y));}
    LinearLayout.LayoutParams box(int w,int h,float flex){return new LinearLayout.LayoutParams(w>0?dp(w):w,h>0?dp(h):h,flex);}
    void grow(LinearLayout l,View v){l.addView(v,l.getOrientation()==LinearLayout.HORIZONTAL?box(0,H,1):box(W,0,1));}
    void gap(LinearLayout l,int n){l.addView(new Space(this),box(n,n,0));}
    void rule(LinearLayout l){View line=new View(this);line.setBackgroundColor(LINE);l.addView(line,W,1);}
    GradientDrawable round(int color,int r,int outline){
        GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(dp(r));if(outline!=0)g.setStroke(dp(1),outline);return g;
    }
    TextView label(String s,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);
        t.setTypeface(Typeface.create(Typeface.SANS_SERIF,bold?700:400,false));t.setIncludeFontPadding(false);t.setGravity(Gravity.CENTER_VERTICAL);
        return t;
    }
    TextView button(String s,View.OnClickListener click){
        TextView t=label(s,16,WHITE,true);t.setGravity(Gravity.CENTER);pad(t,20,14);t.setBackground(round(BLUE,15,0));
        t.setOnClickListener(click);t.setMinHeight(dp(50));return t;
    }
    void toast(String msg){Toast.makeText(this,msg,Toast.LENGTH_LONG).show();}
    Modal modal(String glyph,String title){return new Modal(this,glyph,title);}
    void chooseFiles(WebMedia media,java.util.function.Consumer<String> picked){
        if(media.files.isEmpty()){
            modal("globe","No complete file found").text(media.message()).secondary("Close").open();return;
        }
        String[] urls=media.files.keySet().toArray(new String[0]);
        String[] names=media.files.values().toArray(new String[0]);
        String[] sizes=new String[urls.length],hosts=new String[urls.length];
        for(int i=0;i<urls.length;i++){
            hosts[i]=android.net.Uri.parse(urls[i]).getHost();
            sizes[i]="";
        }
        int[] selected={0};
        Modal options=modal("quality",urls.length==1?"Media found":"Choose media");
        options.text(urls.length==1?"Check the file and its source before downloading.":urls.length+" possible files on this page").space(12);
        options.choices(names,sizes,hosts,0,i->selected[0]=i);
        options.secondary("Cancel").confirm("Download",()->picked.accept(urls[selected[0]])).open();
    }
    View icon(String name,int color,String desc,View.OnClickListener click){
        View v=new View(this){
            protected void onDraw(Canvas c){
                float s=Math.min(dp(25),Math.min(getWidth(),getHeight()))/24f;
                c.translate((getWidth()-24*s)/2,(getHeight()-24*s)/2);c.scale(s,s);
                Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setColor(color);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(2);
                p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);
                switch(name){
                    case "share" -> {c.drawCircle(5,12,3,p);c.drawCircle(18,5,3,p);c.drawCircle(18,19,3,p);c.drawLine(8,10.5f,15,6.5f,p);c.drawLine(8,13.5f,15,17.5f,p);}
                    case "close" -> {c.drawLine(5,5,19,19,p);c.drawLine(19,5,5,19,p);}
                    case "trash" -> {c.drawLine(3,6,21,6,p);c.drawLine(9,3,15,3,p);c.drawRoundRect(6,6,18,21,2,2,p);c.drawLine(10,10,10,17,p);c.drawLine(14,10,14,17,p);}
                    case "alert" -> {c.drawCircle(12,12,9.5f,p);c.drawLine(12,7,12,13,p);c.drawPoint(12,17,p);}
                    case "quality" -> {c.drawRoundRect(2,4,22,18,3,3,p);c.drawLine(8,21,16,21,p);c.drawLine(10,8,15,11,p);c.drawLine(15,11,10,14,p);c.drawLine(10,8,10,14,p);}
                    case "globe" -> {c.drawCircle(12,12,9.5f,p);c.drawOval(8,2.5f,16,21.5f,p);c.drawLine(3,12,21,12,p);}
                    case "status" -> {for(int a=5;a<360;a+=90)c.drawArc(2.5f,2.5f,21.5f,21.5f,a,68,false,p);}
                    case "saved" -> {c.drawRoundRect(2,6,22,20,2,2,p);c.drawLines(new float[]{3,6,3,4,3,4,9,4,9,4,11,6},p);}
                    case "settings" -> {c.drawCircle(12,12,3,p);c.drawCircle(12,12,8,p);
                        for(int i=0;i<8;i++){c.drawLine(12,2,12,4,p);c.rotate(45,12,12);}}
                    case "back" -> c.drawLines(new float[]{4,12,21,12,4,12,11,5,4,12,11,19},p);
                    case "down" -> c.drawLines(new float[]{12,3,12,16,6,10,12,16,12,16,18,10,4,21,20,21},p);
                    case "time" -> {c.drawCircle(12,12,9,p);c.drawLines(new float[]{12,7,12,12,12,12,16,14},p);}
                    case "refresh" -> {c.drawArc(3,3,21,21,0,310,false,p);c.drawLines(new float[]{19,2,19,6,19,6,14,6},p);}
                    case "check" -> c.drawLines(new float[]{5,12,10,17,10,17,20,6},p);
                    case "pause" -> {p.setStrokeWidth(3);c.drawLines(new float[]{9,6,9,18,15,6,15,18},p);}
                    case "play" -> {Path path=new Path();path.moveTo(7,4);path.lineTo(20,12);path.lineTo(7,20);path.close();p.setStyle(Paint.Style.FILL);c.drawPath(path,p);}
                    case "more" -> {p.setStrokeWidth(4);c.drawPoints(new float[]{12,5,12,12,12,19},p);}
                }
            }
        };
        v.setContentDescription(desc);v.setMinimumWidth(dp(42));v.setMinimumHeight(dp(42));
        v.setLayoutParams(box(44,44,0));
        if(click!=null)v.setOnClickListener(click);
        return v;
    }
}
