package app.dinkscope.coach;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.regex.Pattern;

final class ExportFiles {
    private static final Pattern REPORT = Pattern.compile("DinkScope-[0-9]+\\.(json|txt)");
    // src/uid.ts emits a UUID or its compact 32-hex fallback.
    private static final Pattern REEL = Pattern.compile(
        "DinkScope-reel-(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\\.(mp4|webm)"
    );

    private ExportFiles() {}

    static String mimeType(String name) {
        if (name == null || name.length() > 255) return null;
        if (REPORT.matcher(name).matches()) return name.endsWith(".json") ? "application/json" : "text/plain";
        if (REEL.matcher(name).matches()) return name.endsWith(".mp4") ? "video/mp4" : "video/webm";
        return null;
    }

    static File source(File cache, String name) throws IOException {
        if (cache == null || mimeType(name) == null) throw new IOException();
        File file = new File(cache.getCanonicalFile(), name);
        if (!file.equals(file.getCanonicalFile()) || !file.isFile()) throw new IOException();
        return file;
    }

    static void copy(InputStream source, OutputStream target, long size) throws IOException {
        if (size <= 0) throw new IOException();
        byte[] buffer = new byte[64 * 1024];
        long remaining = size;
        while (remaining > 0) {
            int read = source.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read <= 0) throw new IOException();
            target.write(buffer, 0, read);
            remaining -= read;
        }
        if (source.read() != -1) throw new IOException();
        target.flush();
    }
}
