package app.palestra.coach;

import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

public class UpdateIntegrityTest {
    private static final byte[] DATA="abc".getBytes(StandardCharsets.UTF_8);
    private static final String HASH="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    @Test public void actualStreamMustMatchExpectedBytesAndDigest() throws Exception {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        UpdateIntegrity.copyVerified(new ByteArrayInputStream(DATA),out,3,HASH,null);
        assertArrayEquals(DATA,out.toByteArray());
        assertThrows(IOException.class,()->UpdateIntegrity.copyVerified(new ByteArrayInputStream(DATA),new ByteArrayOutputStream(),2,HASH,null));
        assertThrows(IOException.class,()->UpdateIntegrity.copyVerified(new ByteArrayInputStream(DATA),new ByteArrayOutputStream(),4,HASH,null));
        assertThrows(IOException.class,()->UpdateIntegrity.copyVerified(new ByteArrayInputStream("xyz".getBytes(StandardCharsets.UTF_8)),new ByteArrayOutputStream(),3,HASH,null));
    }
    @Test public void apkMustMatchPackageExactVersionAndIncreaseVersionCode(){
        assertTrue(UpdateIntegrity.expectedIdentity("app.palestra.coach","1.0.63",64,"app.palestra.coach",63,"1.0.63"));
        assertFalse(UpdateIntegrity.expectedIdentity("app.other","1.0.63",64,"app.palestra.coach",63,"1.0.63"));
        assertFalse(UpdateIntegrity.expectedIdentity("app.palestra.coach","1.0.64",65,"app.palestra.coach",63,"1.0.63"));
        assertFalse(UpdateIntegrity.expectedIdentity("app.palestra.coach","1.0.63",63,"app.palestra.coach",63,"1.0.63"));
        assertFalse(UpdateIntegrity.expectedIdentity("app.palestra.coach","1.0.63",62,"app.palestra.coach",63,"1.0.63"));
    }

    @Test public void finalFileMustBePrivateCanonicalAndHashMatched() throws Exception {
        java.nio.file.Path base=java.nio.file.Files.createTempDirectory("palestra-final-test");
        java.nio.file.Path cache=java.nio.file.Files.createDirectory(base.resolve("updates"));
        java.io.File good=cache.resolve("palestra-update-42.apk").toFile();
        java.nio.file.Files.write(good.toPath(),DATA);
        UpdateIntegrity.verifyPrivateFile(cache.toFile(),good,3,HASH);
        java.nio.file.Path outside=base.resolve("palestra-update-outside.apk");
        java.nio.file.Files.write(outside,DATA);
        assertThrows(IOException.class,()->UpdateIntegrity.verifyPrivateFile(cache.toFile(),outside.toFile(),3,HASH));
        java.nio.file.Path link=cache.resolve("palestra-update-link.apk");
        java.nio.file.Files.createSymbolicLink(link,outside);
        assertThrows(IOException.class,()->UpdateIntegrity.verifyPrivateFile(cache.toFile(),link.toFile(),3,HASH));
        java.nio.file.Files.write(good.toPath(),"xyz".getBytes(StandardCharsets.UTF_8));
        assertThrows(IOException.class,()->UpdateIntegrity.verifyPrivateFile(cache.toFile(),good,3,HASH));
        java.nio.file.Files.delete(link);java.nio.file.Files.delete(good.toPath());java.nio.file.Files.delete(outside);java.nio.file.Files.delete(cache);java.nio.file.Files.delete(base);
    }
}
