package app.jaymenu.pos;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.sunmi.peripheral.printer.InnerPrinterCallback;
import com.sunmi.peripheral.printer.InnerPrinterManager;
import com.sunmi.peripheral.printer.InnerResultCallback;
import com.sunmi.peripheral.printer.SunmiPrinterService;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** The built-in Sunmi printer and network (Wi-Fi / LAN) ESC/POS printers on port 9100. */
final class Printers {
    interface Done {
        void done(boolean ok, String message);
    }

    interface Found {
        /** ip = this device's address (null if not on a network); hosts = printers answering on the port. */
        void found(String ip, List<String> hosts);
    }

    private static Printers instance;
    private static final String TAG = "JayMenuPrinters";
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context app;
    private volatile SunmiPrinterService sunmi;

    static synchronized Printers get(Context c) {
        if (instance == null) instance = new Printers(c.getApplicationContext());
        return instance;
    }

    private Printers(Context app) {
        this.app = app;
        try {
            InnerPrinterManager.getInstance().bindService(app, new InnerPrinterCallback() {
                @Override protected void onConnected(SunmiPrinterService service) { sunmi = service; }
                @Override protected void onDisconnected() { sunmi = null; }
            });
        } catch (Throwable e) {
            Log.i(TAG, "No Sunmi printer service: " + e);
        }
    }

    boolean hasBuiltin() {
        return sunmi != null;
    }

    void printBuiltin(byte[] data, Done done) {
        SunmiPrinterService s = sunmi;
        if (s == null) {
            reply(done, false, "Built-in printer not found (is this a Sunmi device?)");
            return;
        }
        // Answer exactly once: the first printer callback, an error, or (if the printer service never
        // calls back) "sent" after a few seconds.
        java.util.concurrent.atomic.AtomicBoolean answered = new java.util.concurrent.atomic.AtomicBoolean(false);
        Done once = (ok, msg) -> {
            if (answered.compareAndSet(false, true)) reply(done, ok, msg);
        };
        try {
            s.sendRAWData(data, new InnerResultCallback() {
                @Override public void onRunResult(boolean ok) { once.done(ok, ok ? "Printed on the built-in printer" : "Built-in printer did not print"); }
                @Override public void onReturnString(String result) {}
                @Override public void onRaiseException(int code, String msg) { once.done(false, "Built-in printer: " + msg + " (" + code + ")"); }
                @Override public void onPrintResult(int code, String msg) { once.done(code == 0, code == 0 ? "Printed on the built-in printer" : "Built-in printer: " + msg); }
            });
            main.postDelayed(() -> once.done(true, "Sent to the built-in printer"), 8000);
        } catch (Throwable e) {
            once.done(false, "Built-in printer: " + e);
        }
    }

    void printNetwork(String host, int port, byte[] data, Done done) {
        if (host == null || host.trim().isEmpty()) {
            reply(done, false, "No network printer address set (App settings)");
            return;
        }
        net.execute(() -> {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(host.trim(), port), 4000);
                socket.setSoTimeout(4000);
                OutputStream o = socket.getOutputStream();
                o.write(data);
                o.flush();
                Thread.sleep(300); // let the printer take the bytes before closing
                reply(done, true, "Printed on " + host + ":" + port);
            } catch (Exception e) {
                reply(done, false, "Network printer " + host + ":" + port + ": " + e.getMessage());
            }
        });
    }

    /** Print to "builtin", the default printer ("default"), or a "host:port" network printer. */
    void print(String target, byte[] data, Done done) {
        Prefs prefs = new Prefs(app);
        String id = "default".equals(target) ? prefs.defaultPrinter() : target;
        if (id == null || Prefs.BUILTIN.equals(id)) {
            printBuiltin(data, done);
            return;
        }
        String[] hp = id.split(":", 2);
        int port = 9100;
        try {
            if (hp.length > 1) port = Integer.parseInt(hp[1]);
        } catch (NumberFormatException ignored) {
        }
        printNetwork(hp[0], port, data, done);
    }

    /**
     * Find network receipt printers: try every address on this device's local network (/24) for an
     * open port (9100 = raw ESC/POS printing). Takes a few seconds.
     */
    void search(int port, Found found) {
        new Thread(() -> {
            String ip = localIp();
            List<String> hosts = Collections.synchronizedList(new ArrayList<>());
            if (ip != null) {
                String base = ip.substring(0, ip.lastIndexOf('.') + 1);
                ExecutorService pool = Executors.newFixedThreadPool(48);
                for (int i = 1; i < 255; i++) {
                    String host = base + i;
                    if (host.equals(ip)) continue;
                    pool.execute(() -> {
                        try (Socket s = new Socket()) {
                            s.connect(new InetSocketAddress(host, port), 700);
                            hosts.add(host);
                        } catch (Exception ignored) {
                        }
                    });
                }
                pool.shutdown();
                try {
                    pool.awaitTermination(30, TimeUnit.SECONDS);
                } catch (InterruptedException ignored) {
                }
            }
            List<String> sorted = new ArrayList<>(hosts);
            sorted.sort((a, b) -> Integer.compare(lastOctet(a), lastOctet(b)));
            main.post(() -> found.found(ip, sorted));
        }).start();
    }

    private static int lastOctet(String ip) {
        try {
            return Integer.parseInt(ip.substring(ip.lastIndexOf('.') + 1));
        } catch (Exception e) {
            return 0;
        }
    }

    /** This device's IPv4 address on the active network (Wi-Fi or Ethernet). */
    private String localIp() {
        try {
            ConnectivityManager cm = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            LinkProperties lp = n == null ? null : cm.getLinkProperties(n);
            if (lp == null) return null;
            for (LinkAddress la : lp.getLinkAddresses()) {
                if (la.getAddress() instanceof Inet4Address && !la.getAddress().isLoopbackAddress()) return la.getAddress().getHostAddress();
            }
        } catch (Exception e) {
            Log.i(TAG, "No local address: " + e);
        }
        return null;
    }

    private void reply(Done done, boolean ok, String message) {
        main.post(() -> done.done(ok, message));
    }
}
