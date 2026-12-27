package androidx.security.crypto;

public class MasterKey {
    public enum KeyScheme { AES256_GCM }

    public static class Builder {
        public Builder(android.content.Context context) {}
        public Builder setKeyScheme(KeyScheme scheme) { return this; }
        public MasterKey build() { return new MasterKey(); }
    }
}
