package app.jaymenu.pos;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** Minimal ESC/POS builder (80mm = 48 characters per line in the normal font). */
final class EscPos {
    static final int WIDTH = 48;
    private final ByteArrayOutputStream out = new ByteArrayOutputStream();

    EscPos init() { return raw(0x1B, 0x40); }
    EscPos center() { return raw(0x1B, 0x61, 1); }
    EscPos left() { return raw(0x1B, 0x61, 0); }
    EscPos bold(boolean on) { return raw(0x1B, 0x45, on ? 1 : 0); }
    /** 1..8 times normal width/height. */
    EscPos size(int w, int h) { return raw(0x1D, 0x21, ((w - 1) << 4) | (h - 1)); }
    EscPos feed(int lines) { return raw(0x1B, 0x64, lines); }
    /** Feed past the cutter and cut. */
    EscPos cut() { return raw(0x1D, 0x56, 66, 0); }

    EscPos line(String s) {
        text(s);
        return raw(0x0A);
    }

    EscPos rule() { return line("-".repeat(WIDTH)); }

    /** Left text and right text on one line. */
    EscPos pair(String l, String r) {
        int space = Math.max(1, WIDTH - l.length() - r.length());
        return line(l + " ".repeat(space) + r);
    }

    EscPos text(String s) {
        // Printers default to a plain code page: keep it to ASCII.
        StringBuilder b = new StringBuilder();
        for (char c : s.toCharArray()) b.append(c < 128 ? c : '?');
        byte[] bytes = b.toString().getBytes(StandardCharsets.US_ASCII);
        out.write(bytes, 0, bytes.length);
        return this;
    }

    EscPos raw(int... bytes) {
        for (int x : bytes) out.write(x);
        return this;
    }

    byte[] bytes() { return out.toByteArray(); }

    /** The page printed by the Test buttons in App settings. */
    static byte[] testPage(String printerName, String detail) {
        String now = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", java.util.Locale.US).format(new java.util.Date());
        return new EscPos().init()
            .center().bold(true).size(2, 2).line("JayMenu POS").size(1, 1).bold(false)
            .line("Test print").feed(1)
            .left().rule()
            .pair("Printer", printerName)
            .pair("Connection", detail)
            .pair("App version", BuildConfig.VERSION_NAME)
            .pair("Printed", now)
            .rule()
            .center().line("If you can read this, printing works.")
            .feed(4).cut()
            .bytes();
    }
}
