package fm.volna.player;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;

/**
 * Перенос из Яндекс Музыки: человек сам входит на настоящем сайте Яндекса, Seele забирает только названия песен.
 * Окно работает в отдельном процессе «:yandex» со своей папкой WebView, поэтому вход Яндекса и вход Seele
 * не пересекаются. После переноса (и перед новым входом) всё в этой папке стирается. Пароль приложение не видит.
 */
public final class SeeleYandex extends Activity {
    static final int REQUEST = 4218;
    private static final String HOME = "https://music.yandex.ru/";
    private static final String LOGIN = "https://passport.yandex.ru/auth?retpath=" + Uri.encode(HOME);
    private static final String API_HOST = "api.music.yandex.ru";
    private static final String RESULT = "yandex-import.json";
    private static boolean separated;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final String key = "seele" + UUID.randomUUID().toString().replace("-", "");
    private volatile String authorization = "";
    private WebView web;
    private TextView address, progress;
    private View cover;
    private boolean reading, ending;
    private String[] text;

    // ---------- для основного окна Seele ----------
    /** Отдельная папка WebView появилась в Android 9. Без неё вход Яндекса смешался бы со входом Seele. */
    static boolean available() { return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P; }

    static void open(Activity activity, String language) {
        file(activity).delete();
        activity.startActivityForResult(new Intent(activity, SeeleYandex.class).putExtra("language", language), REQUEST);
    }
    static String status(int result, Intent data) {
        String status = result == RESULT_OK && data != null ? data.getStringExtra("status") : null;
        return status == null ? "closed" : status;
    }
    /** Список песен отдаём один раз и сразу удаляем файл. */
    static String take(Context context) {
        File file = file(context);
        try (InputStream in = new FileInputStream(file)) { return read(in); }
        catch (IOException error) { return ""; }
        finally { file.delete(); }
    }
    private static File file(Context context) { return new File(context.getCacheDir(), RESULT); }
    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        for (int size; (size = in.read(buffer)) > 0; ) out.write(buffer, 0, size);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    // ---------- окно входа ----------
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        text = words(getIntent().getStringExtra("language"));
        if (!separated) {
            try { WebView.setDataDirectorySuffix("yandex"); separated = true; }
            catch (RuntimeException error) { setResult(RESULT_OK, new Intent().putExtra("status", "failed")); finish(); return; }
        }
        build();
        // Если прошлый раз приложение закрыли посреди входа, начинаем с чистого листа.
        wipe(new Runnable() { @Override public void run() { if (!ending) web.loadUrl(LOGIN); } });
        handler.postDelayed(poll, 700);
    }

    private void build() {
        int pad = dp(16);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(9, 8, 15));

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(pad, dp(6), dp(4), dp(6));
        LinearLayout names = new LinearLayout(this);
        names.setOrientation(LinearLayout.VERTICAL);
        names.addView(label(text[0], 16, Color.WHITE));
        address = label("passport.yandex.ru", 13, Color.rgb(170, 168, 184));
        names.addView(address);
        bar.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView close = label("✕", 20, Color.WHITE);
        close.setGravity(Gravity.CENTER);
        close.setContentDescription(text[1]);
        close.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View view) { end("closed"); } });
        bar.addView(close, new LinearLayout.LayoutParams(dp(48), dp(48)));
        root.addView(bar);

        FrameLayout body = new FrameLayout(this);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // вход общий для нескольких адресов Яндекса
        web.setWebViewClient(new Client());
        body.addView(web, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout wait = new LinearLayout(this);
        wait.setOrientation(LinearLayout.VERTICAL);
        wait.setGravity(Gravity.CENTER);
        wait.setBackgroundColor(Color.rgb(9, 8, 15));
        wait.setClickable(true);
        wait.addView(new ProgressBar(this));
        progress = label(text[2], 16, Color.WHITE);
        progress.setPadding(pad, pad, pad, 0);
        progress.setGravity(Gravity.CENTER);
        wait.addView(progress);
        wait.setVisibility(View.GONE);
        cover = wait;
        body.addView(wait, new FrameLayout.LayoutParams(-1, -1));
        root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));

        // На Android 15 окно рисуется под панелями системы: отступаем от них и от клавиатуры.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
                    return WindowInsets.CONSUMED;
                }
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
                return insets.consumeSystemWindowInsets();
            }
        });
        setContentView(root);
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return request.isForMainFrame() && (reading || !isYandex(request.getUrl()));
        }
        // Свой вход сайт передаёт в заголовке. Он нужен только для запросов из этого же окна и живёт в памяти.
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (API_HOST.equals(request.getUrl().getHost()) && request.getRequestHeaders() != null) {
                for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet())
                    if ("authorization".equalsIgnoreCase(header.getKey()) && header.getValue() != null) authorization = header.getValue();
            }
            return null;
        }
        @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
            String host = Uri.parse(url).getHost();
            address.setText(host == null ? "" : host);
        }
        @Override public void onPageFinished(WebView view, String url) { inject(url); }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            int code = error.getErrorCode();
            if (request.isForMainFrame() && (code == ERROR_HOST_LOOKUP || code == ERROR_CONNECT || code == ERROR_TIMEOUT || code == ERROR_IO))
                end("network");
        }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            web = null;
            end("failed");
            return true;
        }
    }

    private void inject(String url) {
        if (ending || web == null || url == null || !isMusic(Uri.parse(url))) return;
        try {
            String script = asset("seele/yandex-run.js").replace("__KEY__", key).replace("__AUTH__", JSONObject.quote(authorization))
                .replace("/*LIBRARY*/", asset("seele/yandex-import.js"));
            web.evaluateJavascript(script, null);
        } catch (IOException error) { end("failed"); }
    }
    private String asset(String name) throws IOException {
        try (InputStream in = getAssets().open(name)) { return read(in); }
    }

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (ending || web == null) return;
            handler.postDelayed(this, 700);
            String url = web.getUrl();
            if (url == null || !isMusic(Uri.parse(url))) return;
            web.evaluateJavascript("(()=>{const s=window['" + key + "'];if(s)s.authorization=" + JSONObject.quote(authorization)
                + ";return s?{status:s.status,done:s.done,total:s.total}:null})()", value -> {
                if (ending || value == null || "null".equals(value)) return;
                try {
                    JSONObject state = new JSONObject(value);
                    String status = state.getString("status");
                    if ("reading".equals(status) || "ok".equals(status)) {
                        reading = true;
                        cover.setVisibility(View.VISIBLE);
                        int total = state.optInt("total");
                        progress.setText(total > 0 ? text[3] + " " + state.optInt("done") + " / " + total : text[2]);
                    }
                    if ("ok".equals(status)) finishReading();
                    else if ("region".equals(status) || "failed".equals(status)) end(status);
                } catch (org.json.JSONException error) { end("failed"); }
            });
        }
    };
    private void finishReading() {
        handler.removeCallbacks(poll);
        web.evaluateJavascript("window['" + key + "'].result", value -> {
            if (ending) return;
            try (FileOutputStream out = new FileOutputStream(file(this))) {
                out.write(((String) new JSONTokener(value).nextValue()).getBytes(StandardCharsets.UTF_8));
            } catch (Exception error) { file(this).delete(); end("failed"); return; }
            end("ok");
        });
    }

    private void wipe(final Runnable next) {
        authorization = "";
        WebStorage.getInstance().deleteAllData();
        if (web != null) { web.clearCache(true); web.clearFormData(); }
        CookieManager.getInstance().removeAllCookies(done -> { CookieManager.getInstance().flush(); next.run(); });
    }
    private void end(final String status) {
        if (ending) return;
        ending = true;
        handler.removeCallbacksAndMessages(null);
        if (web != null) web.stopLoading();
        final Runnable leave = new Runnable() {
            private boolean left;
            @Override public void run() {
                if (left) return;
                left = true;
                setResult(RESULT_OK, new Intent().putExtra("status", status));
                finish();
            }
        };
        wipe(leave);
        handler.postDelayed(leave, 2500);
    }

    @Override public void onBackPressed() {
        if (!reading && web != null && web.canGoBack()) web.goBack(); else end("closed");
    }
    @Override protected void onDestroy() {
        ending = true;
        handler.removeCallbacksAndMessages(null);
        if (web != null) { ((ViewGroup) web.getParent()).removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    private static boolean isMusic(Uri url) { return "https".equals(url.getScheme()) && "music.yandex.ru".equals(url.getHost()); }
    static boolean isYandex(Uri url) {
        String host = url.getHost();
        return "https".equals(url.getScheme()) && host != null && url.getUserInfo() == null &&
            host.matches("(?:[a-z0-9-]+\\.)*(?:yandex\\.(?:ru|com|net|by|kz|uz)|ya\\.ru)");
    }
    private TextView label(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }
    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private static String[] words(String language) {
        if ("en".equals(language)) return new String[]{"Yandex Music sign-in", "Close", "Reading likes and playlists…", "Reading songs:"};
        if ("de".equals(language)) return new String[]{"Anmeldung bei Yandex Music", "Schließen", "Likes und Playlists werden gelesen…", "Titel werden gelesen:"};
        return new String[]{"Вход в Яндекс Музыку", "Закрыть", "Читаем лайки и плейлисты…", "Читаем песни:"};
    }
}
