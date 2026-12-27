package androidx.security.crypto;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Stand-in: one in-memory store shared by every instance, like the file on a phone. Nothing is encrypted. */
public class EncryptedSharedPreferences {
    public enum PrefKeyEncryptionScheme { AES256_SIV }
    public enum PrefValueEncryptionScheme { AES256_GCM }

    public static final Map<String, Object> VALUES = new ConcurrentHashMap<>();

    public static SharedPreferences create(Context c, String name, MasterKey key, PrefKeyEncryptionScheme k, PrefValueEncryptionScheme v) {
        return new SharedPreferences() {
            public String getString(String n, String d) { return (String) VALUES.getOrDefault(n, d); }
            public boolean getBoolean(String n, boolean d) { return (Boolean) VALUES.getOrDefault(n, d); }
            public int getInt(String n, int d) { return (Integer) VALUES.getOrDefault(n, d); }
            public long getLong(String n, long d) { return (Long) VALUES.getOrDefault(n, d); }
            public Editor edit() { return editor(); }
        };
    }

    private static SharedPreferences.Editor editor() {
        return new SharedPreferences.Editor() {
            private SharedPreferences.Editor set(String n, Object value) {
                if (value == null) VALUES.remove(n);
                else VALUES.put(n, value);
                return this;
            }
            public SharedPreferences.Editor putString(String n, String v) { return set(n, v); }
            public SharedPreferences.Editor putBoolean(String n, boolean v) { return set(n, v); }
            public SharedPreferences.Editor putInt(String n, int v) { return set(n, v); }
            public SharedPreferences.Editor putLong(String n, long v) { return set(n, v); }
            public SharedPreferences.Editor remove(String n) { return set(n, null); }
            public SharedPreferences.Editor clear() { VALUES.clear(); return this; }
            public void apply() {}
        };
    }
}
