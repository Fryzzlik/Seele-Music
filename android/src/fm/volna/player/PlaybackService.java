package fm.volna.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.LruCache;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class PlaybackService extends Service {
    static final String LOAD = "fm.volna.player.LOAD";
    private static final String CHANNEL = "volna-playback";
    private static final int NOTIFICATION = 21;
    private static final String LIKE = "like", DISLIKE = "dislike", WEB = "web-state";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkLoader = Executors.newSingleThreadExecutor();
    private final LruCache<URI, Bitmap> artworkCache = new LruCache<>(8);
    private URI artworkAddress;
    private Bitmap artwork;
    private Future<?> artworkJob;
    private final ArrayList<Track> queue = new ArrayList<>();
    private final LinkedHashMap<String, JSONObject> pendingFeedback = new LinkedHashMap<>();
    private final AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    private final LocalBinder binder = new LocalBinder();
    private AudioManager audioManager;
    private AudioFocusRequest focus;
    private MediaSession session;
    private Context textContext;
    private Consumer<JSONObject> observer;
    private Slot active, staged;
    private Track webTrack;
    private boolean webPlaying, webBuffering, handingOff;
    private boolean wave;
    private long webPosition, webDuration;
    private int index = -1;
    private boolean wanted, foreground, hasFocus, resumeAfterFocus;
    private float volume = .72f;
    private PowerManager.WakeLock webLock;
    private String event = "status";
    private final Runnable handoffTimeout = () -> {
        if (handingOff) stopPlayback();
    };

    static final class Track {
        final String id, title, artist, kind;
        final List<String> urls;
        final JSONObject data;

        private Track(JSONObject data, List<String> urls) {
            this.data = data;
            id = data.optString("id");
            title = data.optString("title", "Ongaku");
            artist = data.optString("artist");
            kind = "preview".equals(data.optString("kind")) ? "preview" : "direct";
            this.urls = urls;
        }

        static Track read(JSONObject object) {
            if (!valid(object)) return null;
            JSONArray sources = object.optJSONArray("urls");
            if (sources == null) return null;
            List<String> urls = new ArrayList<>();
            for (int i = 0; i < Math.min(3, sources.length()); i++) {
                String url = sources.optString(i);
                if (url.length() > 6000) continue;
                Uri parsed = Uri.parse(url);
                String host = parsed.getHost();
                if ("https".equals(parsed.getScheme()) && host != null && host.indexOf('.') > 0
                        && parsed.getUserInfo() == null && !host.endsWith(".local") && !host.startsWith("127.")) urls.add(url);
            }
            return urls.isEmpty() ? null : new Track(object, urls);
        }

        static Track readWeb(JSONObject object) {
            return valid(object) ? new Track(object, java.util.Collections.emptyList()) : null;
        }

        private static boolean valid(JSONObject object) {
            return object != null && !object.optString("id").isEmpty() && object.optString("id").length() <= 480;
        }
    }

    private static final class Slot {
        final Track track;
        final int source;
        final MediaPlayer player;
        boolean ready;
        boolean linked;
        Runnable timeout;

        Slot(Track track, int source, MediaPlayer player) {
            this.track = track;
            this.source = source;
            this.player = player;
        }
    }

    final class LocalBinder extends Binder {
        PlaybackService service() { return PlaybackService.this; }
    }

    @Override public IBinder onBind(Intent intent) { return binder; }
    boolean foregroundRunning() { return foreground; }

    @Override public void onCreate() {
        super.onCreate();
        textContext = this;
        createChannel();
        audioManager = getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attributes)
                .setOnAudioFocusChangeListener(this::onFocusChange).setWillPauseWhenDucked(false).build();
        session = new MediaSession(this, "Ongaku");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setSessionActivity(openApp());
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { play(); }
            @Override public void onPause() { pause(); }
            @Override public void onStop() { stopFromControl(); }
            @Override public void onSeekTo(long position) { seek(position); }
            @Override public void onSkipToNext() { skip(1); }
            @Override public void onSkipToPrevious() { skip(-1); }
            @Override public void onCustomAction(String action, Bundle extras) { feedback(action); }
        });
    }

    void setLanguage(String language) {
        if (!"ru".equals(language) && !"en".equals(language) && !"de".equals(language)) return;
        Configuration configuration = new Configuration(getResources().getConfiguration());
        configuration.setLocale(Locale.forLanguageTag(language));
        textContext = createConfigurationContext(configuration);
        createChannel();
        update();
    }

    private void createChannel() {
        NotificationChannel channel = new NotificationChannel(CHANNEL,
                textContext.getString(R.string.playback_channel), NotificationManager.IMPORTANCE_LOW);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (LOAD.equals(action)) {
            ensureForeground();
            try { command(new JSONObject(intent.getStringExtra("command"))); }
            catch (Exception error) { stopPlayback(); }
        } else if ("pause".equals(action)) pause();
        else if ("play".equals(action)) play();
        else if ("next".equals(action)) skip(1);
        else if ("previous".equals(action)) skip(-1);
        else if (LIKE.equals(action) || DISLIKE.equals(action)) feedback(action);
        else if ("stop".equals(action)) stopFromControl();
        return START_NOT_STICKY;
    }

    void command(JSONObject command) {
        switch (command.optString("type")) {
            case "play":
                Track track = Track.read(command.optJSONObject("item"));
                if (track != null) {
                    clearWebPlayback();
                    wave = track.data.optBoolean("wave");
                    volume = (float) Math.max(0, Math.min(1, command.optDouble("volume", volume)));
                    if (index >= 0 && queue.get(index).id.equals(track.id)) queue.remove(index);
                    while (queue.size() > index+1) queue.remove(queue.size()-1);
                    queue.add(track);
                    int nextIndex = queue.size()-1;
                    if (queue.size() > 80) { queue.remove(0); nextIndex--; }
                    activate(nextIndex);
                }
                break;
            case WEB: mirrorWebPlayback(command); break;
            case "release": handOffNative(); break;
            case "feedback-ack": pendingFeedback.remove(command.optString("id")); break;
            case "liked": {
                Track current = currentTrack();
                if (current != null && current.id.equals(command.optString("id"))) {
                    setLiked(current, command.optBoolean("value"));
                    wave = command.optBoolean("wave");
                    update();
                }
                break;
            }
            case "skip-ready":
                if (active == null || !active.track.id.equals(command.optString("parent"))) return;
                String target = command.optString("id");
                if (staged != null && staged.ready && staged.track.id.equals(target)) skip(1);
                else if (index > 0 && queue.get(index-1).id.equals(target)) skip(-1);
                break;
            case "queue":
                if (index < 0 || !queue.get(index).id.equals(command.optString("parent"))) return;
                JSONArray next = command.optJSONArray("items");
                if (next == null) return;
                Track first = Track.read(next.optJSONObject(0));
                if (staged != null && (first == null || !staged.track.id.equals(first.id))) clearStage();
                while (queue.size() > index+1) queue.remove(queue.size()-1);
                for (int i = 0; i < Math.min(4, next.length()); i++) {
                    Track item = Track.read(next.optJSONObject(i));
                    if (item != null && !item.id.equals(queue.get(queue.size()-1).id)) queue.add(item);
                }
                prepareNext();
                update();
                break;
            case "play-current": play(); break;
            case "pause": pause(); break;
            case "stop": stopPlayback(); break;
            case "seek": seek(command.optLong("position")); break;
            case "volume":
                volume = (float) Math.max(0, Math.min(1, command.optDouble("value", volume)));
                applyVolume(active);
                applyVolume(staged);
                break;
            case "sync": replayFeedback(); send(); break;
            default: break;
        }
    }

    private Track currentTrack() {
        return active == null ? webTrack : active.track;
    }

    private void mirrorWebPlayback(JSONObject command) {
        Track track = Track.readWeb(command.optJSONObject("item"));
        if (track == null) return;
        boolean playing = command.optBoolean("playing"), buffering = command.optBoolean("buffering");
        if ((!foreground && !playing && !buffering) || (active != null && !playing)) return;
        clearNativePlayback();
        clearWebPlayback();
        webTrack = track;
        wave = track.data.optBoolean("wave");
        webPlaying = playing;
        webBuffering = buffering;
        webPosition = Math.max(0, command.optLong("position"));
        webDuration = Math.max(0, command.optLong("duration"));
        holdWebLock(playing || buffering);
        if (buffering && !playing) {
            handingOff = true;
            handler.postDelayed(handoffTimeout, 22000);
        }
        ensureForeground();
        update();
    }

    private void handOffNative() {
        if (active == null) return;
        Track track = active.track;
        long position = position(), duration = duration();
        clearNativePlayback();
        clearWebPlayback();
        webTrack = track;
        webPosition = position;
        webDuration = duration;
        webBuffering = handingOff = true;
        handler.postDelayed(handoffTimeout, 22000);
        update();
    }

    // YouTube plays inside the WebView, so the CPU must stay awake while the screen is off.
    private void holdWebLock(boolean hold) {
        if (webLock == null) {
            webLock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Ongaku:web");
            webLock.setReferenceCounted(false);
        }
        if (hold) webLock.acquire(6 * 60 * 60 * 1000L);
        else if (webLock.isHeld()) webLock.release();
    }

    private void clearWebPlayback() {
        holdWebLock(false);
        handler.removeCallbacks(handoffTimeout);
        webTrack = null;
        webPlaying = webBuffering = handingOff = false;
        webPosition = webDuration = 0;
    }

    private void setLiked(Track track, boolean liked) {
        try { track.data.put("liked", liked); }
        catch (JSONException ignored) {}
    }

    private void sendControl(String action, Track track, Long position, boolean remember) {
        if (track == null) return;
        try {
            JSONObject control = new JSONObject().put("event", "control").put("action", action)
                    .put("track", new JSONObject(track.data.toString())).put("wave", wave);
            if (DISLIKE.equals(action)) control.put("replan", true);
            if (position != null) control.put("position", position);
            if (remember) {
                String id = UUID.randomUUID().toString();
                control.put("id", id);
                pendingFeedback.put(id, control);
                if (pendingFeedback.size() > 100) pendingFeedback.remove(pendingFeedback.keySet().iterator().next());
            }
            if (observer != null) observer.accept(control);
        } catch (JSONException ignored) {}
    }

    private void replayFeedback() {
        if (observer != null) for (JSONObject item : pendingFeedback.values()) observer.accept(item);
    }

    private void feedback(String action) {
        Track track = currentTrack();
        if (track == null || (!LIKE.equals(action) && !DISLIKE.equals(action))) return;
        if (DISLIKE.equals(action) && !wave) return;
        setLiked(track, LIKE.equals(action) && !track.data.optBoolean("liked"));
        if (DISLIKE.equals(action)) {
            clearStage();
            while (queue.size() > index+1) queue.remove(queue.size()-1);
            if (active != null) pause();
        }
        sendControl(action, track, null, true);
        update();
    }

    private void stopFromControl() {
        sendControl("stop", webTrack, null, false);
        stopPlayback();
    }

    private void activate(int position) {
        if (position < 0 || position >= queue.size()) return;
        replaceActive(null);
        clearStage();
        index = position;
        event = "status";
        wanted = true;
        ensureForeground();
        requestFocus();
        active = open(queue.get(index), 0);
        prepareNext();
        update();
    }

    private Slot open(Track track, int source) {
        MediaPlayer player = new MediaPlayer();
        Slot slot = new Slot(track, source, player);
        player.setAudioAttributes(attributes);
        player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
        player.setOnPreparedListener(mp -> {
            handler.removeCallbacks(slot.timeout);
            if (slot != active && slot != staged) return;
            slot.ready = true;
            applyVolume(slot);
            if (slot == active && wanted && hasFocus) start(slot);
            linkNext();
            update();
        });
        player.setOnCompletionListener(mp -> { if (slot == active) complete(); });
        player.setOnErrorListener((mp, what, extra) -> {
            handler.post(() -> sourceFailed(slot));
            return true;
        });
        slot.timeout = () -> { if (!slot.ready) sourceFailed(slot); };
        try {
            player.setDataSource(track.urls.get(source));
            player.prepareAsync();
            handler.postDelayed(slot.timeout, track.urls.size() > 1 ? 2300 : 4300);
        } catch (Exception error) {
            handler.post(() -> sourceFailed(slot));
        }
        return slot;
    }

    private void prepareNext() {
        if (staged == null && index >= 0 && index+1 < queue.size()) staged = open(queue.get(index+1), 0);
    }

    private void linkNext() {
        if (active == null || staged == null || !active.ready || !staged.ready || staged.linked) return;
        try {
            active.player.setNextMediaPlayer(staged.player);
            staged.linked = true;
        } catch (IllegalArgumentException | IllegalStateException ignored) {}
    }

    private void clearStage() {
        if (staged == null) return;
        if (staged.linked && active != null) {
            try { active.player.setNextMediaPlayer(null); }
            catch (IllegalStateException ignored) {}
        }
        release(staged);
        staged = null;
    }

    private void replaceActive(Slot replacement) {
        Slot old = active;
        active = replacement;
        release(old);
    }

    private void release(Slot slot) {
        if (slot == null) return;
        handler.removeCallbacks(slot.timeout);
        slot.player.release();
    }

    private void promoteNext() {
        Slot next = staged;
        staged = null;
        replaceActive(next);
        index++;
        event = "status";
        if (next.ready && wanted && hasFocus && !isPlaying()) start(next);
        prepareNext();
        update();
    }

    private void complete() {
        if (staged != null) { promoteNext(); return; }
        if (index+1 < queue.size()) { activate(index+1); return; }
        publishTerminal("ended");
    }

    private void sourceFailed(Slot slot) {
        if (slot != active && slot != staged) return;
        if (slot == staged) {
            boolean retry = slot.source+1 < slot.track.urls.size();
            clearStage();
            if (retry) staged = open(slot.track, slot.source+1);
            return;
        }
        if (slot.source+1 < slot.track.urls.size()) {
            replaceActive(open(slot.track, slot.source+1));
            if (staged != null) staged.linked = false;
        } else if (staged != null) {
            promoteNext();
        } else if (index+1 < queue.size()) {
            activate(index+1);
        } else {
            publishTerminal("error");
        }
    }

    private void publishTerminal(String type) {
        Slot finished = active;
        event = type;
        wanted = false;
        update();
        handler.postDelayed(() -> {
            if (active == finished && type.equals(event)) {
                endForeground();
                stopSelf();
            }
        }, 25000);
    }

    private void skip(int direction) {
        if (direction > 0 && staged != null) {
            if (staged.linked && active != null) {
                try { active.player.setNextMediaPlayer(null); } catch (IllegalStateException ignored) {}
            }
            wanted = true;
            requestFocus();
            promoteNext();
        } else if (index+direction >= 0 && index+direction < queue.size()) activate(index+direction);
        else if (observer != null) sendControl(direction > 0 ? "next" : "previous", currentTrack(), null, false);
        else if (direction < 0) seek(0);
    }

    private void requestFocus() {
        if (!hasFocus) hasFocus = audioManager.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void onFocusChange(int change) {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasFocus = true;
            if (resumeAfterFocus) play();
            resumeAfterFocus = false;
        } else {
            hasFocus = false;
            resumeAfterFocus = wanted && change != AudioManager.AUDIOFOCUS_LOSS;
            pauseAudio();
            if (!resumeAfterFocus) wanted = false;
            update();
        }
    }

    private void start(Slot slot) {
        try { slot.player.start(); }
        catch (IllegalStateException error) { handler.post(() -> sourceFailed(slot)); }
    }

    private void applyVolume(Slot slot) {
        if (slot != null && slot.ready) slot.player.setVolume(volume, volume);
    }

    private void play() {
        if (active == null) {
            sendControl("play", webTrack, null, false);
            return;
        }
        if ("error".equals(event)) { activate(index); return; }
        event = "status";
        wanted = true;
        ensureForeground();
        requestFocus();
        if (active.ready && hasFocus) start(active);
        update();
    }

    private void pauseAudio() {
        if (isPlaying()) active.player.pause();
    }

    private void pause() {
        if (active == null) {
            sendControl("pause", webTrack, null, false);
            webPlaying = webBuffering = handingOff = false;
            holdWebLock(false);
            handler.removeCallbacks(handoffTimeout);
            update();
            return;
        }
        wanted = false;
        resumeAfterFocus = false;
        pauseAudio();
        update();
    }

    private void seek(long position) {
        if (active == null) {
            sendControl("seek", webTrack, position, false);
            return;
        }
        if (!active.ready) return;
        active.player.seekTo(Math.max(0, Math.min(position, duration())), MediaPlayer.SEEK_CLOSEST);
        update();
    }

    void stopPlayback() {
        wave = false;
        clearNativePlayback();
        clearWebPlayback();
        endForeground();
        update();
        stopSelf();
    }

    void endSession() {
        pendingFeedback.clear();
        stopPlayback();
    }

    private void clearNativePlayback() {
        clearStage();
        replaceActive(null);
        queue.clear();
        index = -1;
        wanted = resumeAfterFocus = false;
        event = "status";
        if (hasFocus) audioManager.abandonAudioFocusRequest(focus);
        hasFocus = false;
    }

    private int position() {
        try { return active != null && active.ready ? active.player.getCurrentPosition() : 0; }
        catch (IllegalStateException ignored) { return 0; }
    }

    private int duration() {
        try { return active != null && active.ready ? Math.max(active.player.getDuration(), 0) : 0; }
        catch (IllegalStateException ignored) { return 0; }
    }

    private boolean isPlaying() {
        try { return active != null && active.ready && active.player.isPlaying(); }
        catch (IllegalStateException ignored) { return false; }
    }

    void subscribe(Consumer<JSONObject> target) {
        observer = target;
        handler.removeCallbacks(clock);
        if (target != null) {
            replayFeedback();
            clock.run();
        }
    }

    private final Runnable clock = new Runnable() {
        @Override public void run() {
            if (observer == null) return;
            if (active != null) send();
            handler.postDelayed(this, 400);
        }
    };

    private void send() {
        if (observer == null || webTrack != null) return;
        try {
            JSONObject status = new JSONObject()
                    .put("event", event)
                    .put("playing", isPlaying())
                    .put("buffering", active != null && wanted && (!active.ready || !isPlaying()))
                    .put("position", position())
                    .put("duration", duration());
            if (active != null) {
                status.put("track", active.track.data);
                if (staged != null && staged.ready) status.put("nextId", staged.track.id);
                if (index > 0) status.put("previousId", queue.get(index-1).id);
            }
            observer.accept(status);
        } catch (JSONException ignored) {}
    }

    private void update() {
        if (session == null) return;
        Track track = currentTrack();
        updateArtwork(track);
        boolean playing = webTrack == null ? isPlaying() : webPlaying;
        boolean buffering = webTrack == null ? wanted && !playing : webBuffering;
        int state = track == null ? PlaybackState.STATE_NONE : playing ? PlaybackState.STATE_PLAYING
                : buffering ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED;
        long controls = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SEEK_TO;
        if (track != null) controls |= PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SKIP_TO_NEXT;
        session.setActive(track != null);
        PlaybackState.Builder stateBuilder = new PlaybackState.Builder().setActions(controls)
                .setState(state, webTrack == null ? position() : webPosition, playing ? 1 : 0, SystemClock.elapsedRealtime());
        if (track != null) {
            MediaMetadata.Builder metadata = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, webTrack == null ? duration() : webDuration);
            if (artwork != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork)
                    .putBitmap(MediaMetadata.METADATA_KEY_ART, artwork);
            session.setMetadata(metadata.build());
            stateBuilder.addCustomAction(LIKE, likeLabel(track), likeIcon(track));
            if (wave) stateBuilder.addCustomAction(DISLIKE, textContext.getString(R.string.dislike_track), R.drawable.media_dislike);
        } else session.setMetadata(null);
        session.setPlaybackState(stateBuilder.build());
        if (foreground) getSystemService(NotificationManager.class).notify(NOTIFICATION, notification());
        send();
    }

    private void updateArtwork(Track track) {
        URI address = track == null ? null : TrackArtwork.address(track.data.optString("cover", ""));
        if (java.util.Objects.equals(address, artworkAddress)) return;
        if (artworkJob != null) artworkJob.cancel(true);
        artworkAddress = address;
        artwork = address == null ? null : artworkCache.get(address);
        if (address == null || artwork != null) return;
        artworkJob = artworkLoader.submit(() -> {
            Bitmap image = TrackArtwork.load(address);
            if (image == null) return;
            handler.post(() -> {
                if (!address.equals(artworkAddress)) return;
                artworkCache.put(address, image);
                artwork = image;
                update();
            });
        });
    }

    private PendingIntent openApp() {
        return PendingIntent.getActivity(this, 0, new Intent(this, VolnaActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent notificationAction(String action) {
        return PendingIntent.getService(this, action.hashCode(),
                new Intent(this, PlaybackService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
    }

    private String likeLabel(Track track) {
        return textContext.getString(track.data.optBoolean("liked") ? R.string.unlike_track : R.string.like_track);
    }

    private int likeIcon(Track track) {
        return track.data.optBoolean("liked") ? R.drawable.media_liked : R.drawable.media_like;
    }

    private Notification notification() {
        Track track = currentTrack();
        boolean playing = webTrack == null ? wanted : webPlaying || webBuffering;
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(track == null ? textContext.getString(R.string.app_name) : track.title)
                .setContentText(track == null ? textContext.getString(R.string.playback_preparing) : track.artist)
                .setCategory(Notification.CATEGORY_TRANSPORT).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(openApp()).setDeleteIntent(notificationAction("stop")).setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, textContext.getString(R.string.previous_track), notificationAction("previous")).build())
                .addAction(new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        textContext.getString(playing ? R.string.pause_track : R.string.play_track), notificationAction(playing ? "pause" : "play")).build())
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, textContext.getString(R.string.next_track), notificationAction("next")).build())
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0,1,2));
        if (track != null) {
            builder.addAction(new Notification.Action.Builder(likeIcon(track), likeLabel(track), notificationAction(LIKE)).build());
            if (wave) builder.addAction(new Notification.Action.Builder(R.drawable.media_dislike,
                    textContext.getString(R.string.dislike_track), notificationAction(DISLIKE)).build());
        }
        if (track != null && artwork != null) builder.setLargeIcon(artwork);
        return builder.build();
    }

    private void ensureForeground() {
        if (foreground) return;
        updateArtwork(currentTrack());
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION, notification(), android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else startForeground(NOTIFICATION, notification());
        foreground = true;
    }

    private void endForeground() {
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE);
        foreground = false;
        audioManager.abandonAudioFocusRequest(focus);
        hasFocus = false;
    }

    @Override public void onDestroy() {
        observer = null;
        artworkAddress = null;
        artworkLoader.shutdownNow();
        handler.removeCallbacksAndMessages(null);
        clearStage();
        replaceActive(null);
        endForeground();
        holdWebLock(false);
        session.release();
        super.onDestroy();
    }
}
