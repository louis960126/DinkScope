package app.dinkscope.coach;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileDescriptor;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "FileExport")
public final class FileExportPlugin extends Plugin {
    private final AtomicBoolean busy = new AtomicBoolean();
    // Only the main thread owns the pending picker. Copying runs on the bridge worker.
    private Request pending;
    private boolean destroyed;

    private static final class Request {
        final PluginCall call;
        final File file;
        final ParcelFileDescriptor source;
        final StructStat original;

        Request(PluginCall call, File file) throws ErrnoException, IOException {
            this.call = call;
            this.file = file;
            // Pin this exact file while the picker is open. Never reopen a path from the result.
            FileDescriptor fd = Os.open(file.getPath(),
                OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW | OsConstants.O_NONBLOCK, 0);
            try {
                original = Os.fstat(fd);
                if (original.st_size <= 0 || !unchanged()) throw new IOException();
                source = ParcelFileDescriptor.dup(fd);
            } finally {
                Os.close(fd);
            }
        }

        boolean unchanged() throws ErrnoException {
            StructStat now = Os.lstat(file.getPath());
            return OsConstants.S_ISREG(now.st_mode) && now.st_nlink == 1
                && now.st_dev == original.st_dev && now.st_ino == original.st_ino
                && now.st_size == original.st_size && now.st_mtime == original.st_mtime
                && now.st_ctime == original.st_ctime;
        }

        void close() {
            try {
                source.close();
            } catch (IOException ignored) {
                // The input may have been closed by AutoCloseInputStream already.
            }
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String mime = ExportFiles.mimeType(name);
        if (mime == null) {
            call.reject("不支援這個匯出檔名。");
            return;
        }
        if (!busy.compareAndSet(false, true)) {
            call.reject("另一份檔案正在儲存，請稍後再試。");
            return;
        }
        final Request request;
        try {
            request = new Request(call, ExportFiles.source(getContext().getCacheDir(), name));
        } catch (IOException | ErrnoException | RuntimeException e) {
            busy.set(false);
            call.reject("找不到可匯出的暫存檔，請重新匯出。");
            return;
        }
        bridge.executeOnMainThread(() -> {
            if (destroyed || getActivity().isFinishing()) {
                finish(request, false, "儲存已中斷，請重新匯出。");
                return;
            }
            pending = request;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .putExtra(Intent.EXTRA_TITLE, name);
            try {
                startActivityForResult(call, intent, "documentChosen");
            } catch (RuntimeException e) {
                pending = null;
                finish(request, false, "無法開啟系統檔案選擇器。");
            }
        });
    }

    @ActivityCallback
    private void documentChosen(PluginCall call, ActivityResult result) {
        Request request = pending;
        if (request == null) {
            // A restored activity cannot authenticate a replacement cache file.
            if (call != null && "FileExport".equals(call.getPluginId())) call.reject("請重新匯出檔案。");
            return;
        }
        pending = null;
        if (request.call != call) {
            finish(request, false, "儲存要求已變更，請重新匯出。");
            return;
        }
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            finish(request, false, null);
            return;
        }
        Intent data = result.getData();
        Uri target = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null
                || !ContentResolver.SCHEME_CONTENT.equals(target.getScheme())
                || target.getAuthority() == null || target.getAuthority().isEmpty()
                || target.getAuthority().contains("@")
                || (getContext().getPackageName() + ".fileprovider").equalsIgnoreCase(target.getAuthority())) {
            finish(request, false, "請選擇有效的本機儲存位置。");
            return;
        }
        execute(() -> copyToDocument(request, target));
    }

    private void copyToDocument(Request request, Uri target) {
        try {
            if (!request.unchanged()) throw new IOException();
            // "rw" opens without truncating. Refuse existing data and aliases of our input.
            try (ParcelFileDescriptor output = getContext().getContentResolver().openFileDescriptor(target, "rw")) {
                if (output == null) throw new IOException();
                StructStat dest = Os.fstat(output.getFileDescriptor());
                if (dest.st_size != 0 || (dest.st_dev == request.original.st_dev
                        && dest.st_ino == request.original.st_ino)) throw new IOException();
                try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(request.source);
                     OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(output)) {
                    ExportFiles.copy(in, out, request.original.st_size);
                    if (!request.unchanged()) throw new IOException();
                }
            }
        } catch (IOException | ErrnoException | RuntimeException e) {
            finish(request, false, "檔案儲存失敗，請確認剩餘空間並改用新檔名。");
            return;
        }
        finish(request, true, null);
    }

    private void finish(Request request, boolean saved, String error) {
        request.close();
        busy.set(false);
        if (error != null) {
            request.call.reject(error);
        } else {
            JSObject result = new JSObject();
            result.put("saved", saved);
            request.call.resolve(result);
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        if (pending != null) {
            pending.close();
            pending = null;
            busy.set(false);
        }
    }
}
