package com.duapharma.claimcheck;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/** Starts the check at 4 pm, phone time, every day. */
public class Daily extends BroadcastReceiver {
    private static final String RUN = "com.duapharma.claimcheck.RUN";

    static void schedule(Context context) {
        Calendar next = Calendar.getInstance();
        next.set(Calendar.HOUR_OF_DAY, 16);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis() + 60_000) next.add(Calendar.DAY_OF_MONTH, 1);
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
