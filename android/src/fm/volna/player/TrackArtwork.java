package fm.volna.player;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import javax.net.ssl.HttpsURLConnection;

final class TrackArtwork {
    private static final URI SITE = URI.create(VolnaActivity.SITE + "/");
    private static final int MAX_BYTES = 3 * 1024 * 1024;
    private static final int MAX_EDGE = 384;

    private TrackArtwork() {}

    static URI address(String value) {
        if (value.isEmpty() || value.length() > 3000) return null;
        try {
            URI url = SITE.resolve(value).normalize();
            if (!"https".equalsIgnoreCase(url.getScheme()) || url.getHost() == null
                    || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443)) return null;
            if (SITE.getHost().equalsIgnoreCase(url.getHost()) && !isSiteAsset(url)) return null;
            return url;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static boolean isSiteAsset(URI url) {
        return SITE.getHost().equalsIgnoreCase(url.getHost()) && url.getPath().startsWith("/assets/");
    }

    static Bitmap load(URI url) {
        HttpsURLConnection connection = null;
        try {
            connection = (HttpsURLConnection) url.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(3000);
            connection.setReadTimeout(3000);
            connection.setRequestProperty("Accept", "image/*");
            if (isSiteAsset(url)) {
                String cookies = CookieManager.getInstance().getCookie(url.toString());
                if (cookies != null) connection.setRequestProperty("Cookie", cookies);
            }
            if (connection.getResponseCode() != 200 || connection.getContentLength() > MAX_BYTES) return null;
            String type = connection.getContentType();
            if (type == null || !type.startsWith("image/")) return null;
            try (InputStream input = connection.getInputStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int count;
                while (!Thread.currentThread().isInterrupted() && (count = input.read(buffer)) != -1) {
                    if (bytes.size() + count > MAX_BYTES) return null;
                    bytes.write(buffer, 0, count);
                }
                return Thread.currentThread().isInterrupted() ? null : decode(bytes.toByteArray());
            }
        } catch (IOException | IllegalArgumentException ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static Bitmap decode(byte[] bytes) {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        int edge = Math.max(options.outWidth, options.outHeight);
        if (options.outWidth < 1 || options.outHeight < 1 || edge > 8192) return null;
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (edge / options.inSampleSize > 2 * MAX_EDGE) options.inSampleSize *= 2;
        Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (image == null) return null;
        edge = Math.max(image.getWidth(), image.getHeight());
        if (edge <= MAX_EDGE) return image;
        return Bitmap.createScaledBitmap(image, Math.max(1, image.getWidth() * MAX_EDGE / edge),
                Math.max(1, image.getHeight() * MAX_EDGE / edge), true);
    }
}
