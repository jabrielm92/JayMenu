package app.jaymenu.pos;

import android.app.Activity;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** App settings: server address, start page, network printer, test prints. */
public class SettingsActivity extends Activity {
    private Prefs prefs;
    private EditText server, start, host, port;
    private TextView status;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = new Prefs(this);
        int pad = dp(24);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("JayMenu POS settings");
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        col.addView(note("App version " + BuildConfig.VERSION_NAME + " · built-in printer: "
            + (Printers.get(this).hasBuiltin() ? "found" : "not found (yet)")));

        col.addView(heading("Server"));
        server = field(col, "JayMenu address", prefs.server(), InputType.TYPE_TEXT_VARIATION_URI);
        start = field(col, "Start page", prefs.startPath(), InputType.TYPE_TEXT_VARIATION_URI);
        col.addView(note("Start page: /order/big-demo-diner = order screen, /stores/big-demo-diner/categories = Menu Editor."));

        col.addView(heading("Network printer (Wi-Fi / LAN)"));
        host = field(col, "Printer IP address, e.g. 10.15.101.112", prefs.printerHost(), InputType.TYPE_CLASS_TEXT);
        port = field(col, "Port (usually 9100)", String.valueOf(prefs.printerPort()), InputType.TYPE_CLASS_NUMBER);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.addView(button("Test built-in printer", false, v -> {
            status.setText("Printing on the built-in printer…");
            Printers.get(this).printBuiltin(EscPos.testPage("Built-in", "Sunmi"), this::show);
        }));
        row.addView(button("Test network printer", false, v -> {
            save();
            status.setText("Sending to " + prefs.printerHost() + ":" + prefs.printerPort() + "…");
            Printers.get(this).printNetwork(prefs.printerHost(), prefs.printerPort(),
                EscPos.testPage("Network", prefs.printerHost() + ":" + prefs.printerPort()), this::show);
        }));
        col.addView(row);

        status = new TextView(this);
        status.setTextSize(18);
        status.setPadding(0, dp(12), 0, dp(12));
        col.addView(status);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.addView(button("Save & open", true, v -> {
            save();
            setResult(RESULT_OK);
            finish();
        }));
        actions.addView(button("Back", false, v -> finish()));
        actions.addView(button("Reset to defaults", false, v -> {
            prefs.reset();
            server.setText(prefs.server());
            start.setText(prefs.startPath());
            host.setText(prefs.printerHost());
            port.setText("9100");
            status.setText("Defaults restored (not saved yet — tap Save & open).");
        }));
        col.addView(actions);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(col);
        setContentView(scroll);
    }

    private void save() {
        int p;
        try {
            p = Integer.parseInt(port.getText().toString().trim());
        } catch (NumberFormatException e) {
            p = 9100;
        }
        prefs.save(server.getText().toString(), start.getText().toString(), host.getText().toString(), p);
    }

    private void show(boolean ok, String msg) {
        status.setTextColor(ok ? 0xFF15803D : 0xFFB91C1C);
        status.setText((ok ? "✓ " : "✗ ") + msg);
    }

    private TextView heading(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(18);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(24), 0, dp(4));
        return t;
    }

    private TextView note(String s) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(14);
        t.setTextColor(0xFF737373);
        return t;
    }

    private EditText field(LinearLayout parent, String hint, String value, int type) {
        TextView label = note(hint);
        label.setPadding(0, dp(8), 0, 0);
        parent.addView(label);
        EditText e = new EditText(this);
        e.setText(value);
        e.setTextSize(20);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        parent.addView(e, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56)));
        return e;
    }

    private Button button(String text, boolean primary, android.view.View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(16);
        b.setAllCaps(false);
        b.setGravity(Gravity.CENTER);
        if (primary) {
            b.setBackgroundColor(0xFF16A34A);
            b.setTextColor(0xFFFFFFFF);
        }
        b.setOnClickListener(click);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(60));
        lp.setMargins(0, dp(8), dp(12), 0);
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
