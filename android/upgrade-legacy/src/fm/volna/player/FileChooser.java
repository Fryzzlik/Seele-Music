package fm.volna.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

/**
 * Выбор файлов для сайта внутри приложения: картинки (фон, аватарка, баннер) и музыка для «Моих файлов» —
 * можно выбрать сразу несколько. Без WebChromeClient.onShowFileChooser WebView молча игнорирует <input type="file">.
 * Подключается в VolnaActivity: attach() в onCreate и onResult() в onActivityResult.
 * Seele 4.0: здесь же подключается SeeleClient — экран «Нет связи» и режим без интернета вместо чёрного экрана.
 */
public final class FileChooser {
    static final int REQUEST = 4217;
    private static ValueCallback<Uri[]> pending;
    private static SeeleNative bridge;

    private FileChooser() {}

    public static void attach(final Activity activity, WebView web) {
        SeeleClient client = new SeeleClient(activity, web.getWebViewClient(), web);
        web.setWebViewClient(client);
        // Мост для сайта (window.SeeleNative): DNS, «Повторить», «Открыть без интернета», профиль для офлайна.
        bridge = new SeeleNative(activity, client);
        web.addJavascriptInterface(bridge, "SeeleNative");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                // Каждый вызов должен получить ответ ровно один раз, иначе следующие выборы перестанут открываться.
                if (pending != null) pending.onReceiveValue(null);
                pending = callback;
                Intent pick;
                try { pick = params.createIntent(); }
                catch (Exception error) {
                    pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                }
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    activity.startActivityForResult(pick, REQUEST);
                    return true;
                } catch (ActivityNotFoundException error) {
                    pending = null;
                    return false;
                }
            }
        });
    }

    /** true, если это был ответ на выбор файла или на вход в Яндекс Музыку. */
    public static boolean onResult(int request, int result, Intent data) {
        if (request == SeeleYandex.REQUEST) {
            if (bridge != null) bridge.yandexResult(SeeleYandex.status(result, data));
            return true;
        }
        if (request != REQUEST) return false;
        Uri[] picked = null;
        if (result == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null && clip.getItemCount() > 0) {
                picked = new Uri[clip.getItemCount()];
                for (int i = 0; i < picked.length; i++) picked[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) picked = new Uri[]{data.getData()};
        }
        if (pending != null) pending.onReceiveValue(picked);
        pending = null;
        return true;
    }
}
