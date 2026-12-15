package app.jaymenu.pos;

import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * window.JayPOS in the web app. Only pages from the configured server can use it.
 *   JayPOS.info() → JSON string
 *   JayPOS.print(requestId, target, base64EscPos)   target: "default" | "builtin" | "host:port"
 *   JayPOS.testPrint(requestId, target)
 *   JayPOS.openSettings()
 * Results come back as window.JayPOS_onResult(requestId, ok, message).
 */
final class JsBridge {
    private final MainActivity activity;
    private final Prefs prefs;
    private final Printers printers;

    JsBridge(MainActivity activity) {
        this.activity = activity;
        this.prefs = new Prefs(activity);
        this.printers = Printers.get(activity);
    }

    private boolean allowed() {
        return activity.currentOrigin().equals(prefs.origin());
    }

    @JavascriptInterface
    public String info() {
        if (!allowed()) return "{}";
        try {
            JSONObject o = new JSONObject();
            o.put("app", "JayMenu POS");
            o.put("version", BuildConfig.VERSION_NAME);
            o.put("versionCode", BuildConfig.VERSION_CODE);
            o.put("builtinPrinter", printers.hasBuiltin());
            JSONArray list = new JSONArray();
            list.put(new JSONObject().put("id", Prefs.BUILTIN).put("name", "Built-in printer"));
            for (Prefs.NetPrinter p : prefs.printers()) list.put(new JSONObject().put("id", p.id()).put("name", p.name));
            o.put("printers", list);
            o.put("defaultPrinter", prefs.defaultPrinter());
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public void print(String requestId, String target, String base64) {
        if (!allowed()) return;
        byte[] data;
        try {
            data = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            activity.sendResult(requestId, false, "Bad print data");
            return;
        }
        // Same thread as the Test print buttons (the bridge thread is a background thread).
        activity.runOnUiThread(() -> {
            try {
                printers.print(target, data, (ok, msg) -> activity.sendResult(requestId, ok, msg));
            } catch (Throwable e) {
                activity.sendResult(requestId, false, "App error: " + e);
            }
        });
    }

    @JavascriptInterface
    public void testPrint(String requestId, String target) {
        if (!allowed()) return;
        String id = "default".equals(target) ? prefs.defaultPrinter() : target;
        boolean builtin = Prefs.BUILTIN.equals(id);
        printers.print(id, EscPos.testPage(builtin ? "Built-in" : "Network", builtin ? "Sunmi" : id), (ok, msg) -> activity.sendResult(requestId, ok, msg));
    }

    @JavascriptInterface
    public void openSettings() {
        if (!allowed()) return;
        activity.runOnUiThread(activity::openSettings);
    }
}
