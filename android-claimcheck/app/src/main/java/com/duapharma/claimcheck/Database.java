package com.duapharma.claimcheck;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;

final class Database {
    private static final String SUPABASE = "https://sdsynzsflubdxnelgthh.supabase.co";
    // Publishable key: public by design. Access is controlled by the check key.
    private static final String API_KEY = "sb_publishable_F5kuTbAAFbn6hbCGBrv7LQ_yhKicdkX";

    private Database() {
    }

    static String call(String function, JSONObject arguments) throws IOException {
        HttpURLConnection connection =
                (HttpURLConnection) new URL(SUPABASE + "/rest/v1/rpc/" + function).openConnection();
        try {
            connection.setConnectTimeout(60_000);
            connection.setReadTimeout(60_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("apikey", API_KEY);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream out = connection.getOutputStream()) {
                out.write(arguments.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = connection.getResponseCode();
            if (code == 401 || code == 403) throw new IOException("the check key is not registered yet");
            if (code != 200) throw new IOException("the database answered HTTP " + code);
            try (InputStream in = connection.getInputStream();
                 Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name())) {
                return scanner.useDelimiter("\\A").hasNext() ? scanner.next() : "";
            }
        } finally {
            connection.disconnect();
        }
    }
}
