package app.palestra.coach;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.concurrent.atomic.AtomicBoolean;

/** Native, explicit download: trusted stable release, sidecar, size, SHA-256 and APK identity. */
final class UpdateInstaller {
    private static final String DIR="updates";
    private static final String PREFIX="palestra-update-";
    private static final AtomicBoolean RUNNING=new AtomicBoolean(false);
    private UpdateInstaller(){}
    static boolean isAllowedUrl(String url){return UpdateCatalog.isAllowedDownload(url);}
    static boolean running(){return RUNNING.get();}

    static void cleanupOld(Context c){
        if(RUNNING.get())return;
        try{
            File dir=new File(c.getCacheDir(),DIR);
            File[] files=dir.listFiles();
            if(files!=null)for(File f:files)if(f.isFile()&&(f.getName().startsWith(PREFIX)
                    ||f.getName().equals("palestra-update.apk")||f.getName().equals("palestra-update.apk.part"))
                    &&System.currentTimeMillis()-f.lastModified()>48L*60L*60L*1000L)f.delete();
        }catch(Exception ignored){}
    }

    /** Called only by the explicit button of the non-exported native update screen. */
    static void start(UpdateActivity activity,UpdateCatalog.Release selected){
        if(selected==null){emit("error",0,"Controlla prima la disponibilità dell'aggiornamento.");return;}
        Context app=activity.getApplicationContext();
        if(!app.getPackageManager().canRequestPackageInstalls()){
            emit("permission",0,"Consenti 'Installa app sconosciute' per Palestra, poi riprova.");
            try{activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+app.getPackageName())));}
            catch(Exception e){emit("error",0,"Impossibile aprire le impostazioni di installazione.");}
            return;
        }
        if(!RUNNING.compareAndSet(false,true))return;
        emit("downloading",0,"Verifica rilascio e checksum…");
        new Thread(()->{
            File part=null,dest=null;
            boolean ready=false;
            try{
                UpdateChecker.State fresh=UpdateChecker.checkAndEmit(app,true);
                if(!fresh.error.isEmpty())throw new IOException(fresh.error);
                if(!selected.sameAs(fresh.available))throw new IOException("Il rilascio è cambiato. Controlla di nuovo prima di aggiornare.");
                UpdateCatalog.Release r=fresh.available;
                ByteArrayOutputStream checksum=new ByteArrayOutputStream((int)r.sidecarBytes);
                download(r.sidecarUrl,r.sidecarBytes,r.sidecarSha256,checksum,null);
                if(!UpdateCatalog.sidecarMatches(new String(checksum.toByteArray(),StandardCharsets.UTF_8),r))
                    throw new IOException("Checksum pubblicato non corrispondente all'APK.");
                File dir=new File(app.getCacheDir(),DIR);
                if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Impossibile preparare la cache.");
                part=File.createTempFile(PREFIX,".part",dir);
                final File staged=part;
                try(FileOutputStream out=new FileOutputStream(staged)){
                    download(r.url,r.bytes,r.sha256,out,pct->emit("downloading",pct,"Download e verifica SHA-256…"));
                }
                emit("downloading",99,"Verifica pacchetto, versione e firma…");
                dest=new File(dir,staged.getName()+".apk");
                if(dest.exists()||!staged.renameTo(dest))throw new IOException("Impossibile preparare il file verificato.");
                // Il nome finale è univoco nella cache privata, non sarà sovrascritto e
                // FileProvider concederà solo lettura. Sigillare e verificare di nuovo il
                // file definitivo su questo thread I/O, subito prima del passaggio a Android.
                if(!dest.setReadOnly())throw new IOException("Impossibile sigillare l'APK.");
                UpdateIntegrity.verifyPrivateFile(dir,dest,r.bytes,r.sha256);
                if(!isExpectedUpdate(app,dest,r))throw new IOException("APK non compatibile: pacchetto, versione o firma non corrispondono.");
                ready=true;
                final VerifiedApk verified=new VerifiedApk(dest,r);
                // Token monouso, valido soltanto per l'handoff immediato in primo piano.
                UpdateActivity.downloadReady(verified);
            }catch(IOException e){emit("error",0,e.getMessage()==null?"Download non riuscito.":e.getMessage());}
            catch(Exception e){emit("error",0,"Download o verifica non riusciti. Riprova.");}
            finally{
                if(part!=null)part.delete();
                if(!ready&&dest!=null)dest.delete();
                RUNNING.set(false);
                UpdateActivity.refreshButtons();
            }
        },"palestra-apk-update").start();
    }
    private static void download(String address,long bytes,String sha,java.io.OutputStream out,java.util.function.IntConsumer progress) throws Exception{
        URL target=new URL(address);
        for(int hop=0;hop<=5;hop++){
            if(!isAllowedUrl(target.toString()))throw new IOException("Reindirizzamento non autorizzato.");
            HttpURLConnection conn=(HttpURLConnection)target.openConnection();
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(15000);conn.setReadTimeout(25000);
            conn.setRequestProperty("User-Agent","PalestraAndroid/"+BuildConfig.VERSION_NAME);
            try{
                int code=conn.getResponseCode();
                if(code==301||code==302||code==303||code==307||code==308){
                    String loc=conn.getHeaderField("Location");
                    if(loc==null)throw new IOException("Reindirizzamento senza destinazione.");
                    target=new URL(target,loc);continue;
                }
                if(code!=200)throw new IOException("Download non riuscito (HTTP "+code+").");
                long length=conn.getContentLengthLong();
                if(length>=0&&length!=bytes)throw new IOException("Dimensione del download non corrispondente.");
                try(InputStream in=conn.getInputStream()){UpdateIntegrity.copyVerified(in,out,bytes,sha,progress);}
                return;
            }finally{conn.disconnect();}
        }
        throw new IOException("Troppi reindirizzamenti.");
    }
    @SuppressWarnings("deprecation")
    private static boolean isExpectedUpdate(Context c,File file,UpdateCatalog.Release selected){
        try {
            PackageManager pm=c.getPackageManager();
            int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
            PackageInfo incoming=pm.getPackageArchiveInfo(file.getAbsolutePath(),flags);
            PackageInfo current=pm.getPackageInfo(c.getPackageName(),flags);
            if(incoming==null)return false;
            long code=Build.VERSION.SDK_INT>=28?incoming.getLongVersionCode():incoming.versionCode;
            long installedCode=Build.VERSION.SDK_INT>=28?current.getLongVersionCode():current.versionCode;
            if(!UpdateIntegrity.expectedIdentity(incoming.packageName,incoming.versionName,code,c.getPackageName(),installedCode,selected.version))return false;
            Signature[] expected=Build.VERSION.SDK_INT>=28?(current.signingInfo==null?null:current.signingInfo.getApkContentsSigners()):current.signatures;
            Signature[] actual=Build.VERSION.SDK_INT>=28?(incoming.signingInfo==null?null:incoming.signingInfo.getApkContentsSigners()):incoming.signatures;
            return expected!=null&&actual!=null&&expected.length>0&&actual.length>0
                    &&new HashSet<>(Arrays.asList(expected)).equals(new HashSet<>(Arrays.asList(actual)));
        }catch(Exception e){return false;}
    }
    /** Privately staged, immutable handoff to Android; no metadata/URL supplied by WebView.
     * Hashing and package signature checks occurred immediately before construction on the I/O
     * thread. No reuse after delay/rotation/backgrounding. Only lightweight path/stat checks
     * remain on the main thread. The OS installer also independently checks the APK signature. */
    static final class VerifiedApk {
        private final File file;
        private final UpdateCatalog.Release release;
        private final long modified,checkedAt;
        private final AtomicBoolean consumed=new AtomicBoolean(false);
        private VerifiedApk(File file,UpdateCatalog.Release release){
            this.file=file;this.release=release;modified=file.lastModified();checkedAt=android.os.SystemClock.elapsedRealtime();
        }
        private File claim(Context c)throws IOException{
            if(!consumed.compareAndSet(false,true))throw new IOException("APK già utilizzato.");
            long age=android.os.SystemClock.elapsedRealtime()-checkedAt;
            if(age<0||age>15000||file.lastModified()!=modified
                    ||!UpdateIntegrity.isPrivateFile(new File(c.getCacheDir(),DIR),file,release.bytes))
                throw new IOException("APK non più valido. Scarica di nuovo.");
            return file;
        }
        void discard(){if(consumed.compareAndSet(false,true))file.delete();}
    }
    static void launchInstaller(UpdateActivity activity,VerifiedApk verified){
        try{
            File file=verified.claim(activity);
            Uri uri=FileProvider.getUriForFile(activity,activity.getPackageName()+".files",file);
            activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            emit("ready",100,"APK verificato. Conferma l'installazione in Android.");
        }catch(Exception e){emit("error",0,"Impossibile aprire l'installer Android. Riprova.");}
    }
    static void emit(String stage,int pct,String message){
        UpdateActivity.receiveProgress(stage,pct,message);
        try{
            JSONObject o=new JSONObject().put("stage",stage).put("pct",pct).put("message",message);
            MainActivity.notifyJs("palestraUpdateProgress",o.toString());
        }catch(Exception ignored){}
    }
}
