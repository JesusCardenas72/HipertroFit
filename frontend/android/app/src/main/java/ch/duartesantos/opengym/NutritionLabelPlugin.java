package ch.duartesantos.opengym;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Point;
import android.media.ExifInterface;
import android.net.Uri;
import android.provider.MediaStore;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.moduleinstall.ModuleInstall;
import com.google.android.gms.common.moduleinstall.ModuleInstallClient;
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.File;
import java.io.IOException;

/**
 * The nutrition table of a packet, photographed and read (lib/label-camera.js).
 *
 * The phone's own camera app takes the picture, so this one asks for no camera permission; Google
 * Play services reads the text on the phone, and the picture is deleted right after. What goes back
 * is every word with its corners: which number belongs to which nutrient is decided in
 * lib/nutrition-label.js, where it can be tested.
 */
@CapacitorPlugin(name = "NutritionLabel")
public class NutritionLabelPlugin extends Plugin {

    /** Long side, in pixels, the picture is reduced to: small print stays legible, memory does not run out. */
    private static final int MAX_SIDE = 4096;

    private TextRecognizer reader;

    private TextRecognizer reader() {
        if (reader == null) reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        return reader;
    }

    @Override
    protected void handleOnDestroy() {
        if (reader != null) { reader.close(); reader = null; }
    }

    private File photo() {
        return new File(getContext().getCacheDir(), "nutrition-label.jpg");
    }

    /** Has Play services fetch the reader now, so it is there when the button is pressed. */
    @PluginMethod
    public void prepare(PluginCall call) {
        ModuleInstall.getClient(getContext())
            .installModules(ModuleInstallRequest.newBuilder().addApi(reader()).build());
        call.resolve();
    }

    /**
     * Resolves { words: [{ t, p: [x0,y0, … x3,y3] }] }, corners clockwise from the top left of the
     * word; words is null when the user came back without a picture. Rejects with DOWNLOADING
     * (before the camera opens, not after), or FAILED.
     */
    @PluginMethod
    public void capture(PluginCall call) {
        ModuleInstallClient modules = ModuleInstall.getClient(getContext());
        modules.areModulesAvailable(reader())
            .addOnSuccessListener(r -> {
                if (r.areModulesAvailable()) { shoot(call); return; }
                modules.installModules(ModuleInstallRequest.newBuilder().addApi(reader()).build());
                call.reject("The text reader is being downloaded", "DOWNLOADING");
            })
            .addOnFailureListener(e -> call.reject(String.valueOf(e.getMessage()), "FAILED", e));
    }

    private void shoot(PluginCall call) {
        try {
            File file = photo();
            file.delete();
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call, intent, "taken");
        } catch (ActivityNotFoundException | IllegalArgumentException e) {
            call.reject(String.valueOf(e.getMessage()), "FAILED", e);
        }
    }

    @ActivityCallback
    private void taken(PluginCall call, ActivityResult result) {
        // Null when Android closed the app while the camera was in front: nobody is waiting now.
        if (call == null) { photo().delete(); return; }
        if (result.getResultCode() != Activity.RESULT_OK || photo().length() == 0) {
            photo().delete();
            answer(call, null);
            return;
        }
        bridge.execute(() -> read(call));
    }

    private void read(PluginCall call) {
        InputImage image;
        try {
            image = load(photo());
        } catch (IOException | OutOfMemoryError e) {
            call.reject(String.valueOf(e.getMessage()), "FAILED");
            return;
        } finally {
            photo().delete();
        }
        reader().process(image)
            .addOnSuccessListener(text -> answer(call, words(text)))
            .addOnFailureListener(e -> call.reject(String.valueOf(e.getMessage()),
                e instanceof MlKitException && ((MlKitException) e).getErrorCode() == MlKitException.UNAVAILABLE
                    ? "DOWNLOADING" : "FAILED", e));
    }

    private static InputImage load(File file) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getPath(), o);
        int side = Math.max(o.outWidth, o.outHeight), sample = 1;
        while (side / sample > MAX_SIDE) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bitmap = BitmapFactory.decodeFile(file.getPath(), o);
        if (bitmap == null) throw new IOException("Unreadable picture");
        return InputImage.fromBitmap(bitmap, turnOf(file));
    }

    /** Degrees the camera left the picture turned by. */
    private static int turnOf(File file) throws IOException {
        switch (new ExifInterface(file.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            case ExifInterface.ORIENTATION_ROTATE_90: return 90;
            case ExifInterface.ORIENTATION_ROTATE_180: return 180;
            case ExifInterface.ORIENTATION_ROTATE_270: return 270;
            default: return 0;
        }
    }

    private static JSArray words(Text text) {
        JSArray out = new JSArray();
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                for (Text.Element word : line.getElements()) {
                    Point[] corners = word.getCornerPoints();
                    if (corners == null || corners.length != 4) continue;
                    JSArray p = new JSArray();
                    for (Point c : corners) { p.put(c.x); p.put(c.y); }
                    JSObject o = new JSObject();
                    o.put("t", word.getText());
                    o.put("p", p);
                    out.put(o);
                }
            }
        }
        return out;
    }

    private static void answer(PluginCall call, JSArray words) {
        JSObject o = new JSObject();
        o.put("words", words == null ? JSObject.NULL : words);
        call.resolve(o);
    }
}
