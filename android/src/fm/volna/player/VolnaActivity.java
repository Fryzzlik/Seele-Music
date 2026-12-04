package fm.volna.player;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.IBinder;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import org.json.JSONObject;

public final class VolnaActivity extends Activity {
    static final String SITE = "https://ongaku.vibe-code-project.online";
    private final CookieManager cookies = CookieManager.getInstance();
    private WebView web;
    private WebMessagePort port;
    private PlaybackService playback;
    private boolean bound;
    private String language;
    private boolean mediaActive;
    // Выбор картинки (свой фон, аватарка, баннер): без этого WebView молча игнорирует <input type="file">.
    private static final int PICK_FILES = 4217;
    private ValueCallback<Uri[]> pendingFiles;

    /**
     * Chromium pauses <video>/<iframe> media as soon as the window is hidden. While music is playing we
     * keep telling the WebView that it is visible, so YouTube keeps playing with the screen off or
     * when another app is open. The foreground PlaybackService keeps the process alive meanwhile.
     */
    final class KeepAliveWebView extends WebView {
        KeepAliveWebView(Context context) { super(context); }
        @Override protected void onWindowVisibilityChanged(int visibility) {
            super.onWindowVisibilityChanged(mediaActive && visibility != View.VISIBLE ? View.VISIBLE : visibility);
        }
    }

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            playback = ((PlaybackService.LocalBinder) binder).service();
            if (language != null) playback.setLanguage(language);
            playback.subscribe(VolnaActivity.this::send);
        }
        @Override public void onServiceDisconnected(ComponentName name) { playback = null; }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        SeeleUpdates.attach(this);
        web = new KeepAliveWebView(this);
        web.setBackgroundColor(Color.rgb(8, 8, 8));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);
        FrameLayout content = new FrameLayout(this);
        content.addView(web,new FrameLayout.LayoutParams(-1,-1));
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        setContentView(content);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (sameSite(uri)) return false;
                if ("https".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (android.content.ActivityNotFoundException ignored) {}
                }
                return true;
            }

            @Override public void onPageCommitVisible(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if (sameSite(uri) && ("/".equals(uri.getPath()) || "/login".equals(uri.getPath()))) {
                    cookies.flush();
                }
            }

            @Override public void onPageFinished(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if (!sameSite(uri)) return;
                if ("/".equals(uri.getPath())) openBridge();
                else if ("/login".equals(uri.getPath()) && playback != null) playback.endSession();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                // Каждый вызов должен получить ответ ровно один раз, иначе следующие выборы файла перестанут открываться.
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                Intent pick;
                try { pick = params.createIntent(); }
                catch (Exception error) { pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"); }
                try {
                    startActivityForResult(pick, PICK_FILES);
                    return true;
                } catch (android.content.ActivityNotFoundException error) {
                    pendingFiles = null;
                    return false;
                }
            }
        });
        bound = bindService(new Intent(this, PlaybackService.class), connection, Context.BIND_AUTO_CREATE);
        web.loadUrl(SITE + "/");
    }

    private static boolean sameSite(Uri uri) {
        return "https".equals(uri.getScheme()) && Uri.parse(SITE).getHost().equals(uri.getHost())
                && uri.getPort() == -1 && uri.getUserInfo() == null;
    }

    private void openBridge() {
        if (port != null) port.close();
        WebMessagePort[] channel = web.createWebMessageChannel();
        port = channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                String currentUrl=web.getUrl();
                if (sender != port || currentUrl == null || !sameSite(Uri.parse(currentUrl))) return;
                String data = message.getData();
                if (data == null || data.length() > 48000) return;
                JSONObject item = null;
                try {
                    JSONObject command = new JSONObject(data);
                    String action = command.optString("type");
                    if ("web-state".equals(action)) mediaActive = command.optBoolean("playing") || command.optBoolean("buffering");
                    else if ("play".equals(action) || "play-current".equals(action)) mediaActive = true;
                    else if ("stop".equals(action) || "release".equals(action)) mediaActive = false;
                    if ("play".equals(action)) {
                        item = command.optJSONObject("item");
                        if (PlaybackService.Track.read(item) == null) sendPlaybackError(item);
                        else if (playback != null && playback.foregroundRunning()) playback.command(command);
                        else startForegroundService(new Intent(VolnaActivity.this, PlaybackService.class)
                                    .setAction(PlaybackService.LOAD).putExtra("command", data));
                    } else if ("language".equals(action)) {
                        language = command.optString("value");
                        if (playback != null) playback.setLanguage(language);
                    } else if ("web-state".equals(action)
                            && (command.optBoolean("playing") || command.optBoolean("buffering"))
                            && (playback == null || !playback.foregroundRunning())) {
                        startForegroundService(new Intent(VolnaActivity.this, PlaybackService.class)
                                .setAction(PlaybackService.LOAD).putExtra("command", data));
                    } else if (playback != null) {
                        playback.command(command);
                    }
                } catch (Exception error) {
                    if (item != null) sendPlaybackError(item);
                }
            }
        });
        web.postWebMessage(new WebMessage("volna-native:v4", new WebMessagePort[]{channel[1]}), Uri.parse(SITE));
    }

    private void sendPlaybackError(JSONObject item) {
        if (item == null) return;
        try { send(new JSONObject().put("event", "error").put("track", item)); }
        catch (org.json.JSONException ignored) {}
    }

    private void send(JSONObject snapshot) {
        if (port == null) return;
        try { port.postMessage(new WebMessage(snapshot.toString())); }
        catch (IllegalStateException ignored) {}
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILES) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            pendingFiles = null;
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (playback != null) playback.subscribe(this::send);
        sendVisibility("foreground");
    }

    @Override protected void onStop() {
        sendVisibility("background");
        cookies.flush();
        super.onStop();
    }

    private void sendVisibility(String action) {
        try { send(new JSONObject().put("event", "control").put("action", action)); }
        catch (org.json.JSONException ignored) {}
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (playback != null) playback.subscribe(null);
        if (bound) unbindService(connection);
        if (port != null) port.close();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
