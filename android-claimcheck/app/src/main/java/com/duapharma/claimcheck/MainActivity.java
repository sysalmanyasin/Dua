package com.duapharma.claimcheck;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

public class MainActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private LinearLayout form;
    private TextView log;
    private Vault vault;

    private final Runnable refresh = new Runnable() {
        @Override
        public void run() {
            log.setText(CheckService.runLog(MainActivity.this).getString("text", "No check has run yet."));
            handler.postDelayed(this, 1000);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new Vault(this);
        form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        String[] names = {"user1", "pass1", "user2", "pass2"};
        String[] labels = {"Account 1 user name", "Account 1 password", "Account 2 user name", "Account 2 password"};
        EditText[] boxes = new EditText[names.length];
        for (int i = 0; i < names.length; i++) {
            boolean saved = !vault.get(names[i]).isEmpty();
            boxes[i] = box(labels[i] + (saved ? " (saved)" : ""), i % 2 == 1);
        }
        button("Save logins", () -> {
            for (int i = 0; i < names.length; i++) {
                String value = boxes[i].getText().toString();
                if (i % 2 == 0) value = value.trim();
                if (value.isEmpty()) continue;
                vault.put(names[i], value);
                boxes[i].setText("");
                boxes[i].setHint(labels[i] + " (saved)");
            }
            toast("Saved on this phone");
        });
        button("Copy key hash (to register)", () -> copy(vault.checkKeyHash()));
        button("Copy check key (private backup)", () -> copy(vault.checkKey()));
        EditText restore = box("Paste a backed-up check key", true);
        button("Use pasted key", () -> {
            String key = restore.getText().toString().trim();
            if (!key.matches("[0-9a-f]{64}")) {
                toast("That is not a check key");
                return;
            }
            vault.put("checkKey", key);
            restore.setText("");
            toast("Key restored");
        });
        button("Allow running in background", this::allowBackground);
        EditText claim = box("One claim number (empty = all open)", false);
        button("Run now", () -> {
            String number = claim.getText().toString().trim().toUpperCase(Locale.ROOT);
            if (!number.isEmpty() && !Rows.validClaim(number)) {
                toast("Enter a full claim number, or leave it empty");
                return;
            }
            if (CheckService.isBusy()) {
                toast("A check is already running");
                return;
            }
            Intent run = new Intent(this, CheckService.class);
            if (!number.isEmpty()) run.putExtra(CheckService.EXTRA_CLAIM, number);
            startForegroundService(run);
        });
        log = new TextView(this);
        log.setTextIsSelectable(true);
        form.addView(log);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.addView(form);
        setContentView(scroll);

        Daily.schedule(this);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        handler.post(refresh);
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(refresh);
        super.onPause();
    }

    @SuppressLint("BatteryLife")
    private void allowBackground() {
        if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) {
            toast("Already allowed");
            return;
        }
        startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + getPackageName())));
    }

    private void copy(String text) {
        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Claim Check", text));
        toast("Copied");
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    private void button(String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(v -> action.run());
        form.addView(button);
    }

    private EditText box(String hint, boolean secret) {
        EditText box = new EditText(this);
        box.setHint(hint);
        box.setSingleLine(true);
        box.setInputType(InputType.TYPE_CLASS_TEXT | (secret
                ? InputType.TYPE_TEXT_VARIATION_PASSWORD
                : InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
        box.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        form.addView(box);
        return box;
    }
}
