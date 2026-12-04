package fm.volna.player;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.Settings;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SeeleUpdates implements Application.ActivityLifecycleCallbacks {
    private static final String RELEASE = "https://api.github.com/repos/Fryzzlik/Seele-Music/releases/latest";
    private static final String DOWNLOAD = "https://github.com/Fryzzlik/Seele-Music/releases/download/";
    private static final String APK_TYPE = "application/vnd.android.package-archive";
    private static final String APK_FILE = "seele-update.apk";
    private static final int MAX_APK = 125 * 1024 * 1024;
    private final Activity host;
    private boolean foreground;
    private boolean checking;
    private boolean ready;
    private boolean prompted;
    private boolean awaitingPermission;
    private long checkedAt = -1;

    static void attach(Activity host) {
        host.getApplication().registerActivityLifecycleCallbacks(new SeeleUpdates(host));
    }

    private SeeleUpdates(Activity host) { this.host = host; }

    @Override public void onActivityResumed(Activity activity) {
        if (activity != host) return;
        foreground = true;
        if (awaitingPermission) {
            awaitingPermission = false;
            if (host.getPackageManager().canRequestPackageInstalls()) install();
        }
        showReady();
        long now = SystemClock.elapsedRealtime();
        if (!checking && !ready && (checkedAt < 0 || now - checkedAt >= TimeUnit.HOURS.toMillis(6))) {
            checking = true;
            checkedAt = now;
            new Thread(this::check, "Seele updates").start();
        }
    }

    private void check() {
        boolean available = false;
        File cached = new File(host.getCacheDir(), APK_FILE);
        File pending = null;
        try {
            available = verified(cached);
            if (!available) {
                String address = releaseAsset();
                if (address != null) {
                    pending = File.createTempFile("seele-update-", ".apk", host.getCacheDir());
                    HttpURLConnection connection = connect(address);
                    try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(pending)) {
                        copy(input, output, MAX_APK);
                    } finally { connection.disconnect(); }
                    available = verified(pending) && pending.renameTo(cached);
                }
            }
        } catch (Exception failure) {
            android.util.Log.d("SeeleUpdates", "Update check failed", failure);
        } finally {
            if (pending != null) pending.delete();
            final boolean result = available;
            host.runOnUiThread(() -> {
                checking = false;
                ready = result;
                showReady();
            });
        }
    }

    private String releaseAsset() throws Exception {
        HttpURLConnection connection = connect(RELEASE);
        JSONObject release;
        try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            copy(input, output, 1024 * 1024);
            release = new JSONObject(output.toString("UTF-8"));
        } finally { connection.disconnect(); }
        String tag = release.optString("tag_name");
        if (!tag.matches("v[0-9]+\\.[0-9]+\\.[0-9]+") || release.optBoolean("draft") || release.optBoolean("prerelease")) return null;
        JSONArray assets = release.getJSONArray("assets");
        String installed = host.getPackageManager().getPackageInfo(host.getPackageName(), 0).versionName;
        String newest = installed;
        String url = null;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            String name = asset.optString("name");
            if (!name.matches("Seele-Android-[0-9]{1,6}\\.[0-9]{1,6}(\\.[0-9]{1,6})?\\.apk")) continue;
            String version = name.substring("Seele-Android-".length(), name.length() - 4);
            String expected = DOWNLOAD + tag + "/" + name;
            if (asset.optLong("size") > 0 && asset.optLong("size") <= MAX_APK &&
                    newer(version,newest) && expected.equals(asset.optString("browser_download_url"))) {
                newest = version;
                url = expected;
            }
        }
        return url;
    }

    static boolean newer(String first, String second) {
        String[] a = first.split("\\."), b = second.split("\\.");
        for (int i = 0; i < Math.max(a.length,b.length); i++) {
            int left = i < a.length ? Integer.parseInt(a[i]) : 0;
            int right = i < b.length ? Integer.parseInt(b[i]) : 0;
            if (left != right) return left > right;
        }
        return false;
    }

    @SuppressWarnings("deprecation") private boolean verified(File file) throws PackageManager.NameNotFoundException {
        if (!file.isFile()) return false;
        PackageManager pm = host.getPackageManager();
        PackageInfo installed = pm.getPackageInfo(host.getPackageName(), PackageManager.GET_SIGNATURES);
        PackageInfo update = pm.getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNATURES);
        return update != null && host.getPackageName().equals(update.packageName) &&
            update.versionCode > installed.versionCode && installed.signatures != null &&
            installed.signatures.length > 0 && Arrays.equals(installed.signatures, update.signatures);
    }

    private static HttpURLConnection connect(String address) throws Exception {
        URL url = new URL(address);
        for (int i = 0; i < 5; i++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || !("api.github.com".equals(host) || "github.com".equals(host) ||
                    "release-assets.githubusercontent.com".equals(host) || "objects.githubusercontent.com".equals(host))) {
                throw new SecurityException("Unexpected update host");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent","Seele-Android-Updater");
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(20000);
            int status = connection.getResponseCode();
            if (status == 200) return connection;
            String next = connection.getHeaderField("Location");
            connection.disconnect();
            if (status < 300 || status >= 400 || next == null) break;
            url = new URL(url, next);
        }
        throw new java.io.IOException("Update request failed");
    }

    private static void copy(InputStream input, java.io.OutputStream output, int limit) throws java.io.IOException {
        byte[] buffer = new byte[32768];
        long total = 0;
        for (int count; (count = input.read(buffer)) != -1;) {
            total += count;
            if (total > limit) throw new java.io.IOException("Update exceeds size limit");
            output.write(buffer,0,count);
        }
    }

    private String label(String ru, String en, String de) {
        String language = Locale.getDefault().getLanguage();
        return "ru".equals(language) ? ru : "de".equals(language) ? de : en;
    }

    private void showReady() {
        if (!ready || !foreground || prompted || host.isFinishing() || host.isDestroyed()) return;
        prompted = true;
        new AlertDialog.Builder(host)
            .setTitle(label("Обновление Seele готово","Seele update ready","Seele-Update verfügbar"))
            .setMessage(label("Подтверди установку в окне Android.","Confirm installation in the Android dialog.","Bestätige die Installation im Android-Dialog."))
            .setNegativeButton(label("Позже","Later","Später"),null)
            .setPositiveButton(label("Установить","Install","Installieren"),(dialog, which) -> install())
            .show();
    }

    private void install() {
        try {
            if (!host.getPackageManager().canRequestPackageInstalls()) {
                awaitingPermission = true;
                host.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:" + host.getPackageName())));
                return;
            }
            Uri uri = Uri.parse("content://" + host.getPackageName() + ".seele.updates/" + APK_FILE);
            host.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, APK_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (RuntimeException error) {
            awaitingPermission = false;
            android.widget.Toast.makeText(host,label("Не удалось открыть установщик.","Could not open the installer.","Installationsprogramm konnte nicht geöffnet werden."),android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override public void onActivityPaused(Activity activity) { if (activity == host) foreground = false; }
    @Override public void onActivityDestroyed(Activity activity) {
        if (activity == host) host.getApplication().unregisterActivityLifecycleCallbacks(this);
    }
    @Override public void onActivityCreated(Activity a, Bundle state) {}
    @Override public void onActivityStarted(Activity a) {}
    @Override public void onActivityStopped(Activity a) {}
    @Override public void onActivitySaveInstanceState(Activity a, Bundle state) {}

    public static final class ApkProvider extends ContentProvider {
        @Override public boolean onCreate() { return true; }
        @Override public String getType(Uri uri) { return APK_TYPE; }
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            if (!"r".equals(mode) || !("/" + APK_FILE).equals(uri.getPath())) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(new File(getContext().getCacheDir(), APK_FILE),ParcelFileDescriptor.MODE_READ_ONLY);
        }
        @Override public Cursor query(Uri uri, String[] columns, String filter, String[] args, String order) {
            if (!("/" + APK_FILE).equals(uri.getPath())) return null;
            if (columns == null) columns = new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
            MatrixCursor cursor = new MatrixCursor(columns);
            MatrixCursor.RowBuilder row = cursor.newRow();
            File file = new File(getContext().getCacheDir(), APK_FILE);
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(APK_FILE);
                else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
                else row.add(null);
            }
            return cursor;
        }
        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues values, String filter, String[] args) { throw new UnsupportedOperationException(); }
        @Override public int delete(Uri uri, String filter, String[] args) { throw new UnsupportedOperationException(); }
    }
}
