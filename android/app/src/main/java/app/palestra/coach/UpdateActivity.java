package app.palestra.coach;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.lang.ref.WeakReference;
import java.text.DateFormat;
import java.util.Date;

/** Shared native entry point from the existing PWA settings card and update notification.
 * Deliberately separate Activity: never reloads WebView or touches workout/session storage. */
public final class UpdateActivity extends Activity {
    static final String FORCE="forceUpdateCheck";
    private static final Handler UI=new Handler(Looper.getMainLooper());
    private static WeakReference<UpdateActivity> live=new WeakReference<>(null);
    private static String progressStage="",progressMessage="";
    private static int progressPercent;
    private static final int REQ_NOTIF=7310;
    private static final int ACCENT=0xffc7ff00;

    private TextView available,last,status;
    private Button check,download,permission;
    private ProgressBar bar;
    private UpdateChecker.State state;
    private boolean checking,resumed,dark;
    private int primary,muted,background;

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);live=new WeakReference<>(this);
        dark=getSharedPreferences("ui",MODE_PRIVATE).getBoolean("dark",true);
        background=dark?0xff0e0f0c:0xfff4f6ed;
        primary=dark?Color.WHITE:0xff172014;muted=dark?0xffbbc1b3:0xff475346;
        getWindow().setStatusBarColor(background);getWindow().setNavigationBarColor(background);
        getWindow().getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(background);
        LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);layout.setPadding(dp(20),dp(14),dp(20),dp(24));
        scroll.addView(layout);setContentView(scroll);
        Button back=button("‹  Torna a Palestra");back.setOnClickListener(v->finish());layout.addView(back);
        TextView title=label("Aggiornamento app",26,primary);title.setTypeface(null,android.graphics.Typeface.BOLD);layout.addView(title);
        layout.addView(label("Versione installata · Android "+BuildConfig.VERSION_NAME,16,primary));
        available=label("",19,primary);layout.addView(available);
        last=label("",13,muted);layout.addView(last);
        status=label("",16,primary);status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);layout.addView(status);
        bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);
        bar.setProgressTintList(ColorStateList.valueOf(dark?ACCENT:0xff557200));layout.addView(bar,new LinearLayout.LayoutParams(-1,dp(8)));
        check=button("Controlla aggiornamenti");check.setOnClickListener(v->manualCheck());layout.addView(check);
        download=button("Aggiorna");download.setBackgroundTintList(ColorStateList.valueOf(dark?ACCENT:0xff557200));
        download.setTextColor(dark?0xff172014:Color.WHITE);download.setOnClickListener(v->{
            if(state!=null&&state.available!=null&&state.error.isEmpty())UpdateInstaller.start(this,state.available);
        });layout.addView(download);
        Switch automatic=new Switch(this);automatic.setText("Controllo automatico e avviso nuove versioni");automatic.setTextColor(primary);
        automatic.setMinHeight(dp(56));automatic.setChecked(UpdateChecker.enabled(this));layout.addView(automatic);
        automatic.setOnCheckedChangeListener((b,on)->{UpdateChecker.setEnabled(this,on);render();});
        permission=button("Consenti notifiche");permission.setOnClickListener(v->requestNotificationPermission());layout.addView(permission);
        layout.addView(label("Ogni 6 ore con rete disponibile. Il sistema può rimandare il controllo in background. Scaricamento e installazione richiedono il tuo consenso: dati e allenamenti restano nell'app. Gli aggiornamenti Web continuano separatamente.",14,muted));
        state=UpdateChecker.cached(this);
        if(getIntent().getBooleanExtra(FORCE,false)){getIntent().removeExtra(FORCE);manualCheck();}
        else {UpdateChecker.checkAsync(this,false);render();}
    }
    @Override protected void onNewIntent(Intent i){
        super.onNewIntent(i);setIntent(i);
        if(i.getBooleanExtra(FORCE,false)){i.removeExtra(FORCE);manualCheck();}
        else{state=UpdateChecker.cached(this);render();}
    }
    @Override protected void onResume(){super.onResume();resumed=true;state=UpdateChecker.cached(this);render();}
    @Override protected void onPause(){resumed=false;super.onPause();}
    @Override protected void onDestroy(){if(live.get()==this)live.clear();super.onDestroy();}
    private int dp(int value){return (int)(getResources().getDisplayMetrics().density*value+0.5f);}
    private TextView label(String text,int sp,int color){
        TextView t=new TextView(this);t.setText(text);t.setTextColor(color);t.setTextSize(sp);t.setPadding(0,dp(8),0,dp(8));return t;
    }
    private Button button(String text){
        Button b=new Button(this);b.setText(text);b.setTextColor(primary);b.setAllCaps(false);b.setMinHeight(dp(48));return b;
    }
    private void manualCheck(){
        if(checking||UpdateInstaller.running())return;
        checking=true;
        progressMessage="";progressStage="";
        render();
        UpdateChecker.checkAsync(this,true,()->{if(!isFinishing()&&!isDestroyed()){checking=false;state=UpdateChecker.cached(this);render();}});
    }
    private void render(){
        if(state==null||status==null)return;
        boolean busy=checking||UpdateInstaller.running();
        available.setText(state.available==null?(!state.error.isEmpty()?"Disponibilità non verificata":state.lastSuccess==0?"Disponibilità da verificare":"Nessun aggiornamento disponibile")
                :(state.error.isEmpty()?"Nuova versione ":"Ultima versione rilevata ")+state.available.version);
        last.setText("Ultimo controllo riuscito: "+(state.lastSuccess>0?DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(new Date(state.lastSuccess)):"mai"));
        String message=checking?"Controllo aggiornamenti…":!progressMessage.isEmpty()?progressMessage:!state.error.isEmpty()?state.error
                :state.lastSuccess==0?"Controlla se è disponibile un aggiornamento.":state.available==null?"Sei già all'ultima versione.":"Pronto per scaricare l'APK verificato.";
        status.setText(message);
        bar.setVisibility("downloading".equals(progressStage)&&UpdateInstaller.running()?View.VISIBLE:View.GONE);bar.setProgress(progressPercent);
        check.setEnabled(!busy);
        download.setVisibility(state.available!=null?View.VISIBLE:View.GONE);
        download.setEnabled(!busy&&state.available!=null&&state.error.isEmpty());
        if(state.available!=null)download.setText("Aggiorna a "+state.available.version);
        android.app.NotificationManager nm=getSystemService(android.app.NotificationManager.class);
        android.app.NotificationChannel channel=nm==null?null:nm.getNotificationChannel(UpdateChecker.CHANNEL);
        boolean channelBlocked=channel!=null&&channel.getImportance()==android.app.NotificationManager.IMPORTANCE_NONE;
        permission.setVisibility(UpdateChecker.enabled(this)&&(!UpdateChecker.notificationsAllowed(this)||channelBlocked)?View.VISIBLE:View.GONE);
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
    static void receiveState(UpdateChecker.State s){UI.post(()->{UpdateActivity a=live.get();if(a!=null){a.state=s;a.render();}});}
    static void receiveProgress(String stage,int percent,String message){
        UI.post(()->{
            progressStage=stage;progressPercent=percent;
            progressMessage=message==null?"":message;
            if("downloading".equals(stage)&&percent>0)progressMessage+=" ("+percent+"%)";
            UpdateActivity a=live.get();if(a!=null)a.render();
        });
    }
    static void refreshButtons(){UI.post(()->{UpdateActivity a=live.get();if(a!=null)a.render();});}
    static void downloadReady(UpdateInstaller.VerifiedApk verified){
        UI.post(()->{
            UpdateActivity a=live.get();
            if(a!=null&&a.resumed&&!a.isFinishing()&&!a.isDestroyed())UpdateInstaller.launchInstaller(a,verified);
            else{verified.discard();UpdateInstaller.emit("idle",0,"Riapri Aggiornamento app e tocca Aggiorna per scaricare e installare.");}
        });
    }
}
