package app.palestra.coach;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;

/**
 * Suono di fine recupero. L'audio focus (AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK) viene preso solo per la durata del suono
 * e poi rilasciato sempre (completamento, errore o timeout): la musica (Spotify) torna a volume pieno.
 * Nessun audio silenzioso in loop, nessuna Media Session.
 */
final class SoundPlayer {
    private SoundPlayer() {}

    static int rawFor(String kind) {
        if ("beep".equals(kind)) return R.raw.rest_beep;
        if ("tick".equals(kind)) return R.raw.rest_tick;
        if ("pr".equals(kind)) return R.raw.rest_pr;
        return R.raw.rest_tapping;
    }

    /** @param done chiamato una sola volta, sul main thread, quando il suono e il focus sono stati rilasciati. */
    static void play(final Context ctx, String kind, float vol, final Runnable done) {
        final Handler h = new Handler(Looper.getMainLooper());
        final Context app = ctx.getApplicationContext();
        final AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        final AudioAttributes aa = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(aa)
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener(new AudioManager.OnAudioFocusChangeListener() {
                    @Override public void onAudioFocusChange(int change) {}
                })
                .build();
        final boolean[] finished = {false};
        final MediaPlayer[] holder = {null};
        final Runnable finish = new Runnable() {
            @Override public void run() {
                if (finished[0]) return;
                finished[0] = true;
                MediaPlayer mp = holder[0];
                if (mp != null) {
                    try { mp.stop(); } catch (Exception ignored) {}
                    try { mp.release(); } catch (Exception ignored) {}
                    holder[0] = null;
                }
                try { am.abandonAudioFocusRequest(focus); } catch (Exception ignored) {}
                if (done != null) done.run();
            }
        };
        try {
            am.requestAudioFocus(focus);
            AssetFileDescriptor afd = app.getResources().openRawResourceFd(rawFor(kind));
            MediaPlayer mp = new MediaPlayer();
            holder[0] = mp;
            mp.setAudioAttributes(aa);
            mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            afd.close();
            float v = Math.max(0.1f, Math.min(1f, vol));
            mp.setVolume(v, v);
            mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                @Override public void onCompletion(MediaPlayer m) { finish.run(); }
            });
            mp.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                @Override public boolean onError(MediaPlayer m, int what, int extra) { finish.run(); return true; }
            });
            mp.prepare();
            mp.start();
            h.postDelayed(finish, Math.max(2000, mp.getDuration() + 1500)); // rete di sicurezza: il focus va sempre rilasciato
        } catch (Exception e) {
            finish.run();
        }
    }
}
