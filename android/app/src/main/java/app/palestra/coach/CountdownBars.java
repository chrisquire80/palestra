package app.palestra.coach;

import android.app.Notification;
import android.content.Context;
import android.graphics.drawable.Icon;

import androidx.annotation.DoNotInline;
import androidx.annotation.Keep;

/**
 * ProgressStyle è API 36. Questa classe si carica solo da un ramo {@code SDK_INT >= 36}:
 * su Android più vecchio Notification.ProgressStyle non esiste e non va risolta.
 * R8 non deve inlineare apply() dentro RestNotifier, altrimenti il rilascio risolve
 * la classe anche sui telefoni precedenti.
 */
@Keep
final class CountdownBars {
    private CountdownBars() {}

    @DoNotInline
    static void apply(Notification.Builder b, Context ctx, int elapsed, int chalkLen, int chalkColor,
                      int warnLen, int warnColor) {
        Notification.ProgressStyle style = new Notification.ProgressStyle()
                .setStyledByProgress(true)
                .setProgress(Math.max(0, elapsed))
                .setProgressTrackerIcon(Icon.createWithResource(ctx, R.drawable.ic_progress_tracker));
        if (chalkLen > 0) {
            style.addProgressSegment(new Notification.ProgressStyle.Segment(chalkLen).setId(1).setColor(chalkColor));
        }
        if (warnLen > 0) {
            style.addProgressSegment(new Notification.ProgressStyle.Segment(warnLen).setId(2).setColor(warnColor));
        }
        b.setStyle(style);
    }
}
