package fm.volna.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

/**
 * Мост для сайта (window.SeeleNative).
 *  - «Включить DNS»: Android не даёт приложениям менять DNS без VPN, поэтому копируем адрес частного DNS
 *    и открываем раздел сети, где человек вставляет его в «Частный DNS».
 *  - Экран «Нет связи»: «Повторить» и «Открыть без интернета».
 *  - Профиль и язык — чтобы без интернета открыть плеер с настройками человека.
 */
public final class SeeleNative {
    private final Activity activity;
    private final SeeleClient client;
    private final SeeleMessages messages;

    SeeleNative(Activity activity, SeeleClient client) {
        this.activity = activity;
        this.client = client;
        this.messages = new SeeleMessages(activity, client);
        SeeleUpdates.attach(activity);
    }

    @JavascriptInterface
    public boolean openDnsSettings(final String host) {
        final String value = host == null ? "" : host.trim();
        if (!value.matches("[A-Za-z0-9.-]{1,253}")) return false;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) clipboard.setPrimaryClip(ClipData.newPlainText("Private DNS", value));
                if (!open(new Intent(Settings.ACTION_WIRELESS_SETTINGS))) open(new Intent(Settings.ACTION_SETTINGS));
            }
        });
        return true;
    }

    @JavascriptInterface
    public void retry() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { client.retry(); } });
    }

    @JavascriptInterface
    public void openOffline() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { client.openOffline(); } });
    }

    @JavascriptInterface
    public void setProfile(String account, String language) {
        client.rememberProfile(account, language);
    }

    /** Уведомления о личных сообщениях: none, ask или on. */
    @JavascriptInterface
    public String messageState() { return messages.state(); }

    /** start, enable, stop, opened, clear. Ответ приходит странице событием seele-native. */
    @JavascriptInterface
    public void messages(String command, String value, String language) { messages.command(command, value, language); }

    @JavascriptInterface
    public int version() { return 47; }

    @JavascriptInterface
    public boolean hasYoutubeDownload() { return client.hasYoutubeDownload(); }
    @android.webkit.JavascriptInterface
    public boolean hasSoundCloudAudio() { return client.hasYoutubeDownload(); }

    /** Перенос из Яндекс Музыки. Ответ приходит событием seele-native: {yandex: 'ok' | 'closed' | 'region' | 'network' | 'failed'}. */
    @JavascriptInterface
    public boolean hasYandexImport() { return SeeleYandex.available(); }

    @JavascriptInterface
    public void importYandex(final String language) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (!SeeleYandex.available() || !client.onSeele()) return;
                try { SeeleYandex.open(activity, language); }
                catch (RuntimeException error) { yandexResult("failed"); }
            }
        });
    }

    /** Списки песен после ответа 'ok'. Отдаются один раз. */
    @JavascriptInterface
    public String takeYandex() { return SeeleYandex.take(activity); }

    void yandexResult(String status) {
        try { client.tell(new org.json.JSONObject().put("yandex", status)); }
        catch (org.json.JSONException ignored) {}
    }

    private boolean open(Intent intent) {
        try {
            activity.startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException error) {
            return false;
        }
    }
}
