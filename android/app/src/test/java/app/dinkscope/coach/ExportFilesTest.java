package app.dinkscope.coach;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.Random;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ExportFilesTest {
    @Rule public final TemporaryFolder temp = new TemporaryFolder();

    @Test public void allowsOnlyNamedReportsAndReels() {
        assertEquals("application/json", ExportFiles.mimeType("DinkScope-1797722142091.json"));
        assertEquals("text/plain", ExportFiles.mimeType("DinkScope-1797722142091.txt"));
        assertEquals("video/mp4", ExportFiles.mimeType("DinkScope-reel-b953eeec-b0de-4289-8536-fa5af4e99922.mp4"));
        assertEquals("video/webm", ExportFiles.mimeType("DinkScope-reel-b953eeecb0de42898536fa5af4e99922.webm"));
        for (String invalid : new String[] {null, "", "../DinkScope-1.json", "cache/DinkScope-2.txt",
                "cache\\DinkScope-2.txt", "file:///tmp/DinkScope-2.txt", "/DinkScope-2.txt",
                "DinkScope-1.txt\n", "DinkScope-.txt", "DinkScope-1.txt.gz", "DinkScope-1.mp4",
                "DinkScope-reel-00000000-0000--000-0000-000000000000.mp4",
                "DinkScope-preview-b953eeecb0de42898536fa5af4e99922.mp4", "DinkScope-reel-1.webm"}) {
            assertNull(invalid, ExportFiles.mimeType(invalid));
        }
    }

    @Test public void requiresAnExistingFileDirectlyInCache() throws Exception {
        File cache = temp.newFolder("cache");
        temp.newFile("DinkScope-1.json");
        File report = temp.newFile("cache/DinkScope-2.json");
        temp.newFolder("cache", "DinkScope-3.txt");
        assertEquals(report.getCanonicalFile(), ExportFiles.source(cache, report.getName()));
        for (String name : new String[] {"../DinkScope-1.json", "DinkScope-1.json", "DinkScope-3.txt"}) {
            assertThrows(IOException.class, () -> ExportFiles.source(cache, name));
        }
    }

    @Test public void copiesWholeBinaryAndRejectsTruncationGrowthOrEmptyInput() throws Exception {
        byte[] bytes = new byte[161721];
        new Random(7).nextBytes(bytes);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ExportFiles.copy(new ByteArrayInputStream(bytes), output, bytes.length);
        assertArrayEquals(bytes, output.toByteArray());
        for (long size : new long[] {0, bytes.length - 1L, bytes.length + 1L}) {
            assertThrows(IOException.class, () -> ExportFiles.copy(
                new ByteArrayInputStream(bytes), new ByteArrayOutputStream(), size));
        }
    }
}
