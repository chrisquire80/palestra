package app.palestra.coach;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.transition.AutoTransition;
import android.transition.TransitionManager;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Isola Dinamica flottante (stile Dynamic Island iOS) sopra qualsiasi app (Spotify, WhatsApp, Home)
 * durante il recupero. Si mostra solo quando Palestra e' in background e l'utente ha attivato l'opzione.
 * - Compatta (~176dp): pillola nera con punto lime + esercizio + countdown live (mm:ss) + barra lime
 * - Trascinabile col dito (ricorda la posizione)
 * - Espansa (1 tap): cronometro grande + pulsanti -15s, +15s, Stop e Focus
 * - A fine recupero: lampeggia "Vai! ✓" in lime per 2,6s poi scompare.
 */
final class IslandOverlay {
    private static final String PREFS = "ui";
    private static final String KEY_ENABLED = "island_enabled";
    private static final String KEY_X = "island_x";
    private static final String KEY_Y = "island_y";
    private static volatile Handler mainHandler;

    private static Handler main() {
        Handler h = mainHandler;
        if (h == null) {
            h = new Handler(Looper.getMainLooper());
            mainHandler = h;
        }
        return h;
    }

    private static volatile boolean appInForeground = false;
    private static View rootView;
    private static LinearLayout compactBox;
    private static LinearLayout expandedBox;
    private static TextView compactLabel;
    private static TextView compactTime;
    private static TextView expandedLabel;
    private static TextView expandedTime;
    private static View progressFill;
    private static boolean expanded = false;
    private static boolean showingDone = false;
    private static Runnable tickTask;

    private IslandOverlay() {}

    static boolean isEnabled(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getBoolean(KEY_ENABLED, false);
    }

