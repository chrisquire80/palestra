package app.palestra.coach;

import org.junit.Test;
import org.json.JSONArray;
import org.json.JSONObject;
import static org.junit.Assert.*;
import java.util.concurrent.TimeUnit;

public class UpdateCatalogTest {
    private static final String HASH = "a".repeat(64);
    private static JSONObject asset(String tag, String name, long size, String digest) throws Exception {
        return new JSONObject().put("name", name).put("browser_download_url", UpdateCatalog.releaseUrl(tag, name))
                .put("size", size).put("digest", digest);
    }
    private static JSONObject release(String version) throws Exception {
        String tag = "android-v" + version, name = "palestra-" + version + ".apk";
        return new JSONObject().put("tag_name", tag).put("prerelease", false).put("draft", false)
                .put("assets",new JSONArray().put(asset(tag,name,500000,"sha256:"+HASH))
                    .put(asset(tag,name+".sha256",100,"sha256:"+HASH)));
    }
    @Test public void stableAndroidOnlyAndNewestIndependentOfApiOrder() throws Exception {
        JSONArray releases = new JSONArray().put(release("1.0.63"))
            .put(release("1.1.0")).put(release("2.0.0").put("prerelease",true))
            .put(release("3.0.0").put("draft",true)).put(release("9.0.0").put("tag_name","web-v9.0.0"))
            .put(release("1.0.62"));
        assertEquals("1.1.0",UpdateCatalog.newest(releases,"1.0.62").version);
        assertNull(UpdateCatalog.newest(releases,"1.1.0"));
    }
    @Test public void malformedOrMissingExactAssetsAreNotAnnounced() throws Exception {
        JSONObject r=release("1.0.63");
        JSONArray assets=r.getJSONArray("assets");
        assets.getJSONObject(0).put("digest","sha256:abc");
        assertThrows(IllegalArgumentException.class,()->UpdateCatalog.newest(new JSONArray().put(r),"1.0.62"));
        JSONObject r2=release("1.0.63");
        r2.getJSONArray("assets").getJSONObject(0).put("name","palestra-1.0.63-unsigned.apk");
        assertThrows(IllegalArgumentException.class,()->UpdateCatalog.newest(new JSONArray().put(r2),"1.0.62"));
        JSONObject r3=release("1.0.63");
        r3.getJSONArray("assets").remove(1);
        assertThrows(IllegalArgumentException.class,()->UpdateCatalog.newest(new JSONArray().put(r3),"1.0.62"));
        JSONObject r4=release("1.0.63");
        r4.getJSONArray("assets").getJSONObject(0).put("browser_download_url","https://github.com/chrisquire80/other/releases/download/android-v1.0.63/palestra-1.0.63.apk");
        assertThrows(IllegalArgumentException.class,()->UpdateCatalog.newest(new JSONArray().put(r4),"1.0.62"));
    }
    @Test public void invalidNewerReleaseDoesNotMisrepresentOlderOneAsLatest() throws Exception {
        JSONObject invalid=release("1.0.64");
        invalid.getJSONArray("assets").getJSONObject(0).put("size",100000001L);
        assertThrows(IllegalArgumentException.class,()->UpdateCatalog.newest(new JSONArray().put(release("1.0.63")).put(invalid),"1.0.62"));
    }
    @Test public void exactChecksumAndFilenameRequired() throws Exception {
        UpdateCatalog.Release r=UpdateCatalog.newest(new JSONArray().put(release("1.0.63")),"1.0.62");
        assertTrue(UpdateCatalog.sidecarMatches(HASH+"  palestra-1.0.63.apk\n",r));
        assertFalse(UpdateCatalog.sidecarMatches(HASH+"  other.apk\n",r));
        assertFalse(UpdateCatalog.sidecarMatches(HASH+"  palestra-1.0.63.apk\nextra",r));
        assertFalse(UpdateCatalog.sidecarMatches("b".repeat(64)+"  palestra-1.0.63.apk",r));
        assertFalse(UpdateCatalog.sidecarMatches(HASH,null));
    }
    @Test public void redirectOnlyAllowedHttpsHosts() {
        assertTrue(UpdateCatalog.isAllowedDownload("https://release-assets.githubusercontent.com/github-production-release-asset/a?x=1"));
        assertTrue(UpdateCatalog.isAllowedDownload("https://github.com/chrisquire80/palestra/releases/download/android-v1.0.63/palestra-1.0.63.apk"));
        for(String bad:new String[]{"http://github.com/chrisquire80/palestra/x","https://release-assets.githubusercontent.com.evil.tld/x","https://github.com:444/chrisquire80/palestra/x","https://github.com@evil.tld/x","https://bad@github.com/chrisquire80/palestra/x","https://github.com/chrisquire80/other/x","https://github.com/chrisquire80/palestra/../other/x"})
            assertFalse(bad,UpdateCatalog.isAllowedDownload(bad));
    }
    @Test public void autoThrottleAndManualBypassOnlyCurrentBuild() {
        long now=TimeUnit.DAYS.toMillis(10);
        assertFalse(UpdateCatalog.shouldCheck(false,false,true,0,0,now));
        assertFalse(UpdateCatalog.shouldCheck(true,false,true,now-1000,0,now));
        assertFalse(UpdateCatalog.shouldCheck(true,false,true,0,now-1000,now));
        assertTrue(UpdateCatalog.shouldCheck(true,false,true,now-TimeUnit.HOURS.toMillis(6),now-TimeUnit.MINUTES.toMillis(15),now));
        assertTrue(UpdateCatalog.shouldCheck(false,true,true,now,now,now));
        assertTrue(UpdateCatalog.shouldCheck(true,false,false,now,now,now));
        assertTrue(UpdateCatalog.shouldCheck(true,false,true,now+1,now+1,now));
    }
    @Test public void notificationOnlyForUnannouncedNewVersion() {
        assertTrue(UpdateCatalog.shouldNotify(true,"1.0.63","1.0.62"));
        assertFalse(UpdateCatalog.shouldNotify(false,"1.0.63","1.0.62"));
        assertFalse(UpdateCatalog.shouldNotify(true,"1.0.63","1.0.63"));
        assertFalse(UpdateCatalog.shouldNotify(true,"1.0.63","1.0.64"));
    }

    @Test public void actualRelease162PublicMetadataAndSidecar() throws Exception {
        String digest="7c9e5cea011214a1657c9f1092830fccafaf3ce7997bc2c70aee07d979202cce";
        String sidecarDigest="1cca2b90d3491a29a684ea0f36a20a2b81a28de0e3a6e5c27abf873cb5f62ebf";
        String tag="android-v1.0.62", name="palestra-1.0.62.apk";
        JSONObject release=new JSONObject().put("tag_name",tag).put("prerelease",false).put("draft",false)
                .put("assets",new JSONArray().put(asset(tag,name,1027127,"sha256:"+digest))
                    .put(asset(tag,name+".sha256",86,"sha256:"+sidecarDigest)));
        UpdateCatalog.Release candidate=UpdateCatalog.newest(new JSONArray().put(release),"1.0.61");
        String sidecar=digest+"  "+name+"\n";
        assertEquals(86,sidecar.getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
        assertTrue(UpdateCatalog.sidecarMatches(sidecar,candidate));
        UpdateIntegrity.copyVerified(new java.io.ByteArrayInputStream(sidecar.getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                new java.io.ByteArrayOutputStream(),candidate.sidecarBytes,candidate.sidecarSha256,null);
        assertNull(UpdateCatalog.newest(new JSONArray().put(release),"1.0.62"));
    }
}
