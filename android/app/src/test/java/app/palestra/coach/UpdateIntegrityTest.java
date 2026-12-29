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
}
