package app.jaymenu.pos;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.List;

/** App settings: server address, printers (built-in + network: search / add / test / default / remove). */
public class SettingsActivity extends Activity {
    private Prefs prefs;
    private Printers printers;
    private EditText server, start, addIp;
    private LinearLayout printerList, foundList;
    private TextView status;
    private Button searchButton;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = new Prefs(this);
        printers = Printers.get(this);
        int pad = dp(24);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(pad, pad, pad, pad);

        LinearLayout top = row();
        TextView title = new TextView(this);
        title.setText("JayMenu POS settings");
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(button("Back to JayMenu", true, v -> finish()));
        col.addView(top);
        col.addView(note("App version " + BuildConfig.VERSION_NAME));

        status = new TextView(this);
        status.setTextSize(18);
        status.setPadding(0, dp(12), 0, 0);
        col.addView(status);

        // ----- Printers -----
        col.addView(heading("Printers"));
        col.addView(note("Orders print on the default printer (Save & print, and Print in Recent orders)."));
        printerList = new LinearLayout(this);
        printerList.setOrientation(LinearLayout.VERTICAL);
        col.addView(printerList);

        col.addView(heading("Add a network printer"));
        col.addView(note("The printer must be on the same Wi-Fi / network as this device."));
        searchButton = button("Search for printers", true, v -> search());
        col.addView(searchButton);
        foundList = new LinearLayout(this);
        foundList.setOrientation(LinearLayout.VERTICAL);
        col.addView(foundList);

        LinearLayout manual = row();
        addIp = new EditText(this);
        addIp.setHint("Or type its IP address, e.g. 192.168.1.50");
        addIp.setTextSize(18);
        addIp.setSingleLine(true);
        addIp.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        manual.addView(addIp, new LinearLayout.LayoutParams(0, dp(56), 1));
        manual.addView(button("Add", false, v -> addTyped()));
        col.addView(manual);

