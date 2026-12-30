package app.palestra.coach;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.function.IntConsumer;
import java.util.function.BooleanSupplier;

/** Validates exact length and SHA-256 while streaming into a private staging file. */
final class UpdateIntegrity {
    private UpdateIntegrity(){}
    static void copyVerified(InputStream in,OutputStream out,long bytes,String expectedSha,IntConsumer progress) throws IOException{
        copyVerified(in,out,bytes,expectedSha,progress,()->false);
    }
    static void copyVerified(InputStream in,OutputStream out,long bytes,String expectedSha,IntConsumer progress,BooleanSupplier cancelled) throws IOException{
        if(bytes<=0||expectedSha==null||!expectedSha.matches("[a-f0-9]{64}"))throw new IOException("Metadati non validi.");
        try{
            MessageDigest digest=MessageDigest.getInstance("SHA-256");
            byte[] buf=new byte[32768];long count=0;int last=-5,n;
            while(true){
                if(cancelled.getAsBoolean())throw new IOException("Download annullato.");
                n=in.read(buf);
                if(cancelled.getAsBoolean())throw new IOException("Download annullato.");
                if(n==-1)break;
                count+=n;if(count>bytes)throw new IOException("Dimensione file non valida.");
                digest.update(buf,0,n);out.write(buf,0,n);
                if(progress!=null){int pct=(int)Math.min(99,count*100L/bytes);if(pct>=last+5){progress.accept(pct);last=pct;}}
            }
            StringBuilder hash=new StringBuilder(64);
            for(byte b:digest.digest())hash.append(String.format(Locale.ROOT,"%02x",b&255));
            if(count!=bytes||!expectedSha.equals(hash.toString()))throw new IOException("Verifica integrità SHA-256 non riuscita.");
            if(cancelled.getAsBoolean())throw new IOException("Download annullato.");
            out.flush();
        }catch(IOException e){throw e;}catch(Exception e){throw new IOException("Verifica integrità non riuscita.",e);}
    }
    static void verifyPrivateFile(java.io.File directory,java.io.File apk,long bytes,String sha) throws IOException {
        if(!isPrivateFile(directory,apk,bytes))throw new IOException("Percorso o dimensione APK non validi.");
        try(InputStream in=new java.io.FileInputStream(apk)){
            copyVerified(in,new OutputStream(){
                @Override public void write(int ignored){}
                @Override public void write(byte[] buffer,int offset,int length){}
            },bytes,sha,null);
        }
    }
    /** Retention restarts at explicit handoff verification, not the earlier download:
     * cleanup on the next launch must not remove an old staged APK Android just opened. */
    static void refreshPrivateRetention(java.io.File directory,java.io.File apk,long bytes,long now) throws IOException{
        if(now<=0||!isPrivateFile(directory,apk,bytes)||!apk.setLastModified(now))
            throw new IOException("Impossibile rinnovare il file privato. Scarica di nuovo.");
    }
    static boolean isPrivateFile(java.io.File directory,java.io.File apk,long bytes){
        try {
            java.io.File canonical=apk.getCanonicalFile();
            return canonical.equals(new java.io.File(directory.getCanonicalFile(),apk.getName()))
                    &&apk.getName().startsWith("palestra-update-")&&apk.getName().endsWith(".apk")
                    &&apk.isFile()&&apk.length()==bytes;
        }catch(Exception e){return false;}
    }
    static boolean expectedIdentity(String pkg,String version,long code,String currentPkg,long currentCode,String expectedVersion){
        return currentPkg!=null&&currentPkg.equals(pkg)&&expectedVersion!=null&&expectedVersion.equals(version)&&code>currentCode;
    }
}
