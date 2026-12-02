package app.palestra.coach;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** adb shell am broadcast -n app.palestra.coach/.DebugReceiver -a START --ei sec 20 --es label "Prova" --es mode tapping */
public class DebugReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent i) {
        String a = i.getAction();
        if ("START".equals(a)) {
            int sec = i.getIntExtra("sec", 30);
            RestNotifier.start(ctx, System.currentTimeMillis() + sec * 1000L, sec,
                    i.hasExtra("label") ? i.getStringExtra("label") : "Prova", i.hasExtra("mode") ? i.getStringExtra("mode") : "tapping", 0.9f);
        } else if ("STOP".equals(a)) {
            RestNotifier.stop(ctx);
        } else if ("SOUND".equals(a)) {
            SoundPlayer.play(ctx, i.hasExtra("kind") ? i.getStringExtra("kind") : "tapping", 0.9f, null);
        }
    }
}