        // ----- Server -----
        col.addView(heading("Server"));
        server = field(col, "JayMenu address", prefs.server());
        start = field(col, "Start page", prefs.startPath());
        col.addView(note("/order = order screen of the menu selected in JayMenu (switch it on the order screen), /stores = all menus."));
        LinearLayout actions = row();
        actions.addView(button("Save & reload JayMenu", false, v -> {
            prefs.saveServer(server.getText().toString(), start.getText().toString());
            setResult(RESULT_OK);
            finish();
        }));
        actions.addView(button("Reset everything", false, v -> new AlertDialog.Builder(this)
            .setTitle("Reset all settings?")
            .setMessage("Removes added printers and restores the default server.")
            .setPositiveButton("Reset", (d, w) -> {
                prefs.reset();
                server.setText(prefs.server());
                start.setText(prefs.startPath());
                renderPrinters();
                show(true, "Settings reset");
            })
            .setNegativeButton("Cancel", null)
            .show()));
        col.addView(actions);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(col);
        setContentView(scroll);
        renderPrinters();
    }

    // ----- Printer list -----

    private void renderPrinters() {
        printerList.removeAllViews();
        String def = prefs.defaultPrinter();
        printerList.addView(printerRow("Built-in printer", printers.hasBuiltin() ? "In this device" : "In this device (not found yet)", Prefs.BUILTIN, def, false));
        for (Prefs.NetPrinter p : prefs.printers()) printerRow(p, def);
    }

    private void printerRow(Prefs.NetPrinter p, String def) {
        printerList.addView(printerRow(p.name, p.id(), p.id(), def, true));
    }

    private View printerRow(String name, String detail, String id, String def, boolean removable) {
        LinearLayout r = row();
        r.setPadding(0, dp(8), 0, dp(8));
        LinearLayout text = new LinearLayout(this);
        text.setOrientation(LinearLayout.VERTICAL);
        TextView n = new TextView(this);
        n.setText(name + (id.equals(def) ? "   ★ Default" : ""));
        n.setTextSize(20);
        n.setTypeface(Typeface.DEFAULT_BOLD);
        text.addView(n);
        text.addView(note(detail));
        r.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        r.addView(button("Test print", false, v -> {
            status.setTextColor(0xFF525252);
            status.setText("Printing a test page on " + name + "…");
            boolean builtin = Prefs.BUILTIN.equals(id);
            printers.print(id, EscPos.testPage(builtin ? "Built-in" : name, builtin ? "Sunmi" : id), this::show);
        }));
        if (!id.equals(def)) {
            r.addView(button("Make default", false, v -> {
                prefs.setDefaultPrinter(id);
                renderPrinters();
                show(true, name + " is now the default printer");
            }));
        }
        if (removable) {
            r.addView(button("Remove", false, v -> new AlertDialog.Builder(this)
                .setTitle("Remove " + name + "?")
                .setMessage(detail)
                .setPositiveButton("Remove", (d, w) -> {
                    prefs.removePrinter(id);
                    renderPrinters();
                    renderFound(lastFound);
                    show(true, name + " removed");
                })
                .setNegativeButton("Cancel", null)
                .show()));
        }
        return r;
    }

    // ----- Search / add -----

    private List<String> lastFound;

    private void search() {
        searchButton.setEnabled(false);
        searchButton.setText("Searching… (up to 30 seconds)");
        foundList.removeAllViews();
        status.setTextColor(0xFF525252);
        status.setText("Looking for printers on this network…");
        printers.search(9100, (ip, hosts) -> {
            searchButton.setEnabled(true);
            searchButton.setText("Search again");
            if (ip == null) {
                show(false, "This device isn't on a network (check Wi-Fi)");
                return;
            }
            lastFound = hosts;
            renderFound(hosts);
            show(!hosts.isEmpty(), hosts.isEmpty()
                ? "No printers found on " + ip.substring(0, ip.lastIndexOf('.')) + ".x — check the printer is on and on this network, or type its IP"
                : "Found " + hosts.size() + " printer" + (hosts.size() == 1 ? "" : "s"));
        });
    }

    private void renderFound(List<String> hosts) {
        foundList.removeAllViews();
        if (hosts == null) return;
        for (String host : hosts) {
            LinearLayout r = row();
            TextView t = new TextView(this);
            t.setText(host + "  (port 9100)");
            t.setTextSize(18);
            r.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            if (prefs.printer(host + ":9100") != null) r.addView(note("Added"));
            else r.addView(button("Add", true, v -> add(host, 9100)));
            foundList.addView(r);
        }
    }

    private void addTyped() {
        String s = addIp.getText().toString().trim();
        if (s.isEmpty()) return;
        String host = s;
        int port = 9100;
        if (s.contains(":")) {
            host = s.substring(0, s.indexOf(':'));
            try {
                port = Integer.parseInt(s.substring(s.indexOf(':') + 1));
            } catch (NumberFormatException e) {
                show(false, "Port must be a number, e.g. 192.168.1.50:9100");
                return;
            }
        }
        if (!host.matches("[0-9A-Za-z.-]+")) {
            show(false, "That doesn't look like an IP address");
            return;
        }
        addIp.setText("");
        add(host, port);
    }

    private void add(String host, int port) {
        Prefs.NetPrinter p = new Prefs.NetPrinter("Network printer " + host, host, port);
        prefs.addPrinter(p);
        renderPrinters();
        renderFound(lastFound);
        show(true, "Added " + p.id() + " — tap Test print to check it");
    }

    // ----- UI helpers -----

    private void show(boolean ok, String msg) {
        status.setTextColor(ok ? 0xFF15803D : 0xFFB91C1C);
        status.setText((ok ? "✓ " : "✗ ") + msg);
    }

    private LinearLayout row() {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        return r;
    }

    private TextView heading(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(20);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(28), 0, dp(4));
        return t;
    }

    private TextView note(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(15);
        t.setTextColor(0xFF737373);
        return t;
    }

    private EditText field(LinearLayout parent, String hint, String value) {
        TextView label = note(hint);
        label.setPadding(0, dp(8), 0, 0);
        parent.addView(label);
        EditText e = new EditText(this);
        e.setText(value);
        e.setTextSize(20);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        parent.addView(e, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));
        return e;
    }

    private Button button(String text, boolean primary, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(16);
        b.setAllCaps(false);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(20), 0, dp(20), 0);
        if (primary) {
            b.setBackgroundColor(0xFF16A34A);
            b.setTextColor(0xFFFFFFFF);
        }
        b.setOnClickListener(click);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(56));
        lp.setMargins(dp(8), dp(6), 0, dp(6));
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
