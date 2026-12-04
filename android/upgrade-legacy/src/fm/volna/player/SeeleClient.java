package fm.volna.player;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Seele 4.0 для Android: больше никакого чёрного экрана.
 * Оборачивает старый WebViewClient приложения (всё прежнее поведение сохраняется) и добавляет:
 *  - экран «Нет связи» с кнопками, если сайт не открылся (ошибка или 20 секунд тишины);
 *  - восстановление после падения движка страницы (раньше — чёрный экран до перезапуска);
 *  - режим «без интернета»: плеер открывается из копии внутри приложения, играют «Мои файлы».
 */
public final class SeeleClient extends WebViewClient {
    static final String SITE = "https://seele-music.cc/";
    private static final String HOST = "seele-music.cc";
    private static final String OFFLINE_PATH = "/__seele_offline__";
    private static final long LOAD_LIMIT = 20000;

    private final Activity activity;
    private final SeeleYoutubeDownload youtubeDownload;
    private final WebViewClient original;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private WebView web;
    private volatile boolean offline = false;
    private boolean siteLoaded = false;
    private final Runnable loadTimeout = new Runnable() {
        @Override public void run() { if (!siteLoaded && !offline) openOffline(); }
    };

    SeeleClient(Activity activity, WebViewClient original, WebView web) {
        this.activity = activity;
        this.youtubeDownload = new SeeleYoutubeDownload(activity);
        this.original = original;
        this.web = web;
        this.prefs = activity.getSharedPreferences("seele", Context.MODE_PRIVATE);
        handler.postDelayed(loadTimeout, LOAD_LIMIT);
    }

