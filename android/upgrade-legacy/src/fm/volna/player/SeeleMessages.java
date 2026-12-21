package fm.volna.player;

import android.app.Activity;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.provider.Settings;
import android.util.Log;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Уведомления о личных сообщениях. Приходят через службу Google (FCM), даже когда Seele закрыт.
 * Проект Firebase не нужен: приложение подписывается ключом сервера Seele (VAPID), как обычный браузер.
 * Содержимое расшифровывается здесь (см. SeelePushCrypto), Google его не видит.
 */
final class SeeleMessages implements Application.ActivityLifecycleCallbacks {
    private static final String TAG = "SeeleMessages";
    private static final String PREFS = "seele-messages";
    private static final String CHANNEL = "messages";
    private static final String GMS = "com.google.android.gms";
    private static final String PERMISSION = "android.permission.POST_NOTIFICATIONS";
    private static final int REQUEST = 4218, SEND = 1, BROADCAST_ACK = 2, RPC_ACK = 3;
    private static final long OPEN_LIMIT = 10 * 60 * 1000;

    private final Activity host;
    private final SeeleClient client;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean awaiting;

    SeeleMessages(Activity host, SeeleClient client) {
        this.host = host;
        this.client = client;
        host.getApplication().registerActivityLifecycleCallbacks(this);
    }

    // ---------- команды сайта (window.SeeleNative) ----------
    /** none — на телефоне нет служб Google, ask — нужно разрешение, on — уведомления разрешены. */
    String state() {
        try { host.getPackageManager().getPackageInfo(GMS, 0); }
        catch (PackageManager.NameNotFoundException missing) { return "none"; }
        return allowed(host) ? "on" : "ask";
    }

    void command(final String name, final String value, final String language) {
        if (name == null) return;
        safely(() -> {
            if ("start".equals(name)) { remember(value, language); register(); open(); }
            else if ("enable".equals(name)) { remember(value, language); enable(); }
            else if ("stop".equals(name)) stop();
            else if ("opened".equals(name)) prefs(host).edit().remove("open").apply();
            else if ("clear".equals(name) && value != null) manager(host).cancel(tag(value), 1);
        });
    }

    /** Сбой уведомлений не должен ронять плеер: музыка важнее. */
    private void safely(Runnable action) {
        main.post(() -> {
            try { action.run(); } catch (RuntimeException error) { Log.w(TAG, "Notifications failed", error); }
        });
    }

    private void remember(String vapid, String language) {
        SharedPreferences.Editor edit = prefs(host).edit();
        if (vapid != null && vapid.matches("[A-Za-z0-9_-]{80,100}")) edit.putString("vapid", vapid);
        if (language != null && language.matches("ru|en|de")) edit.putString("lang", language);
        edit.apply();
    }

