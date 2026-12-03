package app.palestra.coach;

import android.app.Activity;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Spiegazione che Health Connect mostra prima dei permessi. Testo scuro su fondo chiaro non si usa: schermata scura, lime solo qui. */
public class HealthRationaleActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Typeface outfit = null;
        try { outfit = getResources().getFont(R.font.outfit); } catch (Exception ignored) {}

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(24);
        root.setPadding(pad, pad, pad, pad);
        root.setBackgroundColor(0xFF0E0F0C);
        root.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        TextView title = text("Perché Palestra chiede Health Connect", 22, 0xFFD4F05A, outfit);
        title.setTypeface(outfit, Typeface.BOLD);
        TextView body = text("Palestra legge i passi, l’ultimo peso, la frequenza cardiaca, il sonno, la frequenza a riposo, la variabilità cardiaca e gli allenamenti che altre app hanno già scritto in Health Connect — per esempio Zepp, l’app dell’Amazfit — e scrive la sessione che salvi come allenamento di forza. Non si collega all’orologio. Se Zepp non ha scritto il sonno, Palestra non lo inventa. I dati restano sul telefono. Se non concedi i permessi, l’app continua a funzionare senza.", 16, 0xFFF6F3EA, outfit);
        body.setLineSpacing(dp(4), 1f);

        root.addView(title);
        root.addView(body);
        setContentView(root);
    }

    private TextView text(String value, int sp, int color, Typeface face) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextColor(color);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setGravity(Gravity.START);
        if (face != null) t.setTypeface(face);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        t.setLayoutParams(lp);
        return t;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
