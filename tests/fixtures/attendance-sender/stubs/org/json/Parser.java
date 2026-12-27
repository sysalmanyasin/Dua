package org.json;

final class Parser {
    private final String s;
    private int i = 0;

    Parser(String s) { this.s = s; }

    private char peek() {
        while (Character.isWhitespace(s.charAt(i))) i++;
        return s.charAt(i);
    }

    Object value() throws JSONException {
        char c = peek();
        if (c == '{') {
            i++;
            JSONObject o = new JSONObject();
            while (peek() != '}') {
                String key = string();
                if (peek() == ':') i++;
                o.map.put(key, value());
                if (peek() == ',') i++;
            }
            i++;
            return o;
        }
        if (c == '[') {
            i++;
            JSONArray a = new JSONArray();
            while (peek() != ']') {
                a.list.add(value());
                if (peek() == ',') i++;
            }
            i++;
            return a;
        }
        if (c == '"') return string();
        int start = i;
        while (i < s.length() && ",}] \n".indexOf(s.charAt(i)) < 0) i++;
        String word = s.substring(start, i);
        if (word.equals("null")) return JSONObject.NULL;
        if (word.equals("true") || word.equals("false")) return Boolean.valueOf(word);
        try {
            return word.matches("-?[0-9]+") ? (Object) Long.valueOf(word) : (Object) Double.valueOf(word);
        } catch (NumberFormatException e) {
            throw new JSONException("bad value");
        }
    }

    private String string() {
        StringBuilder out = new StringBuilder();
        for (i++; s.charAt(i) != '"'; i++) {
            if (s.charAt(i) == '\\') i++;
            out.append(s.charAt(i));
        }
        i++;
        return out.toString();
    }
}
