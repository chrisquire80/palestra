package app.palestra.coach;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URI;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** Only immutable Android release metadata from Palestra's own stable channel. */
final class UpdateCatalog {
    private static final String REPO = "https://github.com/chrisquire80/palestra/releases/download/";
    private static final String VERSION = "(?:0|[1-9][0-9]{0,8})\\.(?:0|[1-9][0-9]{0,8})\\.(?:0|[1-9][0-9]{0,8})";
    private static final Pattern SEMVER = Pattern.compile(VERSION);
    private static final Pattern SHA = Pattern.compile("[a-f0-9]{64}");
    private static final long APK_LIMIT = 100_000_000L;
    static final long SIDECAR_LIMIT = 4096L;
    private static final int NOTES_LIMIT=4000;

    private UpdateCatalog() {}

    static String releaseUrl(String tag, String filename) { return REPO + tag + "/" + filename; }

    static final class Release {
        final String version, url, sha256, sidecarUrl, sidecarSha256, notes;
        final long bytes, sidecarBytes;
        Release(String version, String sha256, long bytes, String sidecarSha256, long sidecarBytes) {
            this(version,sha256,bytes,sidecarSha256,sidecarBytes,"");
        }
        Release(String version,String sha256,long bytes,String sidecarSha256,long sidecarBytes,String notes) {
            if (!validVersion(version) || !SHA.matcher(sha256).matches() || !SHA.matcher(sidecarSha256).matches()
                    || bytes <= 0 || bytes > APK_LIMIT || sidecarBytes <= 0 || sidecarBytes > SIDECAR_LIMIT)
                throw new IllegalArgumentException("Metadati aggiornamento non validi");
            this.version=version;
            this.url=releaseUrl("android-v"+version,filename());
            this.sha256=sha256;
            this.bytes=bytes;
            this.sidecarUrl=url+".sha256";
            this.sidecarSha256=sidecarSha256;
            this.sidecarBytes=sidecarBytes;
            this.notes=plainNotes(notes);
        }
        String filename() { return "palestra-"+version+".apk"; }
        JSONObject json() throws Exception {
            return new JSONObject().put("version",version).put("sha256",sha256).put("bytes",bytes)
                    .put("sidecarSha256",sidecarSha256).put("sidecarBytes",sidecarBytes).put("notes",notes);
        }
        static Release read(JSONObject json) throws Exception {
            return new Release(json.getString("version"),json.getString("sha256"),json.getLong("bytes"),
                    json.getString("sidecarSha256"),json.getLong("sidecarBytes"),plainNotes(json.opt("notes")));
        }
        boolean sameAs(Release other) {
            return other!=null && version.equals(other.version) && sha256.equals(other.sha256)
                    && bytes==other.bytes && sidecarSha256.equals(other.sidecarSha256) && sidecarBytes==other.sidecarBytes;
        }
    }

