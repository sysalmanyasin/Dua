package com.duapharma.claimcheck;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Locale;
import java.util.Scanner;

/** Test version: signs in to both accounts and looks up one claim. Nothing is saved or stored. */
public class MainActivity extends Activity {
    private static final String HOST = "panel.agico.com.pk";
    private static final String URL = "https://" + HOST;
    private static final long LIMIT_MS = 90_000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Step> steps = new ArrayDeque<>();
    private String script;
    private WebView web;
    private TextView log;
    private Button start;
    private int run;

    /** One thing to do. The JavaScript is repeated every second until it answers something. */
    private static final class Step {
        final String name;
        final String js;
        final long waitMs;

        Step(String name, String js, long waitMs) {
            this.name = name;
            this.js = js;
            this.waitMs = waitMs;
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        script = readScript();

        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        EditText user1 = box(form, "Account 1 user name", false);
        EditText pass1 = box(form, "Account 1 password", true);
        EditText user2 = box(form, "Account 2 user name", false);
        EditText pass2 = box(form, "Account 2 password", true);
        EditText claim = box(form, "One claim number", false);
        start = new Button(this);
        start.setText("Test now");
        form.addView(start);
        log = new TextView(this);
        log.setTextIsSelectable(true);
        form.addView(log);

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay on the portal.
                return !HOST.equals(request.getUrl().getHost());
            }
        });

        ScrollView top = new ScrollView(this);
        top.addView(form);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.addView(top, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);

        start.setOnClickListener(v -> {
            String number = claim.getText().toString().trim().toUpperCase(Locale.ROOT);
            if (!number.matches("[0-9A-Z]{8,20}")) {
                log.setText("Enter one full claim number.");
                return;
            }
            steps.clear();
            account(1, user1.getText().toString().trim(), pass1.getText().toString(), number);
            account(2, user2.getText().toString().trim(), pass2.getText().toString(), number);
            log.setText("");
            start.setEnabled(false);
            run++;
            next(run);
        });
    }

    private EditText box(LinearLayout form, String hint, boolean secret) {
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

    private void account(int n, String user, String password, String claim) {
        String who = "Account " + n;
        steps.add(new Step(who + ": opening portal", null, 0));
        steps.add(new Step(who + ": waiting for sign-in form", "c.formReady()", 0));
        steps.add(new Step(who + ": typing login",
                "c.fill(" + JSONObject.quote(user) + "," + JSONObject.quote(password) + ")", 1000));
        steps.add(new Step(who + ": pressing Sign in", "c.signIn()", 1000));
        steps.add(new Step(who + ": signing in", "c.signedIn()", 0));
        for (String list : new String[] {"completed", "pending"}) {
            String route = JSONObject.quote("#/" + list + "-bills");
            String number = JSONObject.quote(claim);
            steps.add(new Step(who + " " + list + ": opening list", "c.open(" + route + ")", 0));
            steps.add(new Step(who + " " + list + ": typing claim",
                    "c.typeClaim(" + route + "," + number + ")", 5000));
            steps.add(new Step(who + " " + list + ": searching", "c.search()", 1000));
            steps.add(new Step(who + " " + list + ": result", "c.result(" + number + ")", 0));
        }
        steps.add(new Step(who + ": signing out", "c.signOut()", 1000));
    }

    private void next(int current) {
        if (current != run) return;
        Step step = steps.poll();
        if (step == null) {
            say("Test finished.");
            start.setEnabled(true);
            return;
        }
        if (step.js == null) {
            // A clean start, so one account is never left signed in for the other.
            say(step.name);
            CookieManager.getInstance().removeAllCookies(done -> {
                WebStorage.getInstance().deleteAllData();
                web.loadUrl("about:blank");
                handler.postDelayed(() -> {
                    web.loadUrl(URL);
                    next(current);
                }, 1000);
            });
            return;
        }
        handler.postDelayed(() -> attempt(current, step, System.currentTimeMillis()), step.waitMs);
    }

    private void attempt(int current, Step step, long began) {
        if (current != run) return;
        if (System.currentTimeMillis() - began > LIMIT_MS) {
            say("FAILED at " + step.name);
            steps.clear();
            start.setEnabled(true);
            return;
        }
        String page = web.getUrl();
        if (page == null || !page.startsWith(URL + "/")) {
            handler.postDelayed(() -> attempt(current, step, began), 1000);
            return;
        }
        web.evaluateJavascript(script + "\n;(function(c){return " + step.js + ";})(window.__cc)", value -> {
            if (current != run) return;
            if (value == null || value.equals("null") || value.equals("false")) {
                handler.postDelayed(() -> attempt(current, step, began), 1000);
                return;
            }
            say(value.startsWith("{") ? step.name + ": " + describe(value) : step.name + ": OK");
            next(current);
        });
    }

    private static String describe(String json) {
        try {
            JSONObject result = new JSONObject(json);
            if (result.has("error")) return result.getString("error");
            String dates = result.getJSONArray("dates").length() == 0
                    ? "" : " (date filter " + result.getJSONArray("dates") + ")";
            return (result.getBoolean("found") ? "found, " + result.getString("status") : "not in this list") + dates;
        } catch (JSONException e) {
            return "unreadable answer";
        }
    }

    private void say(String line) {
        log.append(line + "\n");
    }

    private String readScript() {
        try (InputStream in = getAssets().open("portal.js");
             Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name())) {
            return scanner.useDelimiter("\\A").next();
        } catch (IOException e) {
            throw new IllegalStateException("portal.js is missing", e);
        }
    }

    @Override
    protected void onDestroy() {
        run++;
        handler.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }
}
