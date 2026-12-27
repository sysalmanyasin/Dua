package com.duapharma.dua;

import android.content.Context;
import androidx.security.crypto.EncryptedSharedPreferences;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Runs the real sender and queue against a pretend server. Argument: the scenario. Prints what was received and what is left. */
public class SenderCheck {
    static final List<String> RECEIVED = new CopyOnWriteArrayList<>();
    static final CountDownLatch FIRST_ARRIVED = new CountDownLatch(1);
    static final CountDownLatch ANSWER = new CountDownLatch(1);

    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(protocol -> !protocol.equals("https") ? null : new URLStreamHandler() {
            protected URLConnection openConnection(URL url) { return new Pretend(url); }
        });
        Context context = new Context();
        EncryptedSharedPreferences.VALUES.put("user_id", "u");
        EncryptedSharedPreferences.VALUES.put("auto", true);
        EncryptedSharedPreferences.VALUES.put("device_id", "d");
        EncryptedSharedPreferences.VALUES.put("secret", "s");
        EncryptedSharedPreferences.VALUES.put("endpoint", args[1]);
        AttendanceStore store = new AttendanceStore(context);
        boolean overlapping = args[0].equals("overlap");
        int waiting = overlapping ? 3 : AttendanceLogic.QUEUE_MAX;
        for (int i = 0; i < waiting; i++) store.queueAdd(event(i));

        Thread first = new Thread(() -> AttendanceSender.flush(context));
        first.start();
        FIRST_ARRIVED.await(5, TimeUnit.SECONDS);
        Thread second = new Thread(() -> AttendanceSender.flush(context));
        if (overlapping) second.start();
        else store.queueAdd(event(waiting)); // a new event while the oldest is on its way and the queue is full
        Thread.sleep(500);
        ANSWER.countDown();
        first.join();
        second.join();
        while (!AttendanceSender.flush(context)) {}
        System.out.println(String.join(",", RECEIVED));
        System.out.println(store.queueSize());
    }

    static JSONObject event(int i) throws Exception {
        return new JSONObject().put("event_id", "e" + i).put("kind", "in").put("at", i);
    }

    static final class Pretend extends HttpURLConnection {
        private final ByteArrayOutputStream body = new ByteArrayOutputStream();

        Pretend(URL url) { super(url); }

        public OutputStream getOutputStream() { return body; }

        public int getResponseCode() {
            try {
                RECEIVED.add(new JSONObject(body.toString("UTF-8")).optString("event_id"));
                FIRST_ARRIVED.countDown();
                ANSWER.await(5, TimeUnit.SECONDS);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            return 200;
        }

        public InputStream getInputStream() { return new ByteArrayInputStream("{\"status\":\"accepted\"}".getBytes(StandardCharsets.UTF_8)); }
        public void connect() {}
        public void disconnect() {}
        public boolean usingProxy() { return false; }
    }
}
