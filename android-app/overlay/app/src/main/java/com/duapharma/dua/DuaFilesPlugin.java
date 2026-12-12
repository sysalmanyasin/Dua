package com.duapharma.dua;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.widget.Toast;
import androidx.annotation.RequiresApi;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Three jobs the Android WebView cannot do for the web page (js/shared/nativeFiles.js calls them):
 *  - saveFile: put a file the page built in memory (a PDF, CSV or XLSX) into the phone's Downloads folder,
 *  - openFile: show such a file in the phone's own viewer (a PDF reader, a spreadsheet app) or offer to share it,
 *  - openUrl: open a web, mail or phone link outside Dua.
 * Only the live Dua site can call it (capacitor.config.json: server.url + allowNavigation). Files are never sent anywhere.
 */
@CapacitorPlugin(name = "DuaFiles")
public class DuaFilesPlugin extends Plugin {

    private static final int MAX_BASE64_CHARS = 40_000_000; // about 30 MB of file
    private static final long KEEP_MS = 24L * 60 * 60 * 1000; // opened copies are tidied away after a day

    // ───── saved to Downloads ─────

    @PluginMethod
    public void saveFile(PluginCall call) {
        byte[] bytes = bytesOf(call);
        if (bytes == null) return;
        String name = safeName(call.getString("name"));
        String mime = safeMime(call.getString("mime"));
        if (Build.VERSION.SDK_INT < 29) {
            // Writing to Downloads on Android 9 and older needs a storage permission Dua does not ask for.
            // The viewer (or the share sheet) it opens in can save the file.
            openBytes(call, name, mime, bytes);
            return;
        }
        try {
            saveToDownloads(name, mime, bytes);
            say("Saved to Downloads: " + name);
            JSObject result = new JSObject();
            result.put("saved", true);
            call.resolve(result);
        } catch (IOException | RuntimeException e) {
            call.reject("Could not save the file: " + e.getMessage());
        }
    }

    @RequiresApi(api = 29)
    private void saveToDownloads(String name, String mime, byte[] bytes) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri item = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values); // a name already there becomes "name (1)"
        if (item == null) throw new IOException("Downloads is not available");
        try (OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("Downloads is not available");
            out.write(bytes);
        }
    }

    // ───── shown in the phone's own viewer ─────

    @PluginMethod
    public void openFile(PluginCall call) {
        byte[] bytes = bytesOf(call);
        if (bytes == null) return;
        openBytes(call, safeName(call.getString("name")), safeMime(call.getString("mime")), bytes);
    }

    private void openBytes(PluginCall call, String name, String mime, byte[] bytes) {
        try {
            Context context = getContext();
            File dir = new File(context.getCacheDir(), "shared");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No room to keep the file");
            tidy(dir);
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
            Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                getActivity().startActivity(view);
            } catch (ActivityNotFoundException noViewer) {
                // no app on the phone opens this kind of file: offer to send it to one that can keep it (Drive, WhatsApp, Files)
                Intent send = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(Intent.createChooser(send, name));
            }
            call.resolve();
        } catch (IOException | RuntimeException e) {
            call.reject("Could not open the file: " + e.getMessage());
        }
    }

    private static void tidy(File dir) {
        File[] old = dir.listFiles();
        if (old == null) return;
        long limit = System.currentTimeMillis() - KEEP_MS;
        for (File f : old) if (f.lastModified() < limit) f.delete();
    }

    // ───── links ─────

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        Uri uri = url == null ? null : Uri.parse(url);
        String scheme = uri == null ? null : uri.getScheme();
        boolean ok = scheme != null && (scheme.equalsIgnoreCase("https") || scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("mailto") || scheme.equalsIgnoreCase("tel"));
        if (!ok) {
            call.reject("This kind of link cannot be opened");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app on this phone can open this link");
        }
    }

    // ───── helpers ─────

    private byte[] bytesOf(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty() || data.length() > MAX_BASE64_CHARS) {
            call.reject("There is no file to use, or it is too large");
            return null;
        }
        try {
            return Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("The file data is not valid");
            return null;
        }
    }

    /** Letters, digits and . _ - space only, so a name can never point outside the folder it is written to. */
    static String safeName(String raw) {
        String n = raw == null ? "" : raw.replaceAll("[^A-Za-z0-9._ -]", "_").trim().replaceAll("^\\.+", "");
        if (n.isEmpty()) n = "dua-file";
        return n.length() > 100 ? n.substring(n.length() - 100) : n; // the end is kept: it holds the extension
    }

    static String safeMime(String raw) {
        String m = raw == null ? "" : raw.trim().toLowerCase();
        return m.matches("[a-z0-9.+-]+/[a-z0-9.+-]+") ? m : "application/octet-stream";
    }

    private void say(String message) {
        new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show());
    }
}
