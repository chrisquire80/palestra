package app.palestra.coach;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.lang.ref.WeakReference;
import java.text.DateFormat;
import java.util.Date;

/** Native rounded update modal shared by startup, notification and Altro/manual routes.
 * The WebView beneath is never reloaded or rebuilt by this Activity. */
public final class UpdateActivity extends Activity {
    static final String FORCE="forceUpdateCheck";
    static final String NOTIFICATION_TAP="updateNotificationTap";
    private static final Handler UI=new Handler(Looper.getMainLooper());
    private static WeakReference<UpdateActivity> live=new WeakReference<>(null);
    private static boolean checking;
    private static final int REQ_NOTIF=7310;
    private int primary,muted,background,panel,versionPanel,outline,accent,onAccent;
    private TextView title,installed,newVersion,notesTitle,notes,last,status;
    private Button check,action,cancel,skip,later,permission,expand;
    private ProgressBar bar;
    private View versions;
    private UpdateChecker.State state;
    private boolean resumed,notesExpanded,renderedInstall,acceptedEntry;
    private UpdateCatalog.Release renderedRelease;
    private long foregroundEpoch;

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        // Old/unproven intents and automatic discovery cannot display this modal.
        // Session/SetLog/WebView state is intentionally not interpreted as consent.
        acceptedEntry=entryAllowed(getIntent(),saved!=null&&saved.getBoolean("acceptedEntry",false));
        if(!acceptedEntry){finish();return;}
        live=new WeakReference<>(this);
        state=UpdateChecker.cached(this);
        notesExpanded=saved!=null&&saved.getBoolean("notesExpanded");
        boolean dark=getSharedPreferences("ui",MODE_PRIVATE).getBoolean("dark",true);
        background=dark?0xff0e0f0c:0xfff4f6ed;
        panel=dark?0xff222820:0xfffcfdf8;versionPanel=dark?0xff141b11:0xffe7eddf;
        outline=dark?0xff424d3e:0xffb3bcaa;
        primary=dark?0xfff4f6ed:0xff172014;muted=dark?0xffbec7b9:0xff475346;
        accent=dark?0xffc7ff00:0xff4b6700;onAccent=dark?0xff172014:Color.WHITE;
        getWindow().setStatusBarColor(background);getWindow().setNavigationBarColor(background);
        getWindow().getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setClipToPadding(false);
        scroll.setPadding(dp(18),dp(12),dp(18),dp(12));
        LinearLayout viewport=column();viewport.setGravity(Gravity.CENTER);
        scroll.addView(viewport,new ScrollView.LayoutParams(-1,-2));
        LinearLayout card=column();card.setPadding(dp(20),dp(20),dp(20),dp(14));
        card.setBackground(rounded(panel,28,outline));
        int max=Math.max(1,Math.min(getResources().getDisplayMetrics().widthPixels-dp(36),dp(440)));
        viewport.addView(card,new LinearLayout.LayoutParams(max,-2));setContentView(scroll);

        LinearLayout brand=new LinearLayout(this);brand.setOrientation(LinearLayout.HORIZONTAL);brand.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo=new ImageView(this);logo.setImageResource(R.mipmap.ic_launcher);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        brand.addView(logo,new LinearLayout.LayoutParams(dp(44),dp(44)));
        LinearLayout labels=column();LinearLayout.LayoutParams labelParams=new LinearLayout.LayoutParams(0,-2,1);
        labelParams.leftMargin=dp(12);
        labels.addView(label("AGGIORNAMENTO APP",11,accent,true));
        labels.addView(label("Palestra",18,primary,true));
        brand.addView(labels,labelParams);card.addView(brand);

        title=heading("",27);add(card,title,16);
        LinearLayout pair=new LinearLayout(this);pair.setOrientation(LinearLayout.HORIZONTAL);pair.setGravity(Gravity.CENTER_VERTICAL);
        pair.setBackground(rounded(versionPanel,16,outline));pair.setPadding(dp(12),dp(10),dp(12),dp(10));
        LinearLayout left=column(),right=column();
        left.addView(label("INSTALLATA",11,muted,true));installed=label(BuildConfig.VERSION_NAME,20,primary,true);left.addView(installed);
        right.addView(label("NUOVA VERSIONE",11,accent,true));newVersion=label("",20,accent,true);right.addView(newVersion);
        pair.addView(left,new LinearLayout.LayoutParams(0,-2,1));
        TextView arrow=label("  →  ",18,muted,true);arrow.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        pair.addView(arrow);pair.addView(right,new LinearLayout.LayoutParams(0,-2,1));versions=pair;add(card,pair,12);

