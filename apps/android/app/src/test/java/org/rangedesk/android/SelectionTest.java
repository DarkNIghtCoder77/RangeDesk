package org.rangedesk.android;

import org.junit.Test;
import java.util.*;
import static org.junit.Assert.*;

public class SelectionTest {
    @Test public void togglesAndClears(){
        Selection s=new Selection();
        assertFalse(s.active());
        s.toggle("a");s.toggle("b");s.toggle("a");
        assertEquals(List.of("b"),new ArrayList<>(s.ids));
        s.toggle("b");
        assertFalse(s.active());
    }
    @Test public void filteredSelectAllDoesNotExpandDuringRefresh(){
        Selection s=new Selection();
        s.selectAll(List.of("photo2","photo1","photo2"));
        s.retain(List.of("photo3","photo1","photo2","video1"));
        assertEquals(List.of("photo2","photo1"),new ArrayList<>(s.ids));
        s.retain(List.of("photo1"));
        assertEquals(Set.of("photo1"),s.ids);
        s.retain(List.of());
        assertFalse(s.active());
    }
    @Test public void choosesMostSpecificSharedType(){
        assertEquals("image/png",Selection.combineTypes(null,"image/png"));
        assertEquals("image/jpeg",Selection.combineTypes("image/jpeg","image/jpeg"));
        assertEquals("image/*",Selection.combineTypes("image/jpeg","image/png"));
        assertEquals("*/*",Selection.combineTypes("image/*","video/mp4"));
        assertEquals("*/*",Selection.combineTypes("*/*","video/mp4"));
        assertEquals("*/*",Selection.combineTypes("text/plain",null));
    }
}
