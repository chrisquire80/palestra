package app.palestra.coach;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.function.IntConsumer;

/** Validates exact length and SHA-256 while streaming into a private staging file. */
final class UpdateIntegrity {
    private UpdateIntegrity(){}
    static void copyVerified(InputStream in,OutputStream out,long bytes,String expectedSha,IntConsumer progress) throws IOException{
        if(bytes<=0||expectedSha==null||!expectedSha.matches("[a-f0-9]{64}"))throw new IOException("Metadati non validi.");
        try{
            MessageDigest digest=MessageDigest.getInstance("SHA-256");
            byte[] buf=new byte[32768];long count=0;int last=-5,n;
            while((n=in.read(buf))!=-1){
                count+=n;if(count>bytes)throw new IOException("Dimensione file non valida.");
                digest.update(buf,0,n);out.write(buf,0,n);
                if(progress!=null){int pct=(int)Math.min(99,count*100L/bytes);if(pct>=last+5){progress.accept(pct);last=pct;}}
            }
            StringBuilder hash=new StringBuilder(64);
            for(byte b:digest.digest())hash.append(String.format(Locale.ROOT,"%02x",b&255));
            if(count!=bytes||!expectedSha.equals(hash.toString()))throw new IOException("Verifica integrità SHA-256 non riuscita.");
            out.flush();
        }catch(IOException e){throw e;}catch(Exception e){throw new IOException("Verifica integrità non riuscita.",e);}
    }
    static boolean expectedIdentity(String pkg,String version,long code,String currentPkg,long currentCode,String expectedVersion){
        return currentPkg!=null&&currentPkg.equals(pkg)&&expectedVersion!=null&&expectedVersion.equals(version)&&code>currentCode;
    }
}
