package org.rangedesk.android;


import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.*;
import android.text.TextUtils;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.*;
import static org.rangedesk.android.Screen.*;

/** Shared keyboard-aware dialog. Long content scrolls independently of the actions. */
final class Modal extends Dialog {
    private final Screen s;
    final LinearLayout content;
    private final LinearLayout actions;
    private final LinearLayout sheet;
    private final ScrollView scroller;
    private final int accent;
    private static final int RED=0xffba3040;
    private boolean hasAction;

    Modal(Screen screen,String glyph,String title){
        super(screen,android.R.style.Theme_Material_Light_Dialog_NoActionBar);
        s=screen;
        boolean warning=glyph.equals("trash")||glyph.equals("alert");
        boolean status=glyph.equals("status");
        accent=warning?RED:status?GREEN:BLUE;
        sheet=s.stack(false);
        s.pad(sheet,20,20);
        sheet.setBackground(s.round(WHITE,28,0));sheet.setClipToOutline(true);
        LinearLayout head=s.stack(true);
        View art;
        if(glyph.equals("busy")){
            ProgressBar p=new ProgressBar(s);p.setIndeterminateTintList(ColorStateList.valueOf(BLUE));
            s.pad(p,10,10);art=p;
        }else art=s.icon(glyph,accent,null,null);
        art.setBackground(s.round(warning?0xffffe9ed:status?MINT:0xffeaf1ff,15,0));
        head.addView(art,s.box(44,44,0));s.gap(head,12);
        TextView heading=s.label(title,21,INK,true);heading.setAccessibilityHeading(true);
        heading.setMaxLines(2);heading.setEllipsize(TextUtils.TruncateAt.END);
        s.grow(head,heading);sheet.addView(head);
        s.gap(sheet,16);
        content=s.stack(false);content.setGravity(Gravity.TOP);
        scroller=new ScrollView(s);scroller.addView(content);scroller.setVerticalScrollBarEnabled(false);
        sheet.addView(scroller,new LinearLayout.LayoutParams(W,H,1));
        actions=s.stack(true);
        setContentView(sheet);
        setTitle(title);setCanceledOnTouchOutside(true);
        Window window=getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setDimAmount(.42f);
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
    }
    Modal text(String copy){
        TextView t=s.label(copy,15,GRAY,false);t.setLineSpacing(s.dp(3),1);
        content.addView(t);return this;
    }
    Modal add(View view){content.addView(view);return this;}
    Modal space(int dp){s.gap(content,dp);return this;}
    private TextView pill(String name,int color,int fill,Runnable r){
        TextView t=s.label(name,15,color,true);s.pad(t,10,12);
        t.setGravity(Gravity.CENTER);t.setMinHeight(s.dp(49));
        t.setBackground(new RippleDrawable(ColorStateList.valueOf(0x260a2968),s.round(fill,16,0),null));
        t.setAccessibilityDelegate(new View.AccessibilityDelegate(){
            @Override public void onInitializeAccessibilityNodeInfo(View host,AccessibilityNodeInfo info){
                super.onInitializeAccessibilityNodeInfo(host,info);info.setClassName(Button.class.getName());
            }
        });
        t.setOnClickListener(v->{dismiss();if(r!=null)r.run();});
        return t;
    }
    Modal secondary(String name){
        if(hasAction)s.gap(actions,10);
        actions.addView(pill(name,GRAY,CLOUD,null),s.box(0,H,1));hasAction=true;
        return this;
    }
    TextView primary(String name,Runnable run){
        if(hasAction)s.gap(actions,10);
        TextView btn=pill(name,WHITE,accent,run);
        actions.addView(btn,s.box(0,H,1.45f));hasAction=true;
        return btn;
    }
    Modal confirm(String name,Runnable run){primary(name,run);return this;}
    Modal danger(String name,Runnable run){
        space(12);add(pill(name,RED,0xfffff1f3,run));return this;
    }
    Modal open(){
        if(hasAction){s.gap(sheet,18);sheet.addView(actions);}
        int width=s.getWindowManager().getCurrentWindowMetrics().getBounds().width();
        getWindow().setLayout(Math.min(s.dp(432),width-s.dp(32)),H);
        if(!s.isDestroyed()&&!s.isFinishing())show();
        return this;
    }
    /** Media choices are a radio group. Keep selection and size visible together. */
    void choices(String[] names,String[] sizes,int initial,java.util.function.IntConsumer pick){
        choices(names,sizes,null,initial,pick);
    }
    void choices(String[] names,String[] sizes,String[] subtitles,int initial,java.util.function.IntConsumer pick){
        RadioGroup group=new RadioGroup(s);group.setOrientation(RadioGroup.VERTICAL);
        int count=names.length;
        LinearLayout[] rows=new LinearLayout[count];
        View[] ticks=new View[count];
        TextView[] titles=new TextView[count];
        java.util.function.IntConsumer select=selected->{
            for(int n=0;n<count;n++){
                boolean on=selected==n;
                rows[n].setSelected(on);
                rows[n].setBackground(s.round(on?0xffeff5ff:CLOUD,15,on?BLUE:0));
                titles[n].setTextColor(on?BLUE:INK);
                ticks[n].setBackground(s.round(on?BLUE:WHITE,16,on?0:0xffc6cede));
            }
            pick.accept(selected);
        };
        for(int i=0;i<count;i++){
            int idx=i;
            LinearLayout row=rows[i]=s.stack(true);
            row.setMinimumHeight(s.dp(50));s.pad(row,12,9);
            View tick=ticks[i]=s.icon("check",WHITE,null,null);
            row.addView(tick,s.box(21,21,0));s.gap(row,10);
            TextView name=titles[i]=s.label(names[i],15,INK,true);
            name.setMaxLines(2);name.setEllipsize(TextUtils.TruncateAt.MIDDLE);
            if(subtitles==null)s.grow(row,name);
            else{
                name.setTextSize(14);name.setSingleLine();
                LinearLayout groupText=s.stack(false);
                groupText.addView(name);s.gap(groupText,4);
                TextView sub=s.label(subtitles[i],12,GRAY,false);sub.setSingleLine();sub.setEllipsize(TextUtils.TruncateAt.END);
                groupText.addView(sub);s.grow(row,groupText);
            }
            if(!sizes[i].isEmpty()){s.gap(row,5);row.addView(s.label(sizes[i],13,GRAY,false),s.box(H,H,0));}
            row.setAccessibilityDelegate(new View.AccessibilityDelegate(){
                @Override public void onInitializeAccessibilityNodeInfo(View v,AccessibilityNodeInfo info){
                    super.onInitializeAccessibilityNodeInfo(v,info);info.setClassName(RadioButton.class.getName());info.setCheckable(true);info.setChecked(v.isSelected());
                }
            });
            row.setOnClickListener(v->select.accept(idx));
            if(i>0)group.addView(new Space(s),W,s.dp(6));
            group.addView(row,W,H);
        }
        add(group);select.accept(initial);
    }
}