    static boolean isPermitted(Context ctx) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx.getApplicationContext());
    }

    static String statusJson(Context ctx) {
        return "{\"enabled\":" + isEnabled(ctx) + ",\"permitted\":" + isPermitted(ctx) + "}";
    }

    static void setEnabled(Context ctx, boolean on) {
        Context app = ctx.getApplicationContext();
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ENABLED, on).apply();
        if (on && !isPermitted(app)) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + app.getPackageName()))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                app.startActivity(i);
            } catch (Exception ignored) {}
        }
        sync(app);
    }

    static void setAppForeground(Context ctx, boolean fg) {
        appInForeground = fg;
        sync(ctx.getApplicationContext());
    }

    static void showDoneFlash(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        if (!isEnabled(app) || !isPermitted(app) || appInForeground) {
            hide(app);
            return;
        }
        main().post(new Runnable() {
            @Override public void run() {
                showingDone = true;
                expanded = false;
                ensureAttached(app);
                if (rootView == null) return;
                applyMode();
                updateWidth(app);
                if (compactLabel != null) compactLabel.setText("Fine recupero");
                if (compactTime != null) {
                    compactTime.setText("Vai! ✓");
                    compactTime.setTextColor(0xFF7EE787);
                }
                main().postDelayed(new Runnable() {
                    @Override public void run() {
                        showingDone = false;
                        hideNow(app);
                    }
                }, 2600L);
            }
        });
    }

    static void sync(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        main().post(new Runnable() {
            @Override public void run() {
                if (showingDone) return;
                RestState s = RestState.load(app);
                long now = System.currentTimeMillis();
                boolean shouldShow = isEnabled(app) && isPermitted(app)
                        && !appInForeground && s.running && s.endAt > now + 400L;
                if (!shouldShow) {
                    hideNow(app);
                    return;
                }
                ensureAttached(app);
                updateContent(app, s, now);
                scheduleTick(app);
            }
        });
    }

    static void hide(final Context ctx) {
        final Context app = ctx.getApplicationContext();
        main().post(new Runnable() {
            @Override public void run() {
                showingDone = false;
                hideNow(app);
            }
        });
    }

    private static void scheduleTick(final Context app) {
        if (tickTask != null) main().removeCallbacks(tickTask);
        tickTask = new Runnable() {
            @Override public void run() {
                if (rootView == null || showingDone) return;
                RestState s = RestState.load(app);
                long now = System.currentTimeMillis();
                if (!isEnabled(app) || !isPermitted(app) || appInForeground || !s.running || s.endAt <= now + 300L) {
                    hideNow(app);
                    return;
                }
                updateContent(app, s, now);
                main().postDelayed(this, 500L);
            }
        };
        main().postDelayed(tickTask, 500L);
    }

    private static void updateContent(Context app, RestState s, long now) {
        int remSec = (int) Math.max(0, Math.ceil((s.endAt - now) / 1000.0));
        String mmss = formatMmSs(remSec);
        String lbl = (s.label == null || s.label.trim().isEmpty()) ? "Recupero" : s.label.trim();
        if (compactLabel != null) compactLabel.setText(lbl);
        if (compactTime != null) {
            compactTime.setText(mmss);
            compactTime.setTextColor(remSec <= 5 ? 0xFFFF9C94 : 0xFFD4F05A);
        }
        if (expandedLabel != null) expandedLabel.setText(lbl);
        if (expandedTime != null) {
            expandedTime.setText(mmss);
            expandedTime.setTextColor(remSec <= 5 ? 0xFFFF9C94 : 0xFFD4F05A);
        }
        if (progressFill != null && s.totalSec > 0) {
            float frac = Math.max(0f, Math.min(1f, remSec / (float) s.totalSec));
            LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) progressFill.getLayoutParams();
            lp.weight = frac;
            progressFill.setLayoutParams(lp);
        }
    }

    private static void ensureAttached(final Context app) {
        if (rootView != null) return;
        final WindowManager wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
        if (wm == null) return;

        final float d = app.getResources().getDisplayMetrics().density;
        LinearLayout container = new LinearLayout(app);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setBackground(pillBg(0xF50B0C09, 0x38FFFFFF, 22 * d, d));
        container.setElevation(10 * d);

        // --- Compact pill (176dp fixed width, balanced left/right) ---
        compactBox = new LinearLayout(app);
        compactBox.setOrientation(LinearLayout.HORIZONTAL);
        compactBox.setGravity(Gravity.CENTER_VERTICAL);
        compactBox.setPadding((int) (13 * d), (int) (7 * d), (int) (13 * d), (int) (5 * d));

        View dot = new View(app);
        dot.setBackground(circleBg(0xFFD4F05A));
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams((int) (7.5f * d), (int) (7.5f * d));
        dotLp.setMarginEnd((int) (7 * d));
        compactBox.addView(dot, dotLp);

        compactLabel = new TextView(app);
        compactLabel.setTextColor(0xFFF6F3EA);
        compactLabel.setTextSize(12.5f);
        compactLabel.setMaxLines(1);
        compactLabel.setEllipsize(TextUtils.TruncateAt.END);
        compactBox.addView(compactLabel, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        compactTime = new TextView(app);
        compactTime.setTextColor(0xFFD4F05A);
        compactTime.setTextSize(13.5f);
        compactTime.setTypeface(Typeface.DEFAULT_BOLD);
        compactTime.setPadding((int) (8 * d), 0, 0, 0);
        compactBox.addView(compactTime);

        container.addView(compactBox);

        // Slim lime progress bar inside compact pill
        LinearLayout progTrack = new LinearLayout(app);
        progTrack.setOrientation(LinearLayout.HORIZONTAL);
        progTrack.setPadding((int) (13 * d), 0, (int) (13 * d), (int) (4 * d));
        progTrack.setWeightSum(1f);
        progressFill = new View(app);
        progressFill.setBackground(pillBg(0xFFD4F05A, 0, 2 * d, 0));
        progTrack.addView(progressFill, new LinearLayout.LayoutParams(0, (int) (2.5f * d), 1f));
        container.addView(progTrack);

        // --- Expanded Dynamic Island card ---
        expandedBox = new LinearLayout(app);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setPadding((int) (16 * d), (int) (12 * d), (int) (16 * d), (int) (14 * d));
        expandedBox.setVisibility(View.GONE);

        LinearLayout expHead = new LinearLayout(app);
        expHead.setOrientation(LinearLayout.HORIZONTAL);
        expHead.setGravity(Gravity.CENTER_VERTICAL);
        TextView kicker = new TextView(app);
        kicker.setText("PALESTRA · RECUPERO");
        kicker.setTextColor(0xFFD4F05A);
        kicker.setTextSize(10.5f);
        kicker.setTypeface(Typeface.DEFAULT_BOLD);
        expHead.addView(kicker, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView collapseBtn = new TextView(app);
        collapseBtn.setText("⌃");
        collapseBtn.setTextColor(0xFFB4AF9F);
        collapseBtn.setTextSize(18f);
        collapseBtn.setPadding((int) (10 * d), 0, (int) (2 * d), 0);
        collapseBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                expanded = false;
                animateResize(app);
            }
        });
        expHead.addView(collapseBtn);
        expandedBox.addView(expHead);

        expandedLabel = new TextView(app);
        expandedLabel.setTextColor(0xFFF6F3EA);
        expandedLabel.setTextSize(14f);
        expandedLabel.setMaxLines(1);
        expandedLabel.setEllipsize(TextUtils.TruncateAt.END);
        expandedLabel.setPadding(0, (int) (4 * d), 0, 0);
        expandedBox.addView(expandedLabel);

        expandedTime = new TextView(app);
        expandedTime.setTextColor(0xFFD4F05A);
        expandedTime.setTextSize(30f);
        expandedTime.setTypeface(Typeface.DEFAULT_BOLD);
        expandedTime.setPadding(0, (int) (2 * d), 0, (int) (8 * d));
        expandedBox.addView(expandedTime);

        LinearLayout actions = new LinearLayout(app);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.addView(islandBtn(app, d, "−15s", 0xFFF6F3EA, 0x24FFFFFF, new View.OnClickListener() {
            @Override public void onClick(View v) { RestNotifier.adjust(app, -RestNotifier.STEP_SEC); }
        }), btnLp(d, 0));
        actions.addView(islandBtn(app, d, "+15s", 0xFFF6F3EA, 0x24FFFFFF, new View.OnClickListener() {
            @Override public void onClick(View v) { RestNotifier.adjust(app, RestNotifier.STEP_SEC); }
        }), btnLp(d, 6));
        actions.addView(islandBtn(app, d, "Stop", 0xFFFF9C94, 0x24FF7B72, new View.OnClickListener() {
            @Override public void onClick(View v) { RestNotifier.stop(app); }
        }), btnLp(d, 6));
        actions.addView(islandBtn(app, d, "Focus", 0xFF14170F, 0xFFD4F05A, new View.OnClickListener() {
            @Override public void onClick(View v) {
                expanded = false;
                hideNow(app);
                try {
                    Intent i = new Intent(app, MainActivity.class)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                            .putExtra(MainActivity.EXTRA_OPEN_FOCUS, true);
                    app.startActivity(i);
                } catch (Exception ignored) {}
            }
        }), btnLp(d, 6));
        expandedBox.addView(actions);
        container.addView(expandedBox);

        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int savedX = p.getInt(KEY_X, 0);
        int savedY = p.getInt(KEY_Y, (int) (6 * d));

        int type = Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        final WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                (int) (176 * d),
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        lp.x = savedX;
        lp.y = savedY;

        // Drag to reposition + 1 tap to expand
        compactBox.setOnTouchListener(new View.OnTouchListener() {
            private float downRawX, downRawY;
            private int startX, startY;
            private boolean dragged;

            @Override public boolean onTouch(View v, MotionEvent ev) {
                if (rootView == null) return false;
                switch (ev.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        downRawX = ev.getRawX();
                        downRawY = ev.getRawY();
                        startX = lp.x;
                        startY = lp.y;
                        dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = ev.getRawX() - downRawX;
                        float dy = ev.getRawY() - downRawY;
                        if (Math.hypot(dx, dy) > 8 * d) dragged = true;
                        if (dragged) {
                            lp.x = Math.round(startX + dx);
                            lp.y = Math.max(0, Math.round(startY + dy));
                            try { wm.updateViewLayout(rootView, lp); } catch (Exception ignored) {}
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (dragged) {
                            app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                                    .putInt(KEY_X, lp.x).putInt(KEY_Y, lp.y).apply();
                        } else {
                            expanded = true;
                            animateResize(app);
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });

        try {
            wm.addView(container, lp);
            rootView = container;
            applyMode();
        } catch (Exception ignored) {
            rootView = null;
        }
    }

    private static void animateResize(Context app) {
        if (!(rootView instanceof LinearLayout)) return;
        try {
            AutoTransition tr = new AutoTransition();
            tr.setDuration(180L);
            TransitionManager.beginDelayedTransition((LinearLayout) rootView, tr);
        } catch (Exception ignored) {}
        applyMode();
        updateWidth(app);
    }

    private static void updateWidth(Context app) {
        WindowManager wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
        if (wm != null && rootView != null && rootView.getLayoutParams() instanceof WindowManager.LayoutParams) {
            WindowManager.LayoutParams lp = (WindowManager.LayoutParams) rootView.getLayoutParams();
            float d = app.getResources().getDisplayMetrics().density;
            lp.width = expanded ? (int) (316 * d) : (int) (176 * d);
            try { wm.updateViewLayout(rootView, lp); } catch (Exception ignored) {}
        }
    }

    private static void applyMode() {
        if (compactBox != null) compactBox.setVisibility(expanded ? View.GONE : View.VISIBLE);
        if (expandedBox != null) expandedBox.setVisibility(expanded ? View.VISIBLE : View.GONE);
    }

    private static void hideNow(Context app) {
        if (tickTask != null) {
            main().removeCallbacks(tickTask);
            tickTask = null;
        }
        expanded = false;
        if (rootView != null) {
            try {
                WindowManager wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
                if (wm != null) wm.removeViewImmediate(rootView);
            } catch (Exception ignored) {}
            rootView = null;
            compactBox = null;
            expandedBox = null;
            compactLabel = null;
            compactTime = null;
            expandedLabel = null;
            expandedTime = null;
            progressFill = null;
        }
    }

    private static TextView islandBtn(Context app, float d, String text, int fg, int bg, View.OnClickListener click) {
        TextView tv = new TextView(app);
        tv.setText(text);
        tv.setTextColor(fg);
        tv.setTextSize(12f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding((int) (8 * d), (int) (8 * d), (int) (8 * d), (int) (8 * d));
        tv.setBackground(pillBg(bg, 0, 12 * d, 0));
        tv.setOnClickListener(click);
        return tv;
    }

    private static LinearLayout.LayoutParams btnLp(float d, int marginStartDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        if (marginStartDp > 0) lp.setMarginStart((int) (marginStartDp * d));
        return lp;
    }

    private static GradientDrawable pillBg(int fill, int stroke, float radius, float strokePx) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.RECTANGLE);
        g.setColor(fill);
        g.setCornerRadius(radius);
        if (stroke != 0 && strokePx > 0) g.setStroke((int) Math.max(1, strokePx), stroke);
        return g;
    }

    private static GradientDrawable circleBg(int fill) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(fill);
        return g;
    }

    static String formatMmSs(int sec) {
        int s = Math.max(0, sec);
        int m = s / 60;
        int r = s % 60;
        return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
    }
}
