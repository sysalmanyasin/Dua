package com.duapharma.claimcheck;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** Invented data only. */
public class RowsTest {
    private static final String CLAIM = "209901HI000001";

    @Test
    public void takesTheNewestRevisionOfThisClaim() throws Exception {
        JSONArray items = new JSONArray("[{\"reference\":\"209901HI000001\",\"revision\":1,\"status\":\"A\"},"
                + "{\"reference\":\"209901HI000001-2\",\"revision\":2,\"status\":\"B\"},"
                + "{\"reference\":\"209901HI000009\",\"revision\":9,\"status\":\"C\"}]");
        assertEquals("B", Rows.newest(items, CLAIM).getString("status"));
        assertNull(Rows.newest(new JSONArray(), CLAIM));
    }

    @Test
    public void buildsTheSavedRow() throws Exception {
        JSONObject item = new JSONObject("{\"status\":\"UNDER PROCESS\",\"billAmount\":\"Rs 1,234\",\"chequeNo\":\"\"}");
        JSONObject completed = Rows.found(CLAIM, 2, "completed", item);
        assertEquals("UNDER PROCESS", completed.getString("portal_status"));
        assertEquals(1234.0, completed.getDouble("bill_amount"), 0);
        assertTrue(completed.isNull("cheque_no"));
        assertTrue(completed.isNull("paid_amount"));
        assertEquals("Pending bill", Rows.found(CLAIM, 1, "pending", item).getString("portal_status"));
    }
}
