package fm.volna.player;

import android.content.Context;
import android.media.MediaMetadataRetriever;
import android.system.ErrnoException;
import android.system.Os;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class SeeleYoutubeDownload {
    private static final long MAX_BYTES = 48L * 1024 * 1024;
    private static final long CACHE_BYTES = 96L * 1024 * 1024;
    private static final long CACHE_AGE = TimeUnit.HOURS.toMillis(24);
    private static final String VERSION = "2026.11.23";
    private final Context context;
    private final File bin;
    private final File root;
    private final File cache;
    private boolean running;

    SeeleYoutubeDownload(Context context) {
        this.context = context.getApplicationContext();
        bin = new File(context.getApplicationInfo().nativeLibraryDir);
        root = new File(context.getFilesDir(), "seele-ytdlp-layout2-" + VERSION);
        cache = new File(context.getCacheDir(), "seele-playback-cache");
    }

    boolean available() {
        return new File(bin,"libpython.so").canExecute() && new File(bin,"libqjs.so").canExecute();
    }

    WebResourceResponse fetch(String video) {
        if (!video.matches("[A-Za-z0-9_-]{11}")) return empty(404, "Not found");
        return fetchAudio("https://www.youtube.com/watch?v="+video,video,false);
    }

    WebResourceResponse fetchSoundCloud(String slug) {
        if (slug.length()>200 || !slug.matches("[A-Za-z0-9_-][A-Za-z0-9_.-]*/[A-Za-z0-9_-][A-Za-z0-9_.-]*") ||
                slug.matches(".*/(?:sets|tracks|likes)")) return empty(404, "Not found");
        try {
            byte[] digest=MessageDigest.getInstance("SHA-256").digest(slug.getBytes(StandardCharsets.UTF_8));
            StringBuilder key=new StringBuilder("sc-");
            for(byte value:digest) key.append(String.format(java.util.Locale.ROOT,"%02x",value&255));
            return fetchAudio("https://soundcloud.com/"+slug,key.toString(),true);
        } catch(java.security.NoSuchAlgorithmException error) {
            return empty(503,"Audio engine unavailable");
        }
    }

    private WebResourceResponse fetchAudio(String address,String cacheKey,boolean soundCloud) {
        File cached = new File(cache, cacheKey + ".audio");
        synchronized (this) {
            if (cached.isFile() && System.currentTimeMillis() - cached.lastModified() < CACHE_AGE) {
                try {
                    WebResourceResponse response = audioResponse(cached);
                    if (response != null) {
                        cached.setLastModified(System.currentTimeMillis());
                        return response;
                    }
                } catch (IOException ignored) {}
            }
            if (running) return empty(429,"Busy");
            running = true;
        }
        File audio = null;
        Process process = null;
        try {
            initialize();
            audio = File.createTempFile("seele-audio-", ".audio", context.getCacheDir());
            if (!audio.delete()) throw new IOException("Cannot prepare audio file");
            String path = audio.getAbsolutePath();
            ProcessBuilder builder = new ProcessBuilder(
                new File(bin,"libpython.so").getAbsolutePath(), new File(root,"yt-dlp").getAbsolutePath(),
                "--ignore-config","--no-cache-dir","--no-playlist","--no-part","--no-progress",
                "--age-limit","17","--match-filters","!is_live & duration < 7200",
                "--socket-timeout","12","--retries","1","--fragment-retries","1",
                "--js-runtimes","quickjs:"+ new File(bin,"libqjs.so").getAbsolutePath(),
                "--max-filesize","48M","-f",soundCloud
                    ?"bestaudio[ext=m4a][format_id!*=preview]/bestaudio[ext=mp3][format_id!*=preview]"
                    :"bestaudio[ext=m4a][protocol=https][audio_channels=2]/bestaudio[ext=webm][protocol=https]/bestaudio[ext=m4a][protocol=https]",
                "-o",path,"--",address);
            Map<String,String> env=builder.environment();
            File usr=new File(root,"usr");
            env.put("PYTHONHOME",usr.getAbsolutePath());
            env.put("LD_LIBRARY_PATH",new File(usr,"lib").getAbsolutePath());
            env.put("SSL_CERT_FILE",new File(usr,"etc/tls/cert.pem").getAbsolutePath());
            env.put("HOME",root.getAbsolutePath());
            env.put("TMPDIR",context.getCacheDir().getAbsolutePath());
            builder.redirectErrorStream(true);
            builder.redirectOutput(new File("/dev/null"));
            process=builder.start();
            if (!process.waitFor(100,TimeUnit.SECONDS)) return empty(504,"Timed out");
            if (process.exitValue()!=0 || audio.length()==0 || audio.length()>MAX_BYTES)
                return empty(404,"Audio unavailable");
            WebResourceResponse response = audioResponse(audio);
            if (response == null) return empty(415, "Audio format unavailable");
            synchronized (this) {
                if ((cache.isDirectory() || cache.mkdirs()) && audio.renameTo(cached)) {
                    cached.setLastModified(System.currentTimeMillis());
                    trimCache(cached);
                }
            }
            return response;
        } catch (IOException | RuntimeException error) {
            return empty(503,"Audio engine unavailable");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return empty(503,"Interrupted");
        } finally {
            if(process!=null && process.isAlive())process.destroyForcibly();
            if(audio!=null)audio.delete();
            synchronized (this) { running=false; }
        }
    }

    private WebResourceResponse audioResponse(File audio) throws IOException {
        if (audio.length() < 8 || audio.length() > MAX_BYTES) return null;
        String type;
        try (DataInputStream bytes = new DataInputStream(new FileInputStream(audio))) {
            int magic = bytes.readInt();
            if (magic == 0x1a45dfa3) type = "audio/webm";
            else if ((magic >>> 8) == 0x494433 || (magic & 0xffe00000) == 0xffe00000) type = "audio/mpeg";
            else if (bytes.readInt() == 0x66747970) type = "audio/mp4";
            else return null;
        }
        Map<String,String> headers = new HashMap<>();
        headers.put("Content-Length", Long.toString(audio.length()));
        headers.put("Cache-Control", "no-store");
        MediaMetadataRetriever metadata = new MediaMetadataRetriever();
        try {
            metadata.setDataSource(audio.getAbsolutePath());
            String milliseconds = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (milliseconds != null) headers.put("X-Seele-Audio-Duration", Double.toString(Long.parseLong(milliseconds) / 1000d));
        } catch (Exception ignored) {
        } finally {
            try { metadata.release(); } catch (Exception ignored) {}
        }
        // Android can rename or unlink an open file; WebView owns this descriptor.
        return new WebResourceResponse(type, null, 200, "OK", headers, new FileInputStream(audio));
    }

    private void trimCache(File current) {
        File[] items = cache.listFiles(file -> file.getName().matches("(?:[A-Za-z0-9_-]{11}|sc-[a-f0-9]{64})\\.audio"));
        if (items == null) return;
        java.util.Arrays.sort(items, java.util.Comparator.comparingLong(File::lastModified));
        long total = 0;
        for (File file : items) total += file.length();
        for (File file : items) {
            if (file.equals(current) || (total <= CACHE_BYTES && System.currentTimeMillis() - file.lastModified() < CACHE_AGE)) continue;
            long size = file.length();
            if (file.delete()) total -= size;
        }
    }

    static WebResourceResponse empty(int status,String reason) {
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","no-store");
        return new WebResourceResponse("text/plain","utf-8",status,reason,headers,new ByteArrayInputStream(new byte[0]));
    }

    private void initialize() throws IOException {
        if(new File(root,"ready").isFile())return;
        if(!root.isDirectory()&&!root.mkdirs())throw new IOException("Cannot initialize audio engine");
        try(ZipInputStream zip=new ZipInputStream(new FileInputStream(new File(bin,"libpython.zip.so")))){
            final String prefix=root.getCanonicalPath()+File.separator;
            for(ZipEntry entry;(entry=zip.getNextEntry())!=null;){
                File out=new File(root,entry.getName()).getCanonicalFile();
                if(!out.getPath().startsWith(prefix))throw new IOException("Invalid engine archive");
                if(entry.isDirectory()) {
                    if(!out.isDirectory()&&!out.mkdirs())throw new IOException("Cannot create engine directory");
                } else {
                    File parent=out.getParentFile();
                    if(!parent.isDirectory()&&!parent.mkdirs())throw new IOException("Cannot create engine directory");
                    copy(zip,out);
                }
            }
        }
        try(BufferedReader links=new BufferedReader(new InputStreamReader(context.getAssets().open("seele-engine/python-links.tsv")))){
            final String prefix=root.getCanonicalPath()+File.separator;
            for(String line;(line=links.readLine())!=null;){
                String[] pair=line.split("\t",-1);
                if(pair.length!=2 || !pair[1].matches("[A-Za-z0-9._+-]+") || pair[1].equals(".."))
                    throw new IOException("Invalid engine link");
                File link=new File(root,pair[0]);
                if(!link.getParentFile().getCanonicalPath().concat(File.separator).startsWith(prefix) ||
                    !link.delete())throw new IOException("Cannot replace engine link");
                Os.symlink(pair[1],link.getPath());
            }
        } catch(ErrnoException error) { throw new IOException("Cannot create engine link",error); }
        try(InputStream asset=context.getAssets().open("seele-engine/yt-dlp")) {copy(asset,new File(root,"yt-dlp"));}
        if(!new File(root,"ready").createNewFile())throw new IOException("Cannot finalize engine");
    }

    private static void copy(InputStream input,File output) throws IOException {
        try(OutputStream stream=new FileOutputStream(output)) {
            byte[] buffer=new byte[32768];
            for(int count;(count=input.read(buffer))!=-1;)stream.write(buffer,0,count);
        }
    }
}
