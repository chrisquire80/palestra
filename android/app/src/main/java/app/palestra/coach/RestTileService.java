package app.palestra.coach;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** Riquadro nelle impostazioni rapide: avvia il recupero con la durata scelta in app. */
public class RestTileService extends TileService {
    @Override
    public void onStartListening() {
        refresh();
    }

    @Override
    public void onClick() {
        if (isLocked()) {
            unlockAndRun(new Runnable() { @Override public void run() { perform(); } });
        } else {
            perform();
        }
    }

    private void perform() {
        RestState s = RestState.load(this);
        boolean running = s.running && s.endAt > System.currentTimeMillis();
        if (running) {
            openApp();
            return;
        }
        if (!notificationsOn()) {
            openApp();
            return;
        }
        RestPrefs.startDefault(this);
        refresh();
    }

    private boolean notificationsOn() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private void openApp() {
        Intent i = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 8, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(pi);
        else startActivityAndCollapse(i);
    }

    private void refresh() {
        Tile tile = getQsTile();
        if (tile == null) return;
        RestState s = RestState.load(this);
        boolean running = s.running && s.endAt > System.currentTimeMillis();
        tile.setState(running ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        tile.setLabel(getString(R.string.tile_label));
        if (Build.VERSION.SDK_INT >= 29) tile.setSubtitle(running ? "In corso" : "Avvia");
        tile.updateTile();
    }

    static void requestUpdate(Context ctx) {
        try {
            requestListeningState(ctx.getApplicationContext(), new android.content.ComponentName(ctx, RestTileService.class));
        } catch (Exception ignored) {}
    }
}
