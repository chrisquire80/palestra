package app.palestra.coach;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Dopo riavvio, cambio ora o aggiornamento dell'app, riprogramma i promemoria salvati. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        ReminderScheduler.reschedule(context);
        TodayWidget.updateAll(context);
        try { SessionNotifier.render(context.getApplicationContext()); } catch (Exception ignored) {}
    }
}
