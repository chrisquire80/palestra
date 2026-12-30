package app.palestra.coach;

import org.junit.Test;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.Assert.*;

public class UpdateDialogTest {
    private static final long NOW = TimeUnit.DAYS.toMillis(40);
    private static final long DAY = TimeUnit.DAYS.toMillis(1);
    private static final String V = "1.0.65";
    private static final String HASH = "a".repeat(64);

    private static UpdateCatalog.Release release(String version, String hash) {
        return new UpdateCatalog.Release(version, hash, 300, HASH, 100);
    }

    @Test public void skippedVersionDoesNotSuppressHigherVersionOrManualCheck(){
        assertFalse(UpdatePromptPolicy.offer(true,false,V,V,"",0,NOW,NOW,true,false));
        assertTrue(UpdatePromptPolicy.offer(true,false,"1.0.66",V,"",0,NOW,NOW,true,false));
        assertTrue(UpdatePromptPolicy.offer(false,true,V,V,"",0,NOW,NOW,true,false));
    }
    @Test public void laterSnoozesExactlyOneVersionFor24Hours(){
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"",V,NOW,NOW,NOW+1,true,false));
        assertTrue(UpdatePromptPolicy.offer(true,false,V,"",V,NOW,NOW+DAY,NOW+DAY,true,false));
        assertTrue(UpdatePromptPolicy.offer(true,false,"1.0.66","",V,NOW,NOW,NOW,true,false));
        assertTrue(UpdatePromptPolicy.offer(false,true,V,"",V,NOW,NOW,NOW,true,false));
        assertTrue(UpdatePromptPolicy.offer(true,false,V,"",V,NOW+1,NOW,NOW,true,false));
    }
    @Test public void automaticPromptRequiresFreshSuccessSafeForegroundAndNoDuplicate(){
        assertFalse(UpdatePromptPolicy.offer(false,false,V,"","",0,NOW,NOW,true,false));
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"","",0,0,NOW,true,false));
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"","",0,NOW+1,NOW,true,false));
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"","",0,NOW-TimeUnit.HOURS.toMillis(6),NOW,true,false));
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"","",0,NOW,NOW,false,false));
        assertFalse(UpdatePromptPolicy.offer(true,false,V,"","",0,NOW,NOW,true,true));
        assertTrue(UpdatePromptPolicy.offer(true,false,V,"","",0,NOW,NOW,true,false));
    }
    @Test public void automaticStartupNeverInterruptsRestWorkoutOrRestoredState(){
        assertTrue(UpdatePromptPolicy.safeStartup(true,false,true,false,false));
        assertFalse(UpdatePromptPolicy.safeStartup(true,false,false,false,false));
        assertFalse(UpdatePromptPolicy.safeStartup(true,false,true,true,false));
        assertFalse(UpdatePromptPolicy.safeStartup(true,false,true,false,true));
        assertFalse(UpdatePromptPolicy.safeStartup(false,false,true,false,false));
        assertFalse(UpdatePromptPolicy.safeStartup(true,true,true,false,false));
    }
    @Test public void onlyExplicitForegroundInstallAfterVerifiedDownload(){
        UpdateFlow f=new UpdateFlow();
        UpdateCatalog.Release r=release(V,HASH);
        assertEquals(0,f.beginInstall(r,true));
        long id=f.beginDownload(r);
        assertTrue(id>0);
        assertEquals(0,f.beginDownload(r));
        assertTrue(f.progress(id,38,"Download"));
        assertEquals(38,f.snapshot().percent);
        assertEquals(0,f.beginInstall(r,true));
        assertTrue(f.verified(id));
        assertEquals(UpdateFlow.Stage.READY,f.snapshot().stage);
        assertFalse(f.snapshot().busy());
        assertEquals(0,f.beginInstall(r,false));
        assertEquals(0,f.beginInstall(release(V,"b".repeat(64)),true));
        long install=f.beginInstall(r,true);
        assertTrue(install>id);
        assertTrue(f.snapshot().busy());
        assertEquals(0,f.beginInstall(r,true));
        assertFalse(f.handoff(install,false));
        assertTrue(f.handoff(install,true));
        assertFalse(f.handoff(install,true));
    }
    @Test public void userCannotInstallFromAStaleDownloadButtonOrSwapSelectedRelease(){
        UpdateFlow f=new UpdateFlow();
        UpdateCatalog.Release r=release(V,HASH), replacement=release("1.0.66",HASH);
        assertEquals(UpdateFlow.Click.DOWNLOAD,f.click(r,false,r));
        assertEquals(UpdateFlow.Click.NONE,f.click(r,false,replacement));
        long id=f.beginDownload(r);
        assertEquals(UpdateFlow.Click.NONE,f.click(r,false,r));
        assertTrue(f.verified(id));
        // The user still sees the Download button; a delayed second tap must NOT install.
        assertEquals(UpdateFlow.Click.NONE,f.click(r,false,r));
        assertEquals(UpdateFlow.Click.INSTALL,f.click(r,true,r));
        assertEquals(UpdateFlow.Click.NONE,f.click(r,true,replacement));
        long install=f.beginInstall(r,true);
        assertTrue(f.returnToReady(install,"Reopen"));
        assertEquals(UpdateFlow.Click.INSTALL,f.click(r,true,r));
        long next=f.beginInstall(r,true);
        assertTrue(next>install);
        assertFalse(f.handoff(install,true));
    }
    @Test public void canceledOrOldCallbacksCannotBecomeReadyOrOverwriteNewerOperation(){
        UpdateFlow f=new UpdateFlow();
        UpdateCatalog.Release a=release(V,HASH), b=release("1.0.66",HASH);
        long old=f.beginDownload(a);
        assertTrue(f.cancel());
        assertTrue(f.cancelled(old));
        assertFalse(f.verified(old));
        assertEquals(0,f.beginDownload(b));
        assertTrue(f.finishCancellation(old));
        long next=f.beginDownload(b);
        assertTrue(next>old);
        assertFalse(f.progress(old,99,"old"));
        assertFalse(f.error(old,"old"));
        assertFalse(f.verified(old));
        assertEquals(b,f.snapshot().release);
        assertTrue(f.error(next,"rete"));
        assertEquals(UpdateFlow.Stage.ERROR,f.snapshot().stage);
        assertEquals(0,f.beginInstall(b,true));
        assertTrue(f.beginDownload(b)>next);
    }
    @Test public void releaseNotesAreBoundedPlainMetadataAndNotAnIdentityClaim() throws Exception {
        String tag="android-v"+V,name="palestra-"+V+".apk";
        JSONArray assets=new JSONArray()
                .put(new JSONObject().put("name",name).put("browser_download_url",UpdateCatalog.releaseUrl(tag,name)).put("size",300).put("digest","sha256:"+HASH))
                .put(new JSONObject().put("name",name+".sha256").put("browser_download_url",UpdateCatalog.releaseUrl(tag,name+".sha256")).put("size",100).put("digest","sha256:"+HASH));
        JSONObject row=new JSONObject().put("tag_name",tag).put("assets",assets).put("body","Novità\r\n• Barra 38%\u202e\u0001<script>\n"+"x".repeat(10000));
        UpdateCatalog.Release parsed=UpdateCatalog.newest(new JSONArray().put(row),"1.0.64");
        assertTrue(parsed.notes.startsWith("Novità\n• Barra 38%<script>\n"));
        assertTrue(parsed.notes.length()<=4000);
        assertEquals(parsed.notes,UpdateCatalog.Release.read(parsed.json()).notes);
        assertTrue(parsed.sameAs(release(V,HASH)));
        assertEquals("",UpdateCatalog.newest(new JSONArray().put(row.put("body",new JSONObject())),"1.0.64").notes);
        assertEquals("",UpdateCatalog.Release.read(release(V,HASH).json().put("notes",JSONObject.NULL)).notes);
    }
    @Test public void cancelledTransferCannotCompleteSuccessfully() throws Exception {
        String digest="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        AtomicBoolean stop=new AtomicBoolean();
        ByteArrayOutputStream output=new ByteArrayOutputStream();
        assertThrows(IOException.class,()->UpdateIntegrity.copyVerified(
                new ByteArrayInputStream("abc".getBytes(java.nio.charset.StandardCharsets.UTF_8)),output,3,digest,
                pct->stop.set(true),stop::get));
        assertTrue(stop.get());
    }
}
