package ch.duartesantos.opengym;

import android.content.Intent;
import android.health.connect.AggregateRecordsGroupedByPeriodResponse;
import android.health.connect.AggregateRecordsRequest;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.LocalTimeRangeFilter;
import android.health.connect.datatypes.StepsRecord;
import android.os.Build;
import android.os.OutcomeReceiver;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.time.LocalDate;
import java.time.Period;
import java.util.List;

/**
 * The day's steps from Health Connect (lib/phone-steps.js), where the watch's own app leaves them.
 *
 * Health Connect is part of Android from 14 on, so this uses the system's API and adds no library;
 * on an older phone it answers supported: false. Only steps are asked for, and only to read. The
 * totals are Health Connect's: it does not count twice what the phone and the watch both saw.
 */
@CapacitorPlugin(
    name = "Steps",
    permissions = @Permission(alias = "steps", strings = { "android.permission.health.READ_STEPS" })
)
public class StepsPlugin extends Plugin {

    // Not among the SDK's constants, but it is the action Android documents for this screen.
    private static final String HOME = "android.health.connect.action.HEALTH_HOME_SETTINGS";

    private static boolean supported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE;
    }

    /** { supported, granted } */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = new JSObject();
        o.put("supported", supported());
        o.put("granted", supported() && getPermissionState("steps") == PermissionState.GRANTED);
        call.resolve(o);
    }

    /** Asks for the permission, on Health Connect's own screen. Resolves like status(). */
    @PluginMethod
    public void connect(PluginCall call) {
        if (!supported() || getPermissionState("steps") == PermissionState.GRANTED) { status(call); return; }
        requestPermissionForAlias("steps", call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        status(call);
    }

    /** Health Connect's own screen: after two refusals Android no longer asks, and the permission is given
     *  there. The page of a single app is only for the system to open. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        if (!supported()) { call.reject("unsupported", "UNSUPPORTED"); return; }
        try {
            getActivity().startActivity(new Intent(HOME));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "FAILED", e);
        }
    }

    /** { from, to } → { days: { 'YYYY-MM-DD': n } }, both ends included; days with no steps are left out. */
    @PluginMethod
    public void read(PluginCall call) {
        if (!supported()) { call.reject("unsupported", "UNSUPPORTED"); return; }
        try {
            readDays(call, LocalDate.parse(call.getString("from", "")), LocalDate.parse(call.getString("to", "")));
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "FAILED", e);
        }
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private void readDays(PluginCall call, LocalDate from, LocalDate to) {
        HealthConnectManager health = getContext().getSystemService(HealthConnectManager.class);
        if (health == null) { call.reject("unavailable", "FAILED"); return; }
        AggregateRecordsRequest<Long> request = new AggregateRecordsRequest.Builder<Long>(
            new LocalTimeRangeFilter.Builder()
                .setStartTime(from.atStartOfDay())
                .setEndTime(to.plusDays(1).atStartOfDay())
                .build()
        ).addAggregationType(StepsRecord.STEPS_COUNT_TOTAL).build();
        health.aggregateGroupByPeriod(request, Period.ofDays(1), getContext().getMainExecutor(),
            new OutcomeReceiver<List<AggregateRecordsGroupedByPeriodResponse<Long>>, HealthConnectException>() {
                @Override
                public void onResult(List<AggregateRecordsGroupedByPeriodResponse<Long>> groups) {
                    JSObject days = new JSObject();
                    for (AggregateRecordsGroupedByPeriodResponse<Long> g : groups) {
                        Long n = g.get(StepsRecord.STEPS_COUNT_TOTAL);
                        if (n != null && n > 0) days.put(g.getStartTime().toLocalDate().toString(), n.longValue());
                    }
                    JSObject o = new JSObject();
                    o.put("days", days);
                    call.resolve(o);
                }

                @Override
                public void onError(HealthConnectException e) {
                    call.reject(String.valueOf(e.getMessage()), "FAILED", e);
                }
            });
    }
}
