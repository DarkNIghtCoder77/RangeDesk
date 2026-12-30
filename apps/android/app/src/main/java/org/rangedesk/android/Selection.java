package org.rangedesk.android;

import java.util.*;

/** Keys are stable across progress updates and thumbnail refreshes. */
final class Selection {
    final LinkedHashSet<String> ids=new LinkedHashSet<>();

    boolean active(){return !ids.isEmpty();}
    void toggle(String id){
        if(!ids.remove(id))ids.add(id);
    }
    void retain(Collection<String> visible){ids.retainAll(visible);}
    void selectAll(Collection<String> visible){ids.clear();ids.addAll(visible);}

    static String combineTypes(String previous,String next){
        if(next==null||next.indexOf('/')<1)return "*/*";
        if(previous==null||previous.equals(next))return next;
        String family=next.substring(0,next.indexOf('/')+1);
        return previous.startsWith(family)?family+"*":"*/*";
    }
}
