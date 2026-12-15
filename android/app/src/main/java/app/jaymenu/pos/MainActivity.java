package app.jaymenu.pos;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

/** Full-screen JayMenu (order screen + Menu Editor) in a WebView, with the printer bridge. */
public class MainActivity extends Activity {
    private static final int SETTINGS = 1;
    private WebView web;
    private Prefs prefs;
    private volatile String origin = "";

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = new Prefs(this);
        Printers.get(this); // bind the Sunmi printer early
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(0xFFFFFFFF);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100); // ignore the system font size so the POS layout stays as designed
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " JayMenuPOS/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new JsBridge(this), "JayPOS");
        web.setWebViewClient(new Client());
        setContentView(web);

        if (state != null) web.restoreState(state);
        else web.loadUrl(prefs.startUrl());
    }

    String currentOrigin() {
        return origin;
    }

    void openSettings() {
        startActivityForResult(new Intent(this, SettingsActivity.class), SETTINGS);
    }

    /** Hands a print result back to the page: window.JayPOS_onResult(id, ok, message). */
    void sendResult(String requestId, boolean ok, String message) {
        runOnUiThread(() -> web.evaluateJavascript(
            "window.JayPOS_onResult && window.JayPOS_onResult(" + JSONObject.quote(requestId) + "," + ok + "," + JSONObject.quote(message) + ")",
            null));
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SETTINGS && result == RESULT_OK) web.loadUrl(prefs.startUrl());
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    private void showOffline(String why) {
        String html = "<html><head><meta name=viewport content='width=device-width'><style>"
            + "body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:90vh;color:#333}"
            + "a{display:inline-block;margin:8px;padding:14px 28px;border-radius:8px;background:#16a34a;color:#fff;text-decoration:none;font-weight:bold}"
            + "a.alt{background:#e5e5e5;color:#333}</style></head><body>"
            + "<h2>Can't reach JayMenu</h2><p>" + android.text.Html.escapeHtml(prefs.server()) + "</p><p style='color:#888'>" + android.text.Html.escapeHtml(why) + "</p>"
            + "<div><a href='jaymenu://retry'>Try again</a><a class=alt href='jaymenu://settings'>App settings</a></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if ("jaymenu".equals(u.getScheme())) {
                if ("settings".equals(u.getHost())) openSettings();
                else view.loadUrl(prefs.startUrl());
                return true;
            }
            if (Prefs.originOf(u.toString()).equals(prefs.origin())) return false;
            // Other sites open outside the POS app.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (Exception ignored) {
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            origin = Prefs.originOf(url);
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            origin = Prefs.originOf(url); // client-side navigations (Next.js links)
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame()) showOffline(String.valueOf(err.getDescription()));
        }
    }
}