    // ---------- то, что умел старый обработчик ----------
    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return original != null && original.shouldOverrideUrlLoading(view, request);
    }
    @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
        if (original != null) original.onPageStarted(view, url, favicon);
    }
    @Override public void onPageCommitVisible(WebView view, String url) {
        if (original != null) original.onPageCommitVisible(view, url);
    }
    @Override public void onPageFinished(WebView view, String url) {
        if (url != null && isSeele(Uri.parse(url))) {
            siteLoaded = true;
            handler.removeCallbacks(loadTimeout);
            if (!offline && ("Нет подключения · Seele".equals(view.getTitle()) || "Offline · Seele".equals(view.getTitle()))) {
                openOffline();
                return;
            }
        }
        if (original != null) original.onPageFinished(view, url);
    }

    // ---------- сайт не открылся ----------
    @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (!offline && request.isForMainFrame() && isSeele(request.getUrl())) {
            openOffline();
            return;
        }
        if (original != null) original.onReceivedError(view, request, error);
    }

    @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
        if (!offline && request.isForMainFrame() && isSeele(request.getUrl()) && error.getStatusCode() >= 500) {
            openOffline();
            return;
        }
        if (original != null) original.onReceivedHttpError(view, request, error);
    }

    // Движок страницы упал (нехватка памяти и т. п.) — раньше оставался чёрный экран. Перезапускаем экран приложения.
    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        activity.runOnUiThread(new Runnable() { @Override public void run() { activity.recreate(); } });
        return true;
    }

    void retry() {
        offline = false;
        siteLoaded = false;
        handler.removeCallbacks(loadTimeout);
        handler.postDelayed(loadTimeout, LOAD_LIMIT);
        web.loadUrl(SITE);
    }
    void openOffline() {
        if (offline) return;
        offline = true;
        handler.removeCallbacks(loadTimeout);
        String html = offlinePage(prefs.getString("language", "ru"));
        if (html == null) {
            showOfflineScreen(web, "bundle");
            return;
        }
        String url = SITE.substring(0, SITE.length() - 1) + OFFLINE_PATH;
        // Keep the site's origin for IndexedDB and load the bundled HTML directly into WebView.
        web.stopLoading();
        web.loadDataWithBaseURL(url, html, "text/html", "utf-8", url);
    }

    private String offlinePage(String language) {
        String html = readAsset("seele/pages/" + language + "/index.html");
        if (html == null) return null;
        String account = prefs.getString("account", "");
        return html.replaceAll("((?:href|src)=\")\\./([^\"]+\\.(?:css|js)(?:\\?[^\"]*)?\")", "$1./_/" + language + "/$2")
            .replace("<meta charset=\"utf-8\">", "<meta charset=\"utf-8\"><meta name=\"seele-offline\" content=\"1\">" +
                (account.isEmpty() ? "" : "<meta name=\"volna-profile\" content=\"" + account + "\">"));
    }
    void rememberProfile(String account, String language) {
        if (offline) return;
        SharedPreferences.Editor edit = prefs.edit();
        if (account != null && account.matches("[\\w:.-]{0,120}")) edit.putString("account", account);
        if ("ru".equals(language) || "en".equals(language) || "de".equals(language)) edit.putString("language", language);
        edit.apply();
    }

    private void showOfflineScreen(final WebView view, final String reason) {
        handler.removeCallbacks(loadTimeout);
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                String html = readAsset("seele/offline.html");
                if (html == null) html = "<p>Нет связи с Seele</p>";
                view.loadDataWithBaseURL("file:///android_asset/seele/", html.replace("%REASON%", reason), "text/html", "utf-8", null);
            }
        });
    }

    boolean hasYoutubeDownload() { return youtubeDownload.available(); }

    // ---------- режим «без интернета»: копия плеера внутри приложения ----------
    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        String downloadPath=request.getUrl().getPath();
        String prefix="/__seele_native_audio__/";
        if(isSeele(request.getUrl()) && downloadPath!=null && downloadPath.startsWith(prefix)) {
            String id=downloadPath.substring(prefix.length());
            boolean allowed=request.getRequestHeaders().entrySet().stream()
                .anyMatch(header->header.getKey().equalsIgnoreCase("X-Seele-Download") && header.getValue().equals("1"));
            if(offline || request.isForMainFrame() || !"GET".equals(request.getMethod()) ||
                !allowed || !id.matches("[A-Za-z0-9_-]{11}") || !hasYoutubeDownload())
                return SeeleYoutubeDownload.empty(404,"Not found");
            return youtubeDownload.fetch(id);
        }
        if (!offline || !isSeele(request.getUrl()) || !"GET".equalsIgnoreCase(request.getMethod()))
            return original != null ? original.shouldInterceptRequest(view, request) : null;
        String path = request.getUrl().getPath();
        if (path == null) path = "/";
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("Access-Control-Allow-Origin", "https://" + HOST);
        if (path.startsWith("/api/"))
            return new WebResourceResponse("application/json", "utf-8", 503, "Offline", headers,
                new ByteArrayInputStream("{\"error\":\"offline\"}".getBytes(StandardCharsets.UTF_8)));
        String language = prefs.getString("language", "ru");
        if (path.equals(OFFLINE_PATH) || path.equals("/") || path.equals("/index.html") || path.equals("/login") || path.equals("/connect")) {
            String html = offlinePage(language);
            if (html == null) return notFound(headers);
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers,
                new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
        }
        String asset = null;
        if (path.matches("/_/(ru|en|de)/assets/[\\w.-]+")) asset = "seele/ui/assets/" + path.substring(path.lastIndexOf('/') + 1);
        else if (path.matches("/_/(ru|en|de)/[\\w.-]+")) asset = "seele/ui/" + path.substring(3);
        else if (path.matches("/(assets/)?[\\w.-]+")) asset = "seele/ui/" + (path.startsWith("/assets/") ? path.substring(1) : language + path);
        if (asset == null) return notFound(headers);
        try {
            InputStream stream = activity.getAssets().open(asset);
            return new WebResourceResponse(type(asset), "utf-8", 200, "OK", headers, stream);
        } catch (IOException error) { return notFound(headers); }
    }

    private static WebResourceResponse notFound(Map<String, String> headers) {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", headers, new ByteArrayInputStream(new byte[0]));
    }
    private static boolean isSeele(Uri url) {
        String host = url == null ? null : url.getHost();
        return host != null && "https".equals(url.getScheme()) && (url.getPort() == -1 || url.getPort() == 443) &&
            (host.equals(HOST) || host.equals("www." + HOST));
    }
    private static String type(String name) {
        if (name.endsWith(".js")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".jpg")) return "image/jpeg";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }
    private String readAsset(String name) {
        try (InputStream in = activity.getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            for (int read; (read = in.read(buffer)) > 0; ) out.write(buffer, 0, read);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException error) { return null; }
    }
}
