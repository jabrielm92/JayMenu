package app.jaymenu.pos;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

/** Settings stored on this device (App settings screen). */
final class Prefs {
    private final SharedPreferences sp;

    Prefs(Context c) {
        sp = c.getSharedPreferences("jaymenu_pos", Context.MODE_PRIVATE);
    }

    String server() {
        return trimSlash(sp.getString("server", BuildConfig.DEFAULT_SERVER));
    }

    String startPath() {
        String p = sp.getString("start", BuildConfig.DEFAULT_START);
        return p.startsWith("/") ? p : "/" + p;
    }

    String startUrl() {
        return server() + startPath();
    }

    /** scheme://host[:port] of the server — the only origin allowed to use the printer bridge. */
    String origin() {
        return originOf(server());
    }

    String printerHost() {
        return sp.getString("printerHost", BuildConfig.DEFAULT_PRINTER);
    }

    int printerPort() {
        return sp.getInt("printerPort", 9100);
    }

    void save(String server, String start, String host, int port) {
        sp.edit()
            .putString("server", trimSlash(server.trim()))
            .putString("start", start.trim().isEmpty() ? BuildConfig.DEFAULT_START : start.trim())
            .putString("printerHost", host.trim())
            .putInt("printerPort", port)
            .apply();
    }

    void reset() {
        sp.edit().clear().apply();
    }

    static String originOf(String url) {
        if (url == null) return "";
        Uri u = Uri.parse(url);
        if (u.getScheme() == null || u.getHost() == null) return "";
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    private static String trimSlash(String s) {
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }
}
