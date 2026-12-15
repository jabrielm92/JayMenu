package app.jaymenu.pos;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Settings stored on this device (App settings screen). */
final class Prefs {
    static final String BUILTIN = "builtin";

    /** A network ESC/POS printer. id = "host:port". */
    static final class NetPrinter {
        final String name, host;
        final int port;

        NetPrinter(String name, String host, int port) {
            this.name = name;
            this.host = host;
            this.port = port;
        }

        String id() {
            return host + ":" + port;
        }
    }

    private final SharedPreferences sp;

    Prefs(Context c) {
        sp = c.getSharedPreferences("jaymenu_pos", Context.MODE_PRIVATE);
    }

    String server() {
        return trimSlash(sp.getString("server", BuildConfig.DEFAULT_SERVER));
    }

    String startPath() {
        String p = sp.getString("start", BuildConfig.DEFAULT_START);
        // Up to v1.2 the start page was the demo menu; /order now opens the menu selected in JayMenu.
        if (p.equals("/order/big-demo-diner")) p = BuildConfig.DEFAULT_START;
        return p.startsWith("/") ? p : "/" + p;
    }

    String startUrl() {
        return server() + startPath();
    }

    /** scheme://host[:port] of the server — the only origin allowed to use the printer bridge. */
    String origin() {
        return originOf(server());
    }

    void saveServer(String server, String start) {
        sp.edit()
            .putString("server", trimSlash(server.trim()))
            .putString("start", start.trim().isEmpty() ? BuildConfig.DEFAULT_START : start.trim())
            .apply();
    }

    // ----- Printers -----

    List<NetPrinter> printers() {
        List<NetPrinter> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(sp.getString("printers", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                out.add(new NetPrinter(o.optString("name", "Network printer"), o.getString("host"), o.optInt("port", 9100)));
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    NetPrinter printer(String id) {
        for (NetPrinter p : printers()) if (p.id().equals(id)) return p;
        return null;
    }

    void addPrinter(NetPrinter p) {
        List<NetPrinter> list = printers();
        list.removeIf(x -> x.id().equals(p.id()));
        list.add(p);
        writePrinters(list);
    }

    void removePrinter(String id) {
        List<NetPrinter> list = printers();
        list.removeIf(x -> x.id().equals(id));
        writePrinters(list);
        if (id.equals(defaultPrinter())) setDefaultPrinter(BUILTIN);
    }

    /** "builtin" or a network printer id. */
    String defaultPrinter() {
        String id = sp.getString("defaultPrinter", BUILTIN);
        return BUILTIN.equals(id) || printer(id) != null ? id : BUILTIN;
    }

    void setDefaultPrinter(String id) {
        sp.edit().putString("defaultPrinter", id).apply();
    }

    private void writePrinters(List<NetPrinter> list) {
        JSONArray a = new JSONArray();
        try {
            for (NetPrinter p : list) a.put(new JSONObject().put("name", p.name).put("host", p.host).put("port", p.port));
        } catch (Exception ignored) {
        }
        sp.edit().putString("printers", a.toString()).apply();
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
