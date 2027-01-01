package ch.duartesantos.opengym;

import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * The file the app was opened with: a plan, or recipes and foods, that someone sent (the intent
 * filters in AndroidManifest.xml). lib/open-file.js takes its text; what it is, and whether to
 * add it, is decided there and by the user.
 *
 * The file waits here until the page asks for it, since on a cold start the page is not loaded yet
 * when the intent arrives. Each one is handed over once.
 */
@CapacitorPlugin(name = "OpenFile")
public class OpenFilePlugin extends Plugin {

    // A plan can carry the pictures of the user's own exercises; anything past this is not ours.
    private static final int MAX_BYTES = 20 * 1024 * 1024;

    private Uri waiting = null;

    /** Called for the intent that starts the app and for every one while it is running. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        Uri uri = fileOf(intent);
        if (uri == null) return;
        synchronized (this) { waiting = uri; }
        notifyListeners("file", new JSObject());
    }

    @SuppressWarnings("deprecation")   // the typed getParcelableExtra only exists from API 33
    private static Uri fileOf(Intent intent) {
        // Reopened from the recent apps: Android repeats the intent of a file already dealt with.
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Object stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream instanceof Uri) uri = (Uri) stream;
        }
        // content: only. A file: path could point inside the app's own private folder.
        return uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) ? uri : null;
    }

    /** { text } of the file waiting, { error } if it cannot be read, or nothing when there is none. */
    @PluginMethod
    public void take(PluginCall call) {
        Uri uri;
        synchronized (this) { uri = waiting; waiting = null; }
        JSObject r = new JSObject();
        if (uri == null) { call.resolve(r); return; }
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while (in != null && (n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BYTES) { r.put("error", "too-big"); call.resolve(r); return; }
            }
            r.put("text", out.toString("UTF-8"));
        } catch (Exception e) {
            r.put("error", "unreadable");
        }
        call.resolve(r);
    }
}
