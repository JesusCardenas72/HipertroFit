package ch.duartesantos.opengym;

import android.app.Activity;
import android.app.PendingIntent;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Google Drive sign-in for the folder sync (lib/gdrive.js, store/useStore.js).
 *
 * Google's own sign-in page refuses to run inside a WebView, so the web layer cannot get a Drive
 * token by itself. This asks Google Play services for one instead (AuthorizationClient): the
 * first time it shows the system account picker and consent screen; after that it answers
 * silently, refreshing the token as it expires. The token goes back to JavaScript, which calls
 * the Drive REST API with it directly — nothing else of Google's is bundled.
 *
 * Only the drive.file scope: the app sees the files and folder it created itself, nothing else
 * in the user's Drive. That keeps it a non-sensitive scope — no Google review of the app, and no
 * 7-day expiry of the grant. What identifies the app to Google is the OAuth client of type
 * Android in the Google Cloud project (package name + SHA-1 of the signing key): there is no
 * client id or secret in this code.
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {

    private static final Scope DRIVE_FILE = new Scope("https://www.googleapis.com/auth/drive.file");

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall pending;

    @Override
    public void load() {
        // Registered here, while the activity is still being created: an activity result
        // launcher cannot be registered once it has started.
        consent = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    private AuthorizationRequest request() {
        return AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(DRIVE_FILE))
            .build();
    }

    /**
     * { interactive } — false only ever answers silently (a token, or rejects with "consent
     * needed"); true may show Google's account picker and consent screen.
     * Resolves { accessToken }.
     */
    @PluginMethod
    public void authorize(PluginCall call) {
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        Activity activity = getActivity();
        Identity.getAuthorizationClient(activity)
            .authorize(request())
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) { resolveWith(call, result); return; }
                if (!interactive) { call.reject("consent needed", "CONSENT"); return; }
                PendingIntent pi = result.getPendingIntent();
                if (pi == null) { call.reject("no consent screen"); return; }
                if (pending != null) pending.reject("superseded");
                pending = call;
                call.setKeepAlive(true);
                consent.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
            })
            .addOnFailureListener(e -> call.reject(describe(e), "FAILED", e));
    }

    private void onConsent(ActivityResult r) {
        PluginCall call = pending;
        pending = null;
        if (call == null) return;
        call.setKeepAlive(false);
        if (r.getResultCode() != Activity.RESULT_OK || r.getData() == null) {
            call.reject("cancelled", "CANCELLED");
            return;
        }
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getActivity())
                .getAuthorizationResultFromIntent(r.getData());
            resolveWith(call, result);
        } catch (ApiException e) {
            call.reject(describe(e), "FAILED", e);
        }
    }

    private void resolveWith(PluginCall call, AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null) { call.reject("no token"); return; }
        JSObject o = new JSObject();
        o.put("accessToken", token);
        call.resolve(o);
    }

    // The status code says what went wrong in a way the Settings row can show: 10 is
    // DEVELOPER_ERROR — the Android OAuth client is missing or its SHA-1 / package do not match.
    private static String describe(Exception e) {
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            if (code == 10) return "Google rejected this app (DEVELOPER_ERROR 10): check the Android OAuth client — package and SHA-1";
            return "Google error " + code + ": " + e.getMessage();
        }
        return e.getMessage() == null ? e.toString() : e.getMessage();
    }
}
