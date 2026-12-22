package ch.duartesantos.opengym;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

/**
 * Product barcodes for the food diary (lib/scanner.js).
 *
 * Google Play services shows its own scanning screen and hands back only the number: the app
 * never sees the camera picture, so it asks for no camera permission and bundles no reader. Play
 * services downloads that screen once; the manifest asks for it when the app is installed.
 */
@CapacitorPlugin(name = "BarcodeScanner")
public class BarcodeScannerPlugin extends Plugin {

    /**
     * Resolves { code }, null when the user closed the scanner. Rejects with DOWNLOADING while
     * Play services is still fetching the scanner, or FAILED.
     */
    @PluginMethod
    public void scan(PluginCall call) {
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_UPC_A)
            .enableAutoZoom()
            .build();
        GmsBarcodeScanning.getClient(getActivity(), options)
            .startScan()
            .addOnSuccessListener(barcode -> answer(call, barcode.getRawValue()))
            .addOnCanceledListener(() -> answer(call, null))
            .addOnFailureListener(e -> {
                int code = e instanceof MlKitException ? ((MlKitException) e).getErrorCode() : 0;
                if (code == MlKitException.CODE_SCANNER_CANCELLED) { answer(call, null); return; }
                call.reject(String.valueOf(e.getMessage()),
                    code == MlKitException.UNAVAILABLE ? "DOWNLOADING" : "FAILED", e);
            });
    }

    private static void answer(PluginCall call, String code) {
        JSObject o = new JSObject();
        o.put("code", code == null ? JSObject.NULL : code);
        call.resolve(o);
    }
}