        notesTitle=heading("Cosa c’è di nuovo",20);add(card,notesTitle,18);
        notes=label("",15,muted,false);add(card,notes,4);
        expand=button("Mostra tutte le novità",false);add(card,expand,4);
        expand.setOnClickListener(v->{notesExpanded=!notesExpanded;render();});

        View separator=new View(this);separator.setBackgroundColor(outline);
        LinearLayout.LayoutParams rule=new LinearLayout.LayoutParams(-1,dp(1));rule.topMargin=dp(12);card.addView(separator,rule);
        status=label("",16,primary,true);status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(card,status,10);
        bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);
        bar.setProgressTintList(ColorStateList.valueOf(accent));bar.setProgressBackgroundTintList(ColorStateList.valueOf(outline));
        bar.setContentDescription("Avanzamento del download");
        LinearLayout.LayoutParams pBar=new LinearLayout.LayoutParams(-1,dp(8));pBar.topMargin=dp(6);pBar.bottomMargin=dp(6);card.addView(bar,pBar);

        action=button("Scarica aggiornamento",true);add(card,action,10);
        action.setOnClickListener(v->{
            UpdateChecker.State fresh=UpdateChecker.cached(this);
            if(!UpdateChecker.canOffer(this,fresh,true,true,false)){manualCheck();return;}
            UpdateFlow.Click choice=UpdateInstaller.click(renderedRelease,renderedInstall,fresh.available);
            if(choice==UpdateFlow.Click.INSTALL)UpdateInstaller.install(this,renderedRelease);
            else if(choice==UpdateFlow.Click.DOWNLOAD)UpdateInstaller.start(this,renderedRelease);
            else render(); // A newer state/metadata needs a new, visibly explicit click.
        });
        cancel=button("Annulla download",false);add(card,cancel,4);cancel.setOnClickListener(v->UpdateInstaller.cancel());
        add(card,label("Firma e SHA-256 verificati prima di installare. I tuoi allenamenti e dati restano nell’app.",12,muted,false),6);
        skip=button("Salta questa versione",false);add(card,skip,8);skip.setOnClickListener(v->dismissVersion(true));
        later=button("Più tardi",false);add(card,later,2);later.setOnClickListener(v->dismissVersion(false));

        check=button("Controlla aggiornamenti",false);add(card,check,12);check.setOnClickListener(v->manualCheck());
        last=label("",12,muted,false);add(card,last,3);
        Switch automatic=new Switch(this);automatic.setText("Controllo automatico e avviso nuove versioni");automatic.setTextColor(primary);
        automatic.setSwitchMinWidth(dp(44));automatic.setMinHeight(dp(56));automatic.setPadding(0,dp(8),0,dp(8));
        automatic.setChecked(UpdateChecker.enabled(this));add(card,automatic,10);
        automatic.setOnCheckedChangeListener((b,on)->{UpdateChecker.setEnabled(this,on);render();});
        permission=button("Consenti notifiche",false);add(card,permission,2);
        permission.setOnClickListener(v->requestNotificationPermission());
        add(card,label("Ogni 6 ore con rete disponibile. Il sistema può rimandare il controllo in background. Gli aggiornamenti Web continuano separatamente.",12,muted,false),6);

        if(getIntent().getBooleanExtra(FORCE,false)){getIntent().removeExtra(FORCE);manualCheck();}
        else {UpdateChecker.checkAsync(this,false);render();}
    }
    private boolean entryAllowed(Intent i,boolean restoredExplicit){
        return i!=null&&UpdatePromptPolicy.explicitEntry(i.getBooleanExtra(FORCE,false),
                i.getBooleanExtra(NOTIFICATION_TAP,false),restoredExplicit);
    }
    @Override protected void onSaveInstanceState(Bundle out){
        super.onSaveInstanceState(out);out.putBoolean("notesExpanded",notesExpanded);
        out.putBoolean("acceptedEntry",acceptedEntry);
    }
    @Override protected void onNewIntent(Intent i){
        super.onNewIntent(i);if(!entryAllowed(i,false))return;setIntent(i);
        if(i.getBooleanExtra(FORCE,false)){i.removeExtra(FORCE);manualCheck();}
        else render();
    }
    @Override protected void onResume(){
        super.onResume();if(!acceptedEntry||isFinishing())return;
        live=new WeakReference<>(this);resumed=true;foregroundEpoch++;
        UpdateInstaller.onUiResume();render();
    }
    @Override protected void onPause(){
        resumed=false;foregroundEpoch++;
        if(acceptedEntry)UpdateInstaller.onUiPause(this);
        MainActivity.notifyJs("palestraUpdateProgress","{\"stage\":\"idle\"}");
        super.onPause();
    }
    @Override protected void onDestroy(){if(live.get()==this)live.clear();super.onDestroy();}
    @Override public void onBackPressed(){dismissVersion(false);}
    boolean foregroundForInstall(){return resumed&&hasWindowFocus()&&!isFinishing()&&!isDestroyed()&&live.get()==this;}
    long foregroundEpoch(){return foregroundEpoch;}

    private void dismissVersion(boolean shouldSkip){
        UpdateFlow.Snapshot flow=UpdateInstaller.snapshot();
        if(flow.stage==UpdateFlow.Stage.HANDED_OFF||shouldSkip&&flow.busy())return;
        UpdateCatalog.Release shown=renderedRelease;
        if(shown!=null){
            if(!UpdateChecker.dismiss(this,shown,shouldSkip)){
                Toast.makeText(this,"Impossibile salvare la scelta. Riprova.",Toast.LENGTH_LONG).show();return;
            }
            if(shouldSkip)UpdateInstaller.skip(shown);
            else if(flow.stage==UpdateFlow.Stage.DOWNLOADING)UpdateInstaller.cancel();
        }
        finish();
    }
    private int dp(int value){return (int)(getResources().getDisplayMetrics().density*value+0.5f);}
    private LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    private GradientDrawable rounded(int fill,int radius,int border){
        GradientDrawable g=new GradientDrawable();g.setColor(fill);g.setCornerRadius(dp(radius));if(border!=0)g.setStroke(dp(1),border);return g;
    }
    private void add(LinearLayout parent,View view,int top){
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT);
        params.topMargin=dp(top);parent.addView(view,params);
    }
    private TextView label(String text,int sp,int color,boolean bold){
        TextView t=new TextView(this);t.setText(text);t.setTextColor(color);t.setTextSize(sp);
        t.setGravity(Gravity.START);t.setLineSpacing(dp(2),1f);if(bold)t.setTypeface(null,Typeface.BOLD);
        // Release notes are literal strings: disable automatic links and rich-text interpretation.
        t.setAutoLinkMask(0);t.setLinksClickable(false);return t;
    }
    private TextView heading(String text,int sp){
        TextView t=label(text,sp,primary,true);
        if(Build.VERSION.SDK_INT>=28)t.setAccessibilityHeading(true);
        return t;
    }
    private Button button(String text,boolean prominent){
        Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setTextSize(15);
        b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));b.setPadding(dp(12),dp(10),dp(12),dp(10));
        b.setTypeface(null,Typeface.BOLD);
        b.setTextColor(new ColorStateList(new int[][]{new int[]{-android.R.attr.state_enabled},new int[]{}},
                new int[]{muted,prominent?onAccent:accent}));
        int fill=prominent?accent:Color.TRANSPARENT;
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x331d1d1d),
                rounded(fill,14,prominent?0:outline),rounded(Color.WHITE,14,0)));
        return b;
    }
    private void manualCheck(){
        if(checking||UpdateInstaller.running())return;
        checking=true;render();
        UpdateChecker.checkAsync(this,true,()->{checking=false;UpdateActivity a=live.get();if(a!=null)a.render();});
    }
    private static UpdateCatalog.Release displayRelease(UpdateChecker.State s,UpdateFlow.Snapshot flow){
        if(flow.busy()&&flow.release!=null)return flow.release;
        return s==null?null:s.available;
    }
    private void render(){
        if(status==null||isFinishing()||isDestroyed())return;
        state=UpdateChecker.cached(this);
        UpdateFlow.Snapshot flow=UpdateInstaller.snapshot();
        boolean busy=checking||flow.busy();
        UpdateCatalog.Release shown=displayRelease(state,flow);
        boolean fresh=UpdateChecker.canOffer(this,state,true,true,false);
        boolean same=shown!=null&&flow.release!=null&&flow.release.sameAs(shown);
        boolean ready=fresh&&flow.readyFor(shown);
        renderedRelease=shown;renderedInstall=ready;
        boolean transferring=flow.stage==UpdateFlow.Stage.DOWNLOADING||flow.stage==UpdateFlow.Stage.CANCELLING;
        title.setText(shown==null?"Aggiornamento app":ready?"Pronto all’installazione":!fresh&&!flow.busy()?"Versione da verificare":"Una nuova versione è disponibile.");
        versions.setVisibility(shown==null?View.GONE:View.VISIBLE);
        installed.setText(BuildConfig.VERSION_NAME);newVersion.setText(shown==null?"":shown.version);
        notesTitle.setVisibility(shown==null?View.GONE:View.VISIBLE);
        notes.setVisibility(shown==null?View.GONE:View.VISIBLE);
        String releaseNotes=shown==null?"":shown.notes;
        notes.setText(releaseNotes.isEmpty()?"Note di rilascio non disponibili.":releaseNotes);
        notes.setMaxLines(notesExpanded?Integer.MAX_VALUE:9);
        notes.setEllipsize(notesExpanded?null:TextUtils.TruncateAt.END);
        expand.setVisibility(shown!=null&&!releaseNotes.isEmpty()?View.VISIBLE:View.GONE);
        expand.setText(notesExpanded?"Mostra meno":"Mostra tutte le novità");
        last.setText("Ultimo controllo riuscito: "+(state.lastSuccess>0?DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(new Date(state.lastSuccess)):"mai"));
        String message;
        if(checking)message="Controllo aggiornamenti…";
        else if(flow.busy())message=flow.message+(transferring?"  "+flow.percent+"%":"");
        else if(!state.error.isEmpty())message=state.error;
        else if(!UpdatePromptPolicy.fresh(state.lastSuccess,System.currentTimeMillis()))message="Disponibilità da verificare. Controlla gli aggiornamenti.";
        else if(same&&!flow.message.isEmpty())message=flow.message;
        else if(state.available==null)message="Sei già all’ultima versione.";
        else message="Pronto per il download. L’installazione richiede la tua conferma.";
        status.setText(message);
        bar.setVisibility(transferring?View.VISIBLE:View.GONE);bar.setProgress(flow.percent);
        bar.setContentDescription("Avanzamento del download "+flow.percent+"%");
        check.setEnabled(!busy);
        action.setVisibility(shown!=null?View.VISIBLE:View.GONE);
        action.setEnabled(!busy&&fresh);
        action.setText(ready||transferring||flow.stage==UpdateFlow.Stage.INSTALLING||flow.stage==UpdateFlow.Stage.HANDED_OFF?"Installa aggiornamento":
                same&&flow.stage==UpdateFlow.Stage.ERROR?"Riprova il download":"Scarica aggiornamento");
        // Disabled install during transfer is visually neutral, not a clickable bright action.
        action.setBackground(new RippleDrawable(ColorStateList.valueOf(0x331d1d1d),
                rounded(action.isEnabled()?accent:versionPanel,14,action.isEnabled()?0:outline),rounded(Color.WHITE,14,0)));
        cancel.setVisibility(transferring?View.VISIBLE:View.GONE);
        cancel.setEnabled(flow.stage==UpdateFlow.Stage.DOWNLOADING);
        skip.setVisibility(shown==null?View.GONE:View.VISIBLE);skip.setEnabled(!busy);
        later.setText(shown==null?"Chiudi":"Più tardi");later.setEnabled(flow.stage!=UpdateFlow.Stage.HANDED_OFF);
        android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);
        android.app.NotificationChannel channel=nm==null?null:nm.getNotificationChannel(UpdateChecker.CHANNEL);
        boolean channelBlocked=channel!=null&&channel.getImportance()==android.app.NotificationManager.IMPORTANCE_NONE;
        permission.setVisibility(UpdateChecker.enabled(this)&&(!UpdateChecker.notificationsAllowed(this)||channelBlocked)?View.VISIBLE:View.GONE);
    }
    void showInstallPermission(){
        if(!foregroundForInstall())return;
        Toast.makeText(this,"Consenti 'Installa app sconosciute' per Palestra, poi tocca Installa di nuovo.",Toast.LENGTH_LONG).show();
        try{startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));}
        catch(Exception e){Toast.makeText(this,"Impossibile aprire le impostazioni di installazione.",Toast.LENGTH_LONG).show();}
    }
    private void requestNotificationPermission(){
        android.content.SharedPreferences p=getSharedPreferences("palestra_native_update_v2",MODE_PRIVATE);
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
                &&(!p.getBoolean("asked_from_update",false)||shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))){
            p.edit().putBoolean("asked_from_update",true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIF);
        }else{
            android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);
            Intent i=nm!=null&&nm.getNotificationChannel(UpdateChecker.CHANNEL)!=null
                    ?new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID,UpdateChecker.CHANNEL)
                    :new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            try{startActivity(i.putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));}
            catch(Exception e){Toast.makeText(this,"Apri le impostazioni notifiche di Android.",Toast.LENGTH_LONG).show();}
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] perms,int[] grants){
        super.onRequestPermissionsResult(code,perms,grants);
        if(code==REQ_NOTIF){render();if(UpdateChecker.notificationsAllowed(this))UpdateChecker.checkAsync(this,false);}
    }
    static boolean isResumed(){UpdateActivity a=live.get();return a!=null&&a.resumed&&!a.isFinishing()&&!a.isDestroyed();}
    static void receiveState(UpdateChecker.State ignored){refreshButtons();}
    static void refreshButtons(){UI.post(()->{UpdateActivity a=live.get();if(a!=null)a.render();});}
}
