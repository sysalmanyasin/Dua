package org.json;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

public class JSONArray {
    final List<Object> list = new ArrayList<>();

    public JSONArray() {}

    public JSONArray(String text) throws JSONException {
        Object value = new Parser(text).value();
        if (!(value instanceof JSONArray)) throw new JSONException("not an array");
        list.addAll(((JSONArray) value).list);
    }

    public JSONArray put(Object value) { list.add(value); return this; }
    public int length() { return list.size(); }
    public Object opt(int i) { return i >= 0 && i < list.size() ? list.get(i) : null; }
    public Object get(int i) throws JSONException { return list.get(i); }
    public JSONObject optJSONObject(int i) { return opt(i) instanceof JSONObject ? (JSONObject) opt(i) : null; }

    @Override
    public String toString() {
        return list.stream().map(JSONObject::write).collect(Collectors.joining(",", "[", "]"));
    }
}
