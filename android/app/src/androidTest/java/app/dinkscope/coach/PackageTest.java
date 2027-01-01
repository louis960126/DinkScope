package app.dinkscope.coach;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.pm.PackageManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class PackageTest {
    @Test public void offlineInstall() throws Exception {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("app.dinkscope.coach", app.getPackageName());
        assertEquals(PackageManager.PERMISSION_DENIED, app.checkSelfPermission("android.permission.INTERNET"));
        try (java.io.InputStream model = app.getAssets().open("public/engine/pose.task")) {
            assertTrue(model.read() >= 0);
        }
        try (java.io.InputStream model = app.getAssets().open("public/engine/person.task")) {
            assertTrue(model.read() >= 0);
        }
        int voices = 0;
        for (String name : app.getAssets().list("public/coach")) {
            if (!name.endsWith(".wav")) continue;
            try (java.io.InputStream audio = app.getAssets().open("public/coach/" + name)) {
                assertTrue(audio.read() >= 0);
                voices++;
            }
        }
        assertTrue(voices > 0);
    }
}
