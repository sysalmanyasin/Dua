package com.duapharma.claimcheck;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** Checks the claims and saves what the portal says. The portal itself is only read. */
public class CheckService extends Service {
    static final String EXTRA_CLAIM = "claim";
    private static final String CHANNEL = "check";
    private static final int RUNNING = 1;
    private static final int RESULT = 2;
    private static final int BATCH = 20;
    // Kept small on purpose, to go easy on the portal.
    private static final int PER_RUN = 20;
    private static final String QUIET = "quiet";

    private static volatile boolean busy;
    private final StringBuilder log = new StringBuilder();
    private JSONArray batch = new JSONArray();
    private String key;
    private int saved;
    private int errors;
    private int inARow;

    static SharedPreferences runLog(Context context) {
        return context.getSharedPreferences("log", MODE_PRIVATE);
    }

    static boolean isBusy() {
        return busy;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
                new NotificationChannel(CHANNEL, "Claim check problems", NotificationManager.IMPORTANCE_DEFAULT));
        manager.createNotificationChannel(
                new NotificationChannel(QUIET, "Claim check progress", NotificationManager.IMPORTANCE_LOW));
        Notification running = notice(QUIET, "Checking claims", "This can take a few minutes.", true);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(RUNNING, running, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(RUNNING, running);
        }
        if (busy) return START_NOT_STICKY;
        busy = true;
        String only = intent == null ? null : intent.getStringExtra(EXTRA_CLAIM);
        new Thread(() -> work(only)).start();
        return START_NOT_STICKY;
    }

    private void work(String only) {
        PowerManager.WakeLock lock = getSystemService(PowerManager.class)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "claimcheck:run");
        lock.acquire(2 * 60 * 60 * 1000L);
        String title;
        Portal portal = null;
        say("Started " + new SimpleDateFormat("d MMM HH:mm", Locale.US).format(new Date()));
        try {
            Vault vault = new Vault(this);
            for (String name : new String[] {"user1", "pass1", "user2", "pass2"}) {
                if (vault.get(name).isEmpty()) throw new IOException("save both logins first");
            }
            key = vault.checkKey();
            // Asked first even for one claim, so a key that is not registered stops the run early.
            JSONArray open = new JSONArray(Database.call("agico_checker_open_claims", new JSONObject().put("p_key", key)));
            List<String> claims = new ArrayList<>();
            if (only != null) {
                claims.add(only);
            } else {
                // The database lists the longest-unchecked claims first.
                for (int i = 0; i < open.length() && claims.size() < PER_RUN; i++) {
                    if (Rows.validClaim(open.getString(i))) claims.add(open.getString(i));
                }
            }
            say("Claims to check: " + claims.size());
            if (!claims.isEmpty()) {
                portal = new Portal(this);
                check(portal, vault, claims);
            }
            title = errors == 0 ? "Claim check done" : "Claim check finished with errors";
        } catch (Portal.Stuck e) {
            title = "Claim check FAILED";
            say("Stopped at " + e.getMessage());
        } catch (IOException e) {
            title = "Claim check FAILED";
            say("Stopped: " + e.getMessage());
        } catch (JSONException | RuntimeException e) {
            title = "Claim check FAILED";
            say("Stopped: " + e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            title = "Claim check FAILED";
            say("Interrupted");
        } finally {
            if (portal != null) portal.close();
        }
        // Keep what was already found, even if the run stopped part way.
        try {
            flush();
        } catch (IOException | JSONException e) {
            title = "Claim check FAILED";
            say("Could not save the last results");
        }
        say("Saved: " + saved + ". Errors: " + errors);
        getSystemService(NotificationManager.class)
                .notify(RESULT, notice(title.equals("Claim check done") ? QUIET : CHANNEL,
                        title, "Saved " + saved + ", errors " + errors, false));
        busy = false;
        if (lock.isHeld()) lock.release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** "Not found" is only recorded for a claim that every search of both accounts answered. */
    private void check(Portal portal, Vault vault, List<String> claims)
            throws Portal.Stuck, IOException, JSONException, InterruptedException {
        List<String> missing = new ArrayList<>(claims);
        List<String> unsure = new ArrayList<>();
        for (int account = 1; account <= 2 && !missing.isEmpty(); account++) {
            String user = vault.get("user" + account);
            String password = vault.get("pass" + account);
            portal.signIn(user, password);
            say("Account " + account + ": signed in");
            for (String list : new String[] {"completed", "pending"}) {
                if (missing.isEmpty()) break;
                portal.openList(list);
                int done = 0;
                for (String claim : new ArrayList<>(missing)) {
                    try {
                        JSONObject answer = portal.search(list, claim);
                        if (answer.optInt("status") == 429) {
                            Thread.sleep(30_000);
                            answer = portal.search(list, claim);
                        }
                        JSONArray items = answer.optJSONArray("items");
                        if (items == null) throw new Portal.Stuck("a search the portal refused");
                        inARow = 0;
                        JSONObject item = Rows.newest(items, claim);
                        if (item != null) {
                            batch.put(Rows.found(claim, account, list, item));
                            missing.remove(claim);
                            if (batch.length() >= BATCH) flush();
                        }
                    } catch (Portal.Stuck e) {
                        errors++;
                        unsure.add(claim);
                        say("A search failed at " + e.getMessage());
                        if (++inARow >= 5) throw new Portal.Stuck("5 failed searches in a row");
                        // Start this list again from a fresh sign-in.
                        portal.signIn(user, password);
                        portal.openList(list);
                    }
                    if (++done % 20 == 0) say("Account " + account + " " + list + ": " + done + " searched");
                    Thread.sleep(500);
                }
                say("Account " + account + " " + list + " done, " + missing.size() + " still to find");
            }
            portal.signOut();
        }
        for (String claim : missing) {
            if (!unsure.contains(claim)) batch.put(Rows.notFound(claim));
        }
        flush();
    }

    private void flush() throws IOException, JSONException {
        if (batch.length() == 0) return;
        String count = Database.call("agico_checker_save", new JSONObject().put("p_key", key).put("p_rows", batch));
        saved += Integer.parseInt(count.trim());
        batch = new JSONArray();
    }

    private void say(String line) {
        log.append(line).append('\n');
        runLog(this).edit().putString("text", log.toString()).apply();
    }

    private Notification notice(String channel, String title, String text, boolean ongoing) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, channel)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(open)
                .setOngoing(ongoing)
                .build();
    }
}
