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

/** Download to a unique private staging file; installation is a separate explicit action. */
final class UpdateInstaller {
    private static final String DIR="updates";
    private static final String PREFIX="palestra-update-";
    private static final Object LOCK=new Object();
    private static final UpdateFlow FLOW=new UpdateFlow();
    private static PreparedApk prepared;
    private static java.lang.ref.WeakReference<UpdateActivity> handoffOwner=new java.lang.ref.WeakReference<>(null);
    private static final class PreparedApk {
        final File file;
        final UpdateCatalog.Release release;
        PreparedApk(File file,UpdateCatalog.Release release){this.file=file;this.release=release;}
    }
    private UpdateInstaller(){}
    static boolean isAllowedUrl(String url){return UpdateCatalog.isAllowedDownload(url);}
    static boolean running(){return FLOW.snapshot().busy();}
    static UpdateFlow.Snapshot snapshot(){return FLOW.snapshot();}
    static UpdateFlow.Click click(UpdateCatalog.Release shown,boolean installShown,UpdateCatalog.Release fresh){return FLOW.click(shown,installShown,fresh);}

    static void cleanupOld(Context c){
        synchronized(LOCK){
            if(running())return;
            try{
                File dir=new File(c.getCacheDir(),DIR);
                File[] files=dir.listFiles();
                if(files!=null)for(File f:files)if(f.isFile()&&f.getName().matches("palestra-update-[0-9]+\\.part(?:\\.apk)?")
                        &&(prepared==null||!prepared.file.equals(f))
                        &&System.currentTimeMillis()-f.lastModified()>48L*60L*60L*1000L)f.delete();
            }catch(Exception ignored){}
        }
    }
    private static void discardPreparedLocked(){
        if(prepared!=null){prepared.file.delete();prepared=null;}
    }
    static void skip(UpdateCatalog.Release r){
        synchronized(LOCK){
            if(running())return;
            if(prepared!=null&&prepared.release.sameAs(r))discardPreparedLocked();
            if(FLOW.snapshot().release!=null&&FLOW.snapshot().release.sameAs(r))FLOW.clearIfIdle();
        }
        publish();
    }
    static void onUiPause(UpdateActivity activity){
        synchronized(LOCK){if(handoffOwner.get()==activity)FLOW.pauseHandoff();}
    }
    static void onUiResume(){
        synchronized(LOCK){
            if(FLOW.finishHandoff()){handoffOwner.clear();publish();}
        }
    }
    static void cancel(){
        synchronized(LOCK){if(!FLOW.cancel())return;}
        publish(); // The worker alone removes its own partial file before acknowledging cancellation.
    }
    private static void checkCancellation(long id)throws IOException{
        if(FLOW.cancelled(id))throw new IOException("Download annullato.");
    }
    private static void update(long id,int pct,String message){
        if(FLOW.progress(id,pct,message))publish();
    }
    /** An explicit Download click. No installer or permission Activity is launched here. */
    static void start(UpdateActivity activity,UpdateCatalog.Release selected){
        if(selected==null||!activity.foregroundForInstall())return;
        Context app=activity.getApplicationContext();
        final long id;
        synchronized(LOCK){
            if(FLOW.click(selected,false,selected)!=UpdateFlow.Click.DOWNLOAD)return;
            id=FLOW.beginDownload(selected);
            if(id==0)return;
            discardPreparedLocked();
        }
        publish();
        new Thread(()->{
            File part=null,dest=null;
            boolean ownsDest=false,ready=false;
            String failure=null;
            try{
                checkCancellation(id);
                UpdateChecker.State fresh=UpdateChecker.checkAndEmit(app,true);
                checkCancellation(id);
                if(!fresh.error.isEmpty())throw new IOException(fresh.error);
                if(!selected.sameAs(fresh.available))throw new IOException("Il rilascio è cambiato. Controlla di nuovo prima di aggiornare.");
                UpdateCatalog.Release r=fresh.available;
                ByteArrayOutputStream checksum=new ByteArrayOutputStream((int)r.sidecarBytes);
                download(r.sidecarUrl,r.sidecarBytes,r.sidecarSha256,checksum,null,()->FLOW.cancelled(id));
                if(!UpdateCatalog.sidecarMatches(new String(checksum.toByteArray(),StandardCharsets.UTF_8),r))
                    throw new IOException("Checksum pubblicato non corrispondente all'APK.");
                File dir=new File(app.getCacheDir(),DIR);
                if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Impossibile preparare la cache.");
                checkCancellation(id);
                part=File.createTempFile(PREFIX,".part",dir);
                try(FileOutputStream out=new FileOutputStream(part)){
                    download(r.url,r.bytes,r.sha256,out,pct->update(id,pct,"Download e verifica SHA-256…"),()->FLOW.cancelled(id));
                }
                checkCancellation(id);
                update(id,99,"Verifica pacchetto, versione e firma…");
                dest=new File(dir,part.getName()+".apk");
                // No replacement: even a collision in the private directory is an error.
                java.nio.file.Files.move(part.toPath(),dest.toPath());
                ownsDest=true;
                checkCancellation(id);
                if(!dest.setReadOnly())throw new IOException("Impossibile sigillare l'APK.");
                UpdateIntegrity.verifyPrivateFile(dir,dest,r.bytes,r.sha256);
                if(!isExpectedUpdate(app,dest,r))throw new IOException("APK non compatibile: pacchetto, versione o firma non corrispondono.");
                synchronized(LOCK){
                    if(FLOW.verified(id)){
                        prepared=new PreparedApk(dest,r);
                        ready=true;
                    }
                }
            }catch(IOException e){failure=e.getMessage()==null?"Download non riuscito.":e.getMessage();}
            catch(Exception e){failure="Download o verifica non riusciti. Riprova.";}
            finally{
                if(part!=null)part.delete();
                if(!ready&&ownsDest)dest.delete();
                synchronized(LOCK){
                    if(!ready&&!FLOW.finishCancellation(id))
                        FLOW.error(id,failure==null?"Download non riuscito.":failure);
                }
                publish();
            }
        },"palestra-apk-update").start();
    }
    /** Explicit Install click: re-fetch the exact release and perform all checks again off the UI thread. */
    static void install(UpdateActivity activity,UpdateCatalog.Release selected){
        if(selected==null||!activity.foregroundForInstall())return;
        Context app=activity.getApplicationContext();
        final PreparedApk staged;
        final long id;
        final long epoch=activity.foregroundEpoch();
        synchronized(LOCK){
            if(prepared==null||!prepared.release.sameAs(selected)||!FLOW.snapshot().readyFor(selected))return;
            if(!app.getPackageManager().canRequestPackageInstalls()){
                activity.showInstallPermission();
                return;
            }
            id=FLOW.beginInstall(selected,true);
            if(id==0)return;
            staged=prepared;
        }
        publish();
        new Thread(()->{
            try{
                UpdateChecker.State fresh=UpdateChecker.checkAndEmit(app,true);
                if(!fresh.error.isEmpty())throw new IOException(fresh.error);
                if(!staged.release.sameAs(fresh.available))throw new IOException("Il rilascio è cambiato. Controlla di nuovo prima di aggiornare.");
                UpdateCatalog.Release current=fresh.available;
                ByteArrayOutputStream liveChecksum=new ByteArrayOutputStream((int)current.sidecarBytes);
                download(current.sidecarUrl,current.sidecarBytes,current.sidecarSha256,liveChecksum,null,()->false);
                if(!UpdateCatalog.installCandidateMatches(staged.release,current,new String(liveChecksum.toByteArray(),StandardCharsets.UTF_8)))
                    throw new IOException("Checksum pubblicato non più valido. Controlla gli aggiornamenti.");
                File directory=new File(app.getCacheDir(),DIR);
                // Only metadata of our private, sealed APK changes before the final hash.
                UpdateIntegrity.refreshPrivateRetention(directory,staged.file,staged.release.bytes,System.currentTimeMillis());
                UpdateIntegrity.verifyPrivateFile(directory,staged.file,staged.release.bytes,staged.release.sha256);
                if(!isExpectedUpdate(app,staged.file,staged.release))throw new IOException("APK non compatibile: pacchetto, versione o firma non corrispondono.");
                final VerifiedApk verified=new VerifiedApk(staged.file,staged.release);
                // Only the Activity that accepted the click may hand off the short-lived token.
                // Do not open the system installer from a resumed replacement Activity.
                java.lang.ref.WeakReference<UpdateActivity> owner=new java.lang.ref.WeakReference<>(activity);
                post(()->completeHandoff(id,owner.get(),epoch,staged,verified));
            }catch(Exception e){
                synchronized(LOCK){
                    if(prepared==staged)discardPreparedLocked();
                    FLOW.error(id,e instanceof IOException&&e.getMessage()!=null?e.getMessage():"Nuova verifica non riuscita. Riprova.");
                }
                publish();
            }
        },"palestra-apk-install-check").start();
    }
    private static void completeHandoff(long id,UpdateActivity activity,long epoch,PreparedApk staged,VerifiedApk verified){
        synchronized(LOCK){
            if(prepared!=staged)return;
            if(activity==null||!UpdateFlow.sameForeground(activity.foregroundForInstall(),epoch,activity.foregroundEpoch())){
                FLOW.returnToReady(id,"APK pronto. Riapri e tocca Installa per confermare.");
            }else if(!activity.getPackageManager().canRequestPackageInstalls()){
                FLOW.returnToReady(id,"Autorizza l'installazione in Android e tocca Installa di nuovo.");
            }else if(FLOW.handoff(id,activity.foregroundForInstall(),epoch,activity.foregroundEpoch())){
                try{
                    File file=verified.claim(activity);
                    Uri uri=FileProvider.getUriForFile(activity,activity.getPackageName()+".files",file);
                    handoffOwner=new java.lang.ref.WeakReference<>(activity);
                    activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                    // Android may still need the granted file. Never delete it after starting the installer.
                    prepared=null;
                }catch(Exception e){
                    handoffOwner.clear();
                    discardPreparedLocked();
                    FLOW.error(id,"Impossibile aprire l'installer Android. Scarica di nuovo.");
                }
            }
        }
        publish();
    }
    private static void download(String address,long bytes,String sha,java.io.OutputStream out,
                                 java.util.function.IntConsumer progress,java.util.function.BooleanSupplier cancelled) throws Exception{
        URL target=new URL(address);
        for(int hop=0;hop<=5;hop++){
            if(cancelled.getAsBoolean())throw new IOException("Download annullato.");
            if(!isAllowedUrl(target.toString()))throw new IOException("Reindirizzamento non autorizzato.");
            HttpURLConnection conn=(HttpURLConnection)target.openConnection();
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(15000);conn.setReadTimeout(25000);
            conn.setRequestProperty("User-Agent","PalestraAndroid/"+BuildConfig.VERSION_NAME);
            try{
                int code=conn.getResponseCode();
                if(cancelled.getAsBoolean())throw new IOException("Download annullato.");
                if(code==301||code==302||code==303||code==307||code==308){
                    String loc=conn.getHeaderField("Location");
                    if(loc==null)throw new IOException("Reindirizzamento senza destinazione.");
                    target=new URL(target,loc);continue;
                }
                if(code!=200)throw new IOException("Download non riuscito (HTTP "+code+").");
                long length=conn.getContentLengthLong();
                if(length>=0&&length!=bytes)throw new IOException("Dimensione del download non corrispondente.");
                try(InputStream in=conn.getInputStream()){UpdateIntegrity.copyVerified(in,out,bytes,sha,progress,cancelled);}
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
        // The short-lived token is never retained or reused after a failed handoff.
    }
    // Existing bridge contract: only emit the latest stage, never a delayed stale callback.
    private static void post(Runnable action){new android.os.Handler(android.os.Looper.getMainLooper()).post(action);}
    private static void publish(){
        post(()->{
            UpdateFlow.Snapshot s=FLOW.snapshot();
            UpdateActivity.refreshButtons();
            // The updater screen owns the progress while visible. After Later/close, do not
            // keep refreshing a workout editor in the WebView from queued native progress.
            if(!UpdateActivity.isResumed())return;
            String stage;
            switch(s.stage){
                case DOWNLOADING: case CANCELLING:stage="downloading";break;
                case INSTALLING:case HANDED_OFF:stage="installing";break;
                case ERROR:stage="error";break;
                case READY:stage="ready";break;
                default:stage="idle";
            }
            try{
                JSONObject o=new JSONObject().put("stage",stage).put("pct",s.percent).put("message",s.message);
                MainActivity.notifyJs("palestraUpdateProgress",o.toString());
            }catch(Exception ignored){}
        });
    }
}
