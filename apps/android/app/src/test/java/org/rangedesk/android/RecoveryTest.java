package org.rangedesk.android;
import static org.junit.Assert.*;
import org.junit.Test;

public class RecoveryTest {
    @Test public void temporaryOnly(){
        assertTrue(Rules.retryLookup("connection",0));
        assertTrue(Rules.retryLookup("timeout",0));
        assertFalse(Rules.retryLookup("timeout",1));
        for(String reason:new String[]{"verification","signin","restricted","denied","busy","certificate"})
            assertFalse(Rules.retryLookup(reason,0));
    }
    @Test public void elapsedRateAndProcessing(){
        TransferMeter m=new TransferMeter();
        assertEquals(0,m.sample(100));
        m.begin(200);m.received.addAndGet(524288);
        assertEquals(0,m.sample(300));
        assertEquals(1048576,m.sample(700));
        m.received.addAndGet(1048576);
        assertEquals(2097152,m.sample(1200));
        m.end(1200);
        assertEquals(1572864,m.sample(9000));
        assertEquals("Avg 1.50 MiB/s   ·   1.00 s",m.report());
    }
    @Test public void veryShortTransfer(){
        TransferMeter m=new TransferMeter();m.begin(300);m.received.addAndGet(1048576);
        assertEquals(0,m.displayRate(310));
        assertEquals(5242880,m.displayRate(500));
        m.end(550);assertEquals("Avg 4.00 MiB/s   ·   0.25 s",m.report());
        assertEquals(4194304,m.displayRate(750));
        assertEquals(0,TransferMeter.rate(20,0));
    }
}