    private void enable() {
        if (allowed(host)) { register(); return; }
        awaiting = true;
        SharedPreferences prefs = prefs(host);
        // После двух отказов Android окно больше не показывает: тогда открываем настройки уведомлений.
        if (Build.VERSION.SDK_INT >= 33 && host.checkSelfPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED
                && (!prefs.getBoolean("asked", false) || host.shouldShowRequestPermissionRationale(PERMISSION))) {
            prefs.edit().putBoolean("asked", true).apply();
            host.requestPermissions(new String[]{PERMISSION}, REQUEST);
            return;
        }
        try {
            host.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, host.getPackageName()));
        } catch (RuntimeException error) { awaiting = false; }
    }

    private void register() {
        final SharedPreferences prefs = prefs(host);
        final String vapid = prefs.getString("vapid", "");
        if (vapid.isEmpty() || !"on".equals(state())) return;
        final String channel;
        try {
            if (!prefs.contains("channel")) {
                String[] keys = SeelePushCrypto.newKeys();
                prefs.edit().putString("private", keys[0]).putString("p256dh", keys[1]).putString("auth", keys[2])
                    .putString("channel", UUID.randomUUID().toString()).apply();
            }
            channel = prefs.getString("channel", "");
        } catch (Exception error) { Log.w(TAG, "No keys", error); return; }
        google(host.getApplicationContext(), SEND, registration(channel, vapid, false), false, answer -> {
            Bundle data = answer == null ? null : answer.getBundle("data");
            String token = data == null ? null : token(data.getString("registration_id"), channel);
            if (token == null) Log.w(TAG, "Registration failed");
            else if (channel.equals(prefs.getString("channel", ""))) tell(token);
        });
    }

    private void tell(String token) {
        SharedPreferences prefs = prefs(host);
        try {
            client.tell(new JSONObject().put("subscription", new JSONObject()
                .put("endpoint", "https://fcm.googleapis.com/fcm/send/" + token)
                .put("p256dh", prefs.getString("p256dh", "")).put("auth", prefs.getString("auth", ""))));
        } catch (JSONException impossible) { Log.w(TAG, impossible); }
    }

    /** Выключили уведомления или вышли из аккаунта: старые ключи стираем, прежние сообщения уже не откроются. */
    private void stop() {
        SharedPreferences prefs = prefs(host);
        String channel = prefs.getString("channel", ""), vapid = prefs.getString("vapid", "");
        prefs.edit().remove("channel").remove("private").remove("p256dh").remove("auth").remove("open").apply();
        if (!channel.isEmpty() && !vapid.isEmpty())
            google(host.getApplicationContext(), SEND, registration(channel, vapid, true), false, answer -> {});
    }

    /** Нажали на уведомление: просим сайт открыть эту переписку. Сайт отвечает командой opened. */
    private void open() {
        SharedPreferences prefs = prefs(host);
        String id = prefs.getString("open", "");
        if (id.isEmpty()) return;
        if (Math.abs(System.currentTimeMillis() - prefs.getLong("openAt", 0)) > OPEN_LIMIT) {
            prefs.edit().remove("open").apply();
            return;
        }
        try { client.tell(new JSONObject().put("open", id)); }
        catch (JSONException impossible) { Log.w(TAG, impossible); }
    }

    @Override public void onActivityResumed(Activity activity) {
        if (activity != host) return;
        safely(() -> {
            open();
            if (!awaiting) return;
            awaiting = false;
            register();
            try { client.tell(new JSONObject().put("state", state())); }
            catch (JSONException impossible) { Log.w(TAG, impossible); }
        });
    }
    @Override public void onActivityDestroyed(Activity activity) {
        if (activity == host) host.getApplication().unregisterActivityLifecycleCallbacks(this);
    }
    @Override public void onActivityCreated(Activity a, Bundle state) {}
    @Override public void onActivityStarted(Activity a) {}
    @Override public void onActivityPaused(Activity a) {}
    @Override public void onActivityStopped(Activity a) {}
    @Override public void onActivitySaveInstanceState(Activity a, Bundle state) {}

    // ---------- служба Google ----------
    private interface Answer { void got(Bundle data); }

    private static Bundle registration(String channel, String vapid, boolean delete) {
        Bundle data = new Bundle();
        data.putString("scope", "GCM");
        data.putString("sender", vapid);
        data.putString("subscription", vapid);
        data.putString("X-subscription", vapid);
        data.putString("subtype", "wp:" + channel);
        data.putString("X-subtype", "wp:" + channel);
        data.putString("kid", (delete ? "2:" : "0:") + channel);
        if (delete) data.putString("delete", "1");
        return data;
    }

    /** Ответ Google: «номер:канал:ключ», внутри ключа тоже бывает двоеточие. */
    static String token(String answer, String channel) {
        String[] parts = answer == null ? new String[0] : answer.split(":", 3);
        return parts.length == 3 && parts[1].equals(channel) && parts[2].matches("[A-Za-z0-9_:.-]{20,600}") ? parts[2] : null;
    }

    private static void google(final Context context, final int what, final Bundle data, final boolean oneWay, final Answer answer) {
        final Handler handler = new Handler(Looper.getMainLooper());
        final boolean[] done = {false};
        final ServiceConnection[] link = {null};
        final Answer finish = result -> {
            if (done[0]) return;
            done[0] = true;
            handler.removeCallbacksAndMessages(null);
            try { context.unbindService(link[0]); } catch (IllegalArgumentException notBound) { /* уже отключились */ }
            try { answer.got(result); } catch (RuntimeException error) { Log.w(TAG, "Notifications failed", error); }
        };
        final Messenger reply = new Messenger(new Handler(Looper.getMainLooper()) {
            @Override public void handleMessage(Message message) { finish.got(message.getData()); }
        });
        link[0] = new ServiceConnection() {
            @Override public void onServiceConnected(ComponentName name, IBinder binder) {
                Bundle body = new Bundle();
                body.putBoolean("oneWay", oneWay);
                body.putString("pkg", context.getPackageName());
                body.putBundle("data", data);
                Message message = Message.obtain();
                message.what = what;
                message.arg1 = 1;
                message.replyTo = reply;
                message.setData(body);
                try { new Messenger(binder).send(message); }
                catch (RemoteException error) { finish.got(null); }
            }
            @Override public void onServiceDisconnected(ComponentName name) { finish.got(null); }
            @Override public void onNullBinding(ComponentName name) { finish.got(null); }
        };
        try {
            if (!context.bindService(new Intent("com.google.android.c2dm.intent.REGISTER").setPackage(GMS), link[0], Context.BIND_AUTO_CREATE)) {
                finish.got(null);
                return;
            }
        } catch (RuntimeException error) { finish.got(null); return; }
        handler.postDelayed(() -> finish.got(null), oneWay ? 5000 : 15000);
    }

    // ---------- показ ----------
    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    private static NotificationManager manager(Context context) { return (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE); }
    private static String tag(String id) { return "seele-dm-" + id; }
    private static boolean allowed(Context context) {
        NotificationManager manager = manager(context);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    private static void show(Context context, JSONObject notice) {
        String id = notice.optString("id"), title = notice.optString("title"), language = prefs(context).getString("lang", "ru");
        if (!id.matches("[A-Za-z0-9:_.@-]{1,200}")) return;
        NotificationManager manager = manager(context);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL,
            "en".equals(language) ? "Direct messages" : "de".equals(language) ? "Direktnachrichten" : "Личные сообщения",
            NotificationManager.IMPORTANCE_HIGH));
        Intent open = new Intent(context, Open.class).setData(Uri.fromParts("seele-chat", id, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        manager.notify(tag(id), 1, new Notification.Builder(context, CHANNEL)
            .setSmallIcon(context.getResources().getIdentifier("volna", "drawable", context.getPackageName()))
            .setContentTitle(title.isEmpty() ? "Seele" : title).setContentText(notice.optString("body"))
            .setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .build());
    }

    /** Сюда Google приносит сообщения. Прислать их может только он: у приёмника стоит разрешение c2dm SEND. */
    public static final class Receiver extends BroadcastReceiver {
        @Override public void onReceive(final Context context, Intent intent) {
            Bundle extras = intent.getExtras();
            if (extras == null || !"com.google.android.c2dm.intent.RECEIVE".equals(intent.getAction())) return;
            SharedPreferences prefs = prefs(context);
            String channel = prefs.getString("channel", "");
            byte[] sealed = intent.getByteArrayExtra("rawData");
            if (!channel.isEmpty() && ("wp:" + channel).equals(extras.getString("subtype")) && sealed != null) {
                try {
                    show(context, new JSONObject(SeelePushCrypto.open(sealed, prefs.getString("private", ""),
                        prefs.getString("p256dh", ""), prefs.getString("auth", ""))));
                } catch (Exception error) { Log.w(TAG, "Could not read a notification", error); }
            }
            Bundle receipt = new Bundle();
            String message = extras.getString("google.message_id");
            if (message == null) return;
            receipt.putString("google.message_id", message);
            if (extras.containsKey("google.product_id")) receipt.putInt("google.product_id", extras.getInt("google.product_id"));
            Bundle first = new Bundle(receipt);
            first.putBoolean("supports_message_handled", true);
            final PendingResult pending = goAsync();
            final Context app = context.getApplicationContext();
            google(app, BROADCAST_ACK, first, true, a -> {
                boolean handled = false;
                try { handled = app.getPackageManager().getPackageInfo(GMS, 0).versionCode >= 233700000; }
                catch (PackageManager.NameNotFoundException missing) { /* служб Google уже нет */ }
                if (handled) google(app, RPC_ACK, receipt, true, b -> pending.finish());
                else pending.finish();
            });
        }
    }

    /** Невидимый экран: запоминает, какую переписку открыть, и поднимает Seele так же, как значок на рабочем столе. */
    public static final class Open extends Activity {
        @Override protected void onCreate(Bundle state) {
            super.onCreate(state);
            Uri data = getIntent().getData();
            String id = data == null ? null : data.getSchemeSpecificPart();
            if (id != null) prefs(this).edit().putString("open", id).putLong("openAt", System.currentTimeMillis()).commit();
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (launch != null) startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
            finish();
        }
    }
}
