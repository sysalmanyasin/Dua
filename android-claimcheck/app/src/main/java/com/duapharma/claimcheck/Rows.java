package com.duapharma.claimcheck;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The rows saved to agico_portal_status. Same rules as portal-check/claim_check.py. */
final class Rows {
    private Rows() {
    }

    static boolean validClaim(String claim) {
        return claim.matches("[0-9A-Z]{8,20}");
    }

    /** The newest revision among the search results for this claim, or null if it is not in them. */
    static JSONObject newest(JSONArray items, String claim) {
        JSONObject best = null;
        double bestRevision = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null || !item.optString("reference", "").startsWith(claim)) continue;
            Double revision = amount(item.opt("revision"));
            double r = revision == null ? 0 : revision;
            if (best == null || r > bestRevision) {
                best = item;
                bestRevision = r;
            }
        }
        return best;
    }

    static JSONObject found(String claim, int account, String list, JSONObject item) throws JSONException {
        String status = text(item, "status");
        if (status == null) status = text(item, "billStatusLabel");
        JSONObject row = new JSONObject();
        row.put("claim_no", claim);
        row.put("portal_account", account);
        row.put("portal_list", list);
        row.put("portal_status", list.equals("pending") ? "Pending bill" : status == null ? "Unknown" : status);
        row.put("status_raw", orNull(text(item, "status")));
        row.put("bill_status_raw", orNull(text(item, "billStatus")));
        row.put("approved_amount", orNull(amount(item.opt("approvedAmount"))));
        row.put("bill_amount", orNull(amount(item.opt("billAmount"))));
        row.put("paid_amount", orNull(amount(item.opt("paidAmount"))));
        row.put("cheque_no", orNull(text(item, "chequeNo")));
        row.put("bunch_no", orNull(text(item, "bunchNo")));
        return row;
    }

    static JSONObject notFound(String claim) throws JSONException {
        return new JSONObject().put("claim_no", claim).put("portal_status", "Not found");
    }

    static Double amount(Object value) {
        if (value == null || value == JSONObject.NULL) return null;
        String digits = String.valueOf(value).replaceAll("[^0-9.\\-]", "");
        try {
            return Double.valueOf(digits);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String text(JSONObject item, String name) {
        if (item.isNull(name)) return null;
        String value = item.optString(name, "");
        return value.isEmpty() ? null : value;
    }

    private static Object orNull(Object value) {
        return value == null ? JSONObject.NULL : value;
    }
}
