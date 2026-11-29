package com.duapharma.dua;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * A quiet anchor, nothing more. While a phone is set up for automatic attendance and nothing is wrong with its tracking, this service
 * keeps Dua's process in the "visible to the system" class with one minimised notification ("Dua is active"), so phone makers' cleaners
 * (Tecno, Infinix, Oppo, Vivo ...) are less likely to kill the app and drop the geofence. It does NOT poll location, holds NO wake lock
 * and does no work: Google Play services' geofence is still the engine, and the server still decides everything.
 *
 * It is started from startAutoAttendance (the app is open), BootReceiver and the 15-minute check, and stopped when automatic attendance
 * is switched off, a problem appears, or the person signs out. Every start is wrapped: Android may refuse (a background start is only
 * allowed in some situations, and a location-type service cannot be created in the background without the right permission). A refusal
 * is written to the journal (once in a while) and never crashes the app; the geofence works the same without the anchor.
 */
public class AttendanceKeepAliveService extends Service {

    /**
     * A NEW channel id on purpose: the importance of an existing channel cannot be changed after it was created, and "dua_attendance" was
     * created as IMPORTANCE_DEFAULT (it carries the "automatic attendance is off" notice). This one is IMPORTANCE_MIN: silent, no icon bar.
     */
    static final String CHANNEL = "dua_attendance_keepalive";
    static final int NOTIFICATION_ID = 4102;

    /** True while this process is running the service (a killed process loses it, which is what the 15-minute check looks for). */
    private static volatile boolean running = false;

    /** Starts the anchor when it is wanted and not already running, and stops it when it is not wanted. Never throws. */
    static void sync(Context context) {
        try {
            Context app = context.getApplicationContext();
            AttendanceStore store = new AttendanceStore(app);
            if (!AttendanceLogic.keepAliveWanted(store.enrolled(), store.autoOn(), AttendanceGeofence.problem(app))) {
                stop(app);
                return;
            }
            if (running) return;
            try {
                ContextCompat.startForegroundService(app, new Intent(app, AttendanceKeepAliveService.class));
            } catch (Exception e) {
                // ForegroundServiceStartNotAllowedException (API 31+), SecurityException, anything else: tell the journal, never crash.
                recordFailure(store, e);
            }
        } catch (Exception ignored) {
            // the anchor is a convenience; nothing here may take the app down
        }
    }

    /** Stops the anchor (and with it the notice). Safe to call at any time. */
    static void stop(Context context) {
        try {
            Context app = context.getApplicationContext();
            app.stopService(new Intent(app, AttendanceKeepAliveService.class));
        } catch (Exception ignored) {
            // not running, or Android would not say: nothing to stop
        }
    }

    private static void recordFailure(AttendanceStore store, Throwable t) {
        long now = System.currentTimeMillis();
        if (!AttendanceLogic.shouldJournalKeepAliveFailure(store.keepAliveFailedAt(), now)) return;
        store.setKeepAliveFailedAt(now);
        store.addJournalResult("keepalive_failed", null, AttendanceLogic.keepAliveFailure(t), now);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        AttendanceStore store = new AttendanceStore(this);
        try {
            // Android requires the notification straight away after startForegroundService(), so it comes before any other check.
            // ServiceCompat passes the type from API 29 on and ignores it before (minSdk is 24).
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } catch (Exception e) {
            recordFailure(store, e);
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        if (!AttendanceLogic.keepAliveWanted(store.enrolled(), store.autoOn(), AttendanceGeofence.problem(this))) {
            // The situation changed between the request and now (signed out, switched off, a permission taken away).
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private Notification notification() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.keepalive_channel_name), NotificationManager.IMPORTANCE_MIN);
            channel.setDescription(getString(R.string.keepalive_channel_description));
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = open == null ? null : PendingIntent.getActivity(this, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_dua)
            .setContentText(getString(R.string.keepalive_text))
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(tap)
            .build();
    }
}