    /** Highest non-draft, non-prerelease Android tag; never silently skip an invalid highest candidate. */
    static Release newest(JSONArray releases, String currentVersion) {
        JSONObject highest=null; String version=currentVersion;
        if(!validVersion(currentVersion)) throw new IllegalArgumentException("Versione installata non valida");
        for(int i=0;i<releases.length();i++){
            JSONObject row=releases.optJSONObject(i);
            if(row==null||row.optBoolean("draft")||row.optBoolean("prerelease")) continue;
            String tag=row.optString("tag_name");
            if(!tag.startsWith("android-v")) continue;
            String next=tag.substring(9);
            if(!validVersion(next)||compare(next,version)<=0) continue;
            highest=row; version=next;
        }
        if(highest==null) return null;
        String tag="android-v"+version,name="palestra-"+version+".apk";
        JSONObject apk=exactAsset(highest,tag,name), sidecar=exactAsset(highest,tag,name+".sha256");
        return new Release(version,digest(apk),apk.optLong("size"),digest(sidecar),sidecar.optLong("size"),plainNotes(highest.opt("body")));
    }
    /** Display as literal text only; no links, HTML or script interpretation. */
    static String plainNotes(Object raw){
        if(!(raw instanceof String))return "";
        String text=(String)raw;
        StringBuilder clean=new StringBuilder(Math.min(text.length(),NOTES_LIMIT));
        for(int i=0;i<text.length()&&clean.length()<NOTES_LIMIT;){
            int cp=text.codePointAt(i);i+=Character.charCount(cp);
            if(cp=='\r'){
                if(i<text.length()&&text.charAt(i)=='\n')i++;
                cp='\n';
            }
            if(cp=='\t')cp=' ';
            if(cp!='\n'&&(Character.isISOControl(cp)||Character.getType(cp)==Character.FORMAT
                    ||Character.getType(cp)==Character.SURROGATE))continue;
            if(clean.length()+Character.charCount(cp)>NOTES_LIMIT)break;
            clean.appendCodePoint(cp);
        }
        return clean.toString().trim();
    }
    private static JSONObject exactAsset(JSONObject row,String tag,String name) {
        JSONObject found=null;
        JSONArray assets=row.optJSONArray("assets");
        if(assets!=null)for(int i=0;i<assets.length();i++){
            JSONObject a=assets.optJSONObject(i);
            if(a!=null&&name.equals(a.optString("name"))){
                if(found!=null||!releaseUrl(tag,name).equals(a.optString("browser_download_url")))
                    throw new IllegalArgumentException("Asset rilascio non valido");
                found=a;
            }
        }
        if(found==null)throw new IllegalArgumentException("APK o checksum mancante");
        return found;
    }
    private static String digest(JSONObject asset) {
        String digest=asset.optString("digest");
        if(!digest.startsWith("sha256:"))throw new IllegalArgumentException("Digest SHA-256 mancante");
        return digest.substring(7).toLowerCase(Locale.ROOT);
    }
    static boolean validVersion(String s) { return s!=null&&SEMVER.matcher(s).matches(); }
    static int compare(String a,String b){
        if(!validVersion(a)||!validVersion(b))throw new IllegalArgumentException("Versione non valida");
        String[] x=a.split("\\."),y=b.split("\\.");
        for(int i=0;i<3;i++){int c=Integer.compare(Integer.parseInt(x[i]),Integer.parseInt(y[i]));if(c!=0)return c;}
        return 0;
    }
    static boolean sidecarMatches(String raw,Release r){
        return r!=null&&raw!=null&&raw.length()<=SIDECAR_LIMIT&&raw.matches(
                "(?i:"+r.sha256+")"+"[ \\t]+\\*?"+Pattern.quote(r.filename())+"(?:\\r?\\n)?");
    }
    /** A local verification is not authorization if the official release/sidecar was replaced or withdrawn. */
    static boolean installCandidateMatches(Release staged,Release fresh,String liveSidecar){
        return staged!=null&&staged.sameAs(fresh)&&sidecarMatches(liveSidecar,fresh);
    }
    static boolean isAllowedDownload(String text){
        try {
            URI u=URI.create(text);
            if(!"https".equals(u.getScheme())||u.getUserInfo()!=null||u.getFragment()!=null
                    ||(u.getPort()!=-1&&u.getPort()!=443)||u.getHost()==null)return false;
            String host=u.getHost();
            if("github.com".equals(host))return text.startsWith(REPO)&&u.getRawPath().equals(u.normalize().getRawPath())
                    && !u.getRawPath().contains("%");
            return host.equals("objects.githubusercontent.com")||host.equals("release-assets.githubusercontent.com")
                    ||host.equals("github-releases.githubusercontent.com");
        }catch(Exception e){return false;}
    }
    static boolean shouldCheck(boolean enabled,boolean force,boolean sameBuild,long success,long attempt,long now){
        if(force)return true;
        if(!enabled)return false;
        if(!sameBuild)return true;
        return !recent(now,success,TimeUnit.HOURS.toMillis(6))&&!recent(now,attempt,TimeUnit.MINUTES.toMillis(15));
    }
    private static boolean recent(long now,long at,long interval){return at>0&&now>=at&&now-at<interval;}
    static boolean shouldNotify(boolean enabled,String available,String notified){
        return enabled&&validVersion(available)&&(!validVersion(notified)||compare(available,notified)>0);
    }
}
