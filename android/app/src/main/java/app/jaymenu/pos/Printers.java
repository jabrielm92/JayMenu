package app.jaymenu.pos;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.sunmi.peripheral.printer.InnerPrinterCallback;
import com.sunmi.peripheral.printer.InnerPrinterManager;
import com.sunmi.peripheral.printer.InnerResultCallback;
import com.sunmi.peripheral.printer.SunmiPrinterService;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The built-in Sunmi printer and network (Wi-Fi / LAN) ESC/POS printers on port 9100. */
final class Printers {
    interface Done {
        void done(boolean ok, String message);
    }

    private static Printers instance;
    private static final String TAG = "JayMenuPrinters";
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile SunmiPrinterService sunmi;

    static synchronized Printers get(Context c) {
        if (instance == null) instance = new Printers(c.getApplicationContext());
        return instance;
    }

    private Printers(Context app) {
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
        try {
            s.sendRAWData(data, new InnerResultCallback() {
                @Override public void onRunResult(boolean ok) { reply(done, ok, ok ? "Printed" : "Built-in printer did not print"); }
                @Override public void onReturnString(String result) {}
                @Override public void onRaiseException(int code, String msg) { reply(done, false, "Built-in printer: " + msg + " (" + code + ")"); }
                @Override public void onPrintResult(int code, String msg) {}
            });
        } catch (Throwable e) {
            reply(done, false, "Built-in printer: " + e.getMessage());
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

    private void reply(Done done, boolean ok, String message) {
        main.post(() -> done.done(ok, message));
    }
}
