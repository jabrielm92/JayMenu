package app.jaymenu.pos;

import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONObject;

/**
 * window.JayPOS in the web app. Only pages from the configured server can use it.
 *   JayPOS.info() → JSON string
 *   JayPOS.print(requestId, target, base64EscPos)   target: "builtin" | "network" | "host:port"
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
            String host = prefs.printerHost();
            o.put("networkPrinter", host.isEmpty() ? JSONObject.NULL : host + ":" + prefs.printerPort());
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
        send(requestId, target, data);
    }

    @JavascriptInterface
    public void testPrint(String requestId, String target) {
        if (!allowed()) return;
        boolean builtin = "builtin".equals(target);
        send(requestId, target, EscPos.testPage(builtin ? "Built-in" : "Network", builtin ? "Sunmi" : targetLabel(target)));
    }

    @JavascriptInterface
    public void openSettings() {
        if (!allowed()) return;
        activity.runOnUiThread(activity::openSettings);
    }

    private String targetLabel(String target) {
        return "network".equals(target) ? prefs.printerHost() + ":" + prefs.printerPort() : target;
    }

    private void send(String requestId, String target, byte[] data) {
        Printers.Done done = (ok, msg) -> activity.sendResult(requestId, ok, msg);
        if ("builtin".equals(target)) {
            printers.printBuiltin(data, done);
        } else if ("network".equals(target)) {
            printers.printNetwork(prefs.printerHost(), prefs.printerPort(), data, done);
        } else if (target != null && target.contains(":")) {
            String[] hp = target.split(":", 2);
            int port;
            try {
                port = Integer.parseInt(hp[1]);
            } catch (NumberFormatException e) {
                done.done(false, "Bad printer address " + target);
                return;
            }
            printers.printNetwork(hp[0], port, data, done);
        } else {
            done.done(false, "Unknown printer " + target);
        }
    }
}
