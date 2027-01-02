package com.duapharma.claimcheck;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/** Starts a check every two hours, on the even hours of the phone's clock. */
public class Daily extends BroadcastReceiver {
    private static final String RUN = "com.duapharma.claimcheck.RUN";

    static void schedule(Context context) {
        // Fixed slots, so opening the app does not push the next run back.
        Calendar next = Calendar.getInstance();
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        next.add(Calendar.HOUR_OF_DAY, 2 - next.get(Calendar.HOUR_OF_DAY) % 2);
        PendingIntent run = PendingIntent.getBroadcast(context, 0,
                new Intent(context, Daily.class).setAction(RUN),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent show = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
        // An alarm-clock alarm fires on time even when the phone is idle.
        context.getSystemService(AlarmManager.class)
                .setAlarmClock(new AlarmManager.AlarmClockInfo(next.getTimeInMillis(), show), run);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        // Also called after a restart or an update, which clear alarms.
        schedule(context);
        if (RUN.equals(intent.getAction())) {
            context.startForegroundService(new Intent(context, CheckService.class));
        }
    }
}
