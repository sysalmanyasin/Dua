package com.duapharma.claimcheck;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Logins and the check key, encrypted with a key that never leaves this phone. */
final class Vault {
    private static final String ALIAS = "claimcheck";

    private final SharedPreferences prefs;

    Vault(Context context) {
        prefs = context.getSharedPreferences("vault", Context.MODE_PRIVATE);
    }

    void put(String name, String value) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            prefs.edit().putString(name, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                    + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP)).apply();
        } catch (GeneralSecurityException | java.io.IOException e) {
            throw new IllegalStateException("Could not save", e);
        }
    }

    /** Empty if nothing is saved or it can no longer be read. */
    String get(String name) {
        String saved = prefs.getString(name, "");
        int split = saved.indexOf(':');
        if (split < 0) return "";
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(),
                    new GCMParameterSpec(128, Base64.decode(saved.substring(0, split), Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(saved.substring(split + 1), Base64.NO_WRAP)),
                    StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | java.io.IOException | IllegalArgumentException e) {
            return "";
        }
    }

    /** The key the database checks. Made on first use. */
    String checkKey() {
        String saved = get("checkKey");
        if (!saved.isEmpty()) return saved;
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        String made = hex(random);
        put("checkKey", made);
        return made;
    }

    /** What the database stores: safe to share, the key cannot be worked out from it. */
    String checkKeyHash() {
        try {
            return hex(MessageDigest.getInstance("SHA-256").digest(checkKey().getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format("%02x", b & 0xff));
        return out.toString();
    }

    private static SecretKey key() throws GeneralSecurityException, java.io.IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }
}
