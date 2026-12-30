package app.palestra.coach;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import androidx.core.content.ContextCompat;

/** Native APK catalogue; WebView/service worker state is independent of these preferences. */
final class UpdateChecker {
    private static final String API = "https://api.github.com/repos/chrisquire80/palestra/releases?per_page=50";
    private static final String PREFS = "palestra_native_update_v2";
    static final String CHANNEL = "app_updates";
    private static final int NOTIFICATION = 7309;
    private static final Object CHECK = new Object();
    private static final Object NOTIFY = new Object();
    private static final java.util.concurrent.ExecutorService EXEC = java.util.concurrent.Executors.newSingleThreadExecutor();

    private UpdateChecker() {}

    static final class State {
        final UpdateCatalog.Release available;
        final long lastSuccess;
        final String error;
        State(UpdateCatalog.Release available,long lastSuccess,String error){
            this.available=available;this.lastSuccess=lastSuccess;this.error=error;
        }
        String bridgeJson(boolean offer){
            try {
                JSONObject o=new JSONObject().put("current",BuildConfig.VERSION_NAME)
                        .put("latest",available==null?BuildConfig.VERSION_NAME:available.version)
                        .put("update",available!=null&&error.isEmpty()&&offer).put("url",available==null||!error.isEmpty()||!offer?"":available.url)
                        .put("lastCheck",lastSuccess);
                if(!error.isEmpty())o.put("error",error);
                return o.toString();
            }catch(Exception e){return "{\"error\":\"network\"}";}
        }
    }

