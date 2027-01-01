package app.dinkscope.coach;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;
import org.junit.Test;

public class OfflineTest {
    @Test public void localAssetsArePresent() throws Exception {
        Path root = Path.of("src/main/assets/public");
        assertTrue(Files.size(root.resolve("engine/pose.task")) > 5_000_000L);
        try (var prompts = Files.list(root.resolve("coach"))) {
            assertTrue(prompts.anyMatch(p -> p.toString().endsWith(".wav")));
        }
        assertTrue(new String(Files.readAllBytes(root.resolve("index.html")), StandardCharsets.UTF_8).contains("connect-src"));
    }

    @Test public void disallowExternalConnectionsAndBackup() throws Exception {
        String manifest = new String(Files.readAllBytes(Path.of("src/main/AndroidManifest.xml")), StandardCharsets.UTF_8);
        assertFalse(manifest.contains("android.permission.INTERNET"));
        assertTrue(manifest.contains("android:allowBackup=\"false\""));
        assertTrue(manifest.contains("android:usesCleartextTraffic=\"false\""));
    }
}
