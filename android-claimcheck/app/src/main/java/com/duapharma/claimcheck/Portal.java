package com.duapharma.claimcheck;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** A hidden browser on the portal. Call from a background thread only. */
final class Portal {
    private static final String HOST = "panel.agico.com.pk";
    private static final String URL = "https://" + HOST;

    /** The portal did not do the expected thing in time. */
    static final class Stuck extends Exception {
        Stuck(String at) {
            super(at);
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final String script;
    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    Portal(Context context) throws IOException, InterruptedException {
        try (InputStream in = context.getAssets().open("portal.js");
             Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name())) {
            script = scanner.useDelimiter("\\A").next();
        }
        CountDownLatch ready = new CountDownLatch(1);
        main.post(() -> {
            web = new WebView(context);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return !HOST.equals(request.getUrl().getHost());
                }
            });
            // Never shown, so give it a phone-sized page to lay out.
            float density = context.getResources().getDisplayMetrics().density;
            int width = Math.round(412 * density);
            int height = Math.round(915 * density);
            web.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
            web.layout(0, 0, width, height);
            web.onResume();
            web.resumeTimers();
            ready.countDown();
        });
        if (!ready.await(30, TimeUnit.SECONDS)) throw new IOException("could not start the browser");
    }

    void signIn(String user, String password) throws Stuck, InterruptedException {
        // A clean start, so one account is never left signed in for the other.
        main.post(() -> {
            CookieManager.getInstance().removeAllCookies(null);
            WebStorage.getInstance().deleteAllData();
            web.loadUrl("about:blank");
        });
        Thread.sleep(1000);
        main.post(() -> web.loadUrl(URL));
        await("c.formReady()", "the sign-in form");
        Thread.sleep(1000);
        await("c.fill(" + JSONObject.quote(user) + "," + JSONObject.quote(password) + ")", "typing the login");
        Thread.sleep(1000);
        await("c.signIn()", "the Sign in button");
        await("c.signedIn()", "signing in");
    }

    void openList(String list) throws Stuck, InterruptedException {
        await("c.open(" + route(list) + ")", "opening the " + list + " list");
        Thread.sleep(5000);
    }

    /** The search answer for one claim: {"status": 200, "items": [...]}. */
    JSONObject search(String list, String claim) throws Stuck, InterruptedException {
        String number = JSONObject.quote(claim);
        await("c.typeClaim(" + route(list) + "," + number + ")", "typing in the " + list + " list");
        Thread.sleep(500);
        await("c.search()", "the Apply filters button");
        String answer = await("c.answer(" + number + ")", "the " + list + " search");
        try {
            return new JSONObject(answer);
        } catch (JSONException e) {
            throw new Stuck("reading the " + list + " search");
        }
    }

    void signOut() throws InterruptedException {
        try {
            await("c.signOut()", "signing out");
            Thread.sleep(2000);
        } catch (Stuck e) {
            // The next sign-in clears the session anyway.
        }
    }

    void close() {
        main.post(() -> web.destroy());
    }

    private static String route(String list) {
        return JSONObject.quote("#/" + list + "-bills");
    }

    /** Repeats the JavaScript until it answers something, for up to 45 seconds. */
    private String await(String js, String at) throws Stuck, InterruptedException {
        long end = System.currentTimeMillis() + 45_000;
        while (System.currentTimeMillis() < end) {
            AtomicReference<String> value = new AtomicReference<>();
            CountDownLatch done = new CountDownLatch(1);
            main.post(() -> {
                String page = web.getUrl();
                if (page == null || !page.startsWith(URL + "/")) {
                    done.countDown();
                    return;
                }
                web.evaluateJavascript(script + "\n;(function(c){return " + js + ";})(window.__cc)", result -> {
                    value.set(result);
                    done.countDown();
                });
            });
            done.await(10, TimeUnit.SECONDS);
            String result = value.get();
            if (result != null && !result.equals("null") && !result.equals("false")) return result;
            Thread.sleep(500);
        }
        throw new Stuck(at);
    }
}
