package org.json;

import java.util.LinkedHashMap;
import java.util.Map;

/** Stand-in for the part of org.json the sender and the store use: flat objects, arrays of objects. */
public class JSONObject {
    public static final Object NULL = new Object();
    final Map<String, Object> map = new LinkedHashMap<>();

    public JSONObject() {}

    public JSONObject(String text) throws JSONException {
        Object value = new Parser(text).value();
        if (!(value instanceof JSONObject)) throw new JSONException("not an object");
        map.putAll(((JSONObject) value).map);
    }

    public JSONObject put(String key, Object value) throws JSONException { map.put(key, value); return this; }
    public JSONObject put(String key, long value) throws JSONException { map.put(key, value); return this; }
    public JSONObject put(String key, int value) throws JSONException { map.put(key, value); return this; }
    public JSONObject put(String key, double value) throws JSONException { map.put(key, value); return this; }
    public JSONObject put(String key, boolean value) throws JSONException { map.put(key, value); return this; }
    public String optString(String key) { return optString(key, ""); }
    public String optString(String key, String fallback) {
        Object v = map.get(key);
        return v == null || v == NULL ? fallback : String.valueOf(v);
    }
    public long optLong(String key) {
        Object v = map.get(key);
        return v instanceof Number ? ((Number) v).longValue() : 0;
    }
    public boolean isNull(String key) { Object v = map.get(key); return v == null || v == NULL; }

    static String write(Object v) {
        if (v == null || v == NULL) return "null";
        if (v instanceof String) return "\"" + ((String) v).replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
        return v.toString();
    }

    @Override
    public String toString() {
        StringBuilder out = new StringBuilder("{");
        for (Map.Entry<String, Object> e : map.entrySet()) {
            if (out.length() > 1) out.append(',');
            out.append(write(e.getKey())).append(':').append(write(e.getValue()));
        }
        return out.append('}').toString();
    }
}