    private static SharedPreferences prefs(Context c){ return c.getApplicationContext().getSharedPreferences(PREFS,Context.MODE_PRIVATE); }
    static boolean enabled(Context c){return prefs(c).getBoolean("automatic",true);}
    static void setEnabled(Context c,boolean value){
        synchronized(NOTIFY){
            prefs(c).edit().putBoolean("automatic",value).apply();
            if(!value)cancelNotification(c);
        }
        if(value){UpdateWorker.schedule(c);checkAsync(c,false);}
        else UpdateWorker.cancel(c);
    }
    static State cached(Context c){
        SharedPreferences p=prefs(c);
        if(p.getInt("build",0)!=BuildConfig.VERSION_CODE)return new State(null,0,"");
        UpdateCatalog.Release release=null;
        String error=p.getString("error","");
        try{
            String raw=p.getString("available","");
            if(!raw.isEmpty()){
                UpdateCatalog.Release candidate=UpdateCatalog.Release.read(new JSONObject(raw));
                if(UpdateCatalog.compare(candidate.version,BuildConfig.VERSION_NAME)>0)release=candidate;
            }
        }catch(Exception ignored){error="Dati aggiornamento non validi. Controlla di nuovo.";}
        return new State(release,p.getLong("success",0),error);
    }
    /** Cached/automatic results never open a modal asynchronously. Suppressed releases
     * remain discoverable by the manual native settings route; hide the PWA auto-banner URL. */
    static boolean canOffer(Context c,State state,boolean manual,boolean safe,boolean alreadyShown){
        if(state==null||state.available==null||!state.error.isEmpty())return false;
        SharedPreferences p=prefs(c);
        return UpdatePromptPolicy.offer(enabled(c),manual,state.available.version,p.getString("skipped",""),
                p.getString("snoozed",""),p.getLong("snoozedAt",0),state.lastSuccess,
                System.currentTimeMillis(),safe,alreadyShown);
    }
    static void emitResult(Context c){
        Context app=c.getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).post(()->{
            State latest=cached(app);
            MainActivity.notifyJs("palestraUpdateResult",latest.bridgeJson(canOffer(app,latest,false,true,false)));
        });
    }
    static boolean dismiss(Context c,UpdateCatalog.Release version,boolean skip){
        if(version==null)return true;
        synchronized(NOTIFY){
            SharedPreferences.Editor e=prefs(c).edit();
            if(skip)e.putString("skipped",version.version);
            else e.putString("snoozed",version.version).putLong("snoozedAt",System.currentTimeMillis());
            if(!e.commit())return false;
            if(version.version.equals(prefs(c).getString("notified","")))cancelNotification(c);
        }
        emitResult(c);
        return true;
    }
    static void checkAsync(Context c,boolean force){
        Context app=c.getApplicationContext();
        checkAsync(app,force,null);
    }
    static void checkAsync(Context c,boolean force,Runnable completed){
        Context app=c.getApplicationContext();
        EXEC.execute(()->{
            try{checkAndEmit(app,force);}
            finally{if(completed!=null)new android.os.Handler(android.os.Looper.getMainLooper()).post(completed);}
        });
    }
    static State checkAndEmit(Context c,boolean force){
        State state=check(c,force);
        emitResult(c);
        UpdateActivity.receiveState(state);
        return state;
    }
    static State check(Context c,boolean force){
        Context app=c.getApplicationContext();
        synchronized(CHECK){
            SharedPreferences p=prefs(app);long now=System.currentTimeMillis();
            boolean same=p.getInt("build",0)==BuildConfig.VERSION_CODE;
            if(!UpdateCatalog.shouldCheck(enabled(app),force,same,p.getLong("success",0),p.getLong("attempt",0),now)){
                State state=cached(app);
                if(state.error.isEmpty()&&state.available!=null&&!force)notifyNew(app,state.available);
                return state;
            }
            SharedPreferences.Editor start=p.edit().putInt("build",BuildConfig.VERSION_CODE).putLong("attempt",now);
            if(!same)start.remove("success").remove("available").remove("error");
            start.apply();
            UpdateCatalog.Release found;
            try {
                found=fetch();
                SharedPreferences.Editor e=p.edit().putLong("success",System.currentTimeMillis()).remove("error");
                if(found==null)e.remove("available");else e.putString("available",found.json().toString());
                e.apply();
            } catch(IllegalArgumentException e){
                p.edit().putString("error","Release o checksum non validi.").apply();
                cancelNotification(app);
                return cached(app);
            } catch(Exception e){
                p.edit().putString("error","Controllo non riuscito. Verifica la connessione e riprova.").apply();
                cancelNotification(app);
                return cached(app);
            }
            if(found==null)cancelNotification(app);
            else if(!force)notifyNew(app,found);
            return cached(app);
        }
    }

    private static UpdateCatalog.Release fetch() throws Exception{
        HttpURLConnection conn=(HttpURLConnection)new URL(API).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(10000);conn.setReadTimeout(16000);
        conn.setRequestProperty("Accept","application/vnd.github+json");
        conn.setRequestProperty("User-Agent","PalestraAndroid/"+BuildConfig.VERSION_NAME);
        try{
            if(conn.getResponseCode()!=200)throw new java.io.IOException("GitHub non disponibile");
            try(InputStream in=conn.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];int count;
                while((count=in.read(buffer))!=-1){
                    if(out.size()+count>2_000_000)throw new java.io.IOException("Catalogo troppo grande");
                    out.write(buffer,0,count);
                }
                return UpdateCatalog.newest(new JSONArray(new String(out.toByteArray(),StandardCharsets.UTF_8)),BuildConfig.VERSION_NAME);
            }
        }finally{conn.disconnect();}
    }
    static boolean notificationsAllowed(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        return manager!=null&&manager.areNotificationsEnabled()
                &&(Build.VERSION.SDK_INT<33||ContextCompat.checkSelfPermission(c,Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED);
    }
    private static void cancelNotification(Context c){
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        if(manager!=null)manager.cancel(NOTIFICATION);
    }
    private static void notifyNew(Context c,UpdateCatalog.Release release){
        synchronized(NOTIFY){
            SharedPreferences p=prefs(c);
            State latest=cached(c);
            if(!release.sameAs(latest.available)||!canOffer(c,latest,false,true,false)
                    ||!UpdateCatalog.shouldNotify(enabled(c),release.version,p.getString("notified",""))||!notificationsAllowed(c))return;
            NotificationManager manager=c.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Aggiornamenti app",NotificationManager.IMPORTANCE_DEFAULT));
            NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
            if(channel!=null&&channel.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
            PendingIntent pending=PendingIntent.getActivity(c,7309,new Intent(c,UpdateActivity.class).putExtra(UpdateActivity.NOTIFICATION_TAP,true)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            try{
                manager.notify(NOTIFICATION,new Notification.Builder(c,CHANNEL)
                        .setSmallIcon(R.drawable.ic_stat_update).setColor(0xffc7ff00)
                        .setContentTitle("Palestra · Nuova versione "+release.version+" disponibile")
                        .setContentText("Apri per verificare e installare l'aggiornamento.")
                        .setContentIntent(pending).setAutoCancel(true).build());
                p.edit().putString("notified",release.version).apply();
            }catch(SecurityException ignored){}
        }
    }
    static String normalizeVersion(String v){
        if(v==null)return "";
        String s=v.trim().replaceFirst("^(android-v|[vV])","");
        return UpdateCatalog.validVersion(s)?s:"";
    }
    static boolean isNewer(String remote,String current){
        String r=normalizeVersion(remote),c=normalizeVersion(current);
        return !r.isEmpty()&&!c.isEmpty()&&UpdateCatalog.compare(r,c)>0;
    }
}
