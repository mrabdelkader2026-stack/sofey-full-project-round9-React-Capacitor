package com.clara.personalassistant;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SofeyModelFiles")
public class SofeyModelFilesPlugin extends Plugin {
    @PluginMethod
    public void deleteModel(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) { call.reject("Missing model path."); return; }
        try {
            File root = new File(getContext().getFilesDir(), "sofey-models").getCanonicalFile();
            File target = new File(path).getCanonicalFile();
            if (!target.getParentFile().equals(root)) { call.reject("Refusing to delete a file outside Sofey model storage."); return; }
            if (target.exists() && !target.delete()) { call.reject("Could not delete the model file."); return; }
            call.resolve();
        } catch (Exception error) { call.reject("Could not delete the model file: " + error.getMessage(), error); }
    }

    @PluginMethod
    public void pickModel(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/octet-stream", "application/x-gguf", "*/*"});
        startActivityForResult(call, intent, "handleModelPicked");
    }

    @ActivityCallback
    private void handleModelPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null) {
            call.reject("Model selection cancelled.");
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) { call.reject("No model file was selected."); return; }
        String name = "model.gguf";
        try (Cursor cursor = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) name = cursor.getString(index);
            }
        } catch (Exception ignored) { }
        if (!name.toLowerCase().endsWith(".gguf") || name.toLowerCase().contains("mmproj") || name.toLowerCase().contains("projector")) {
            call.reject("Choose a standalone GGUF chat model, not a vision projector file. A projector (mmproj) only works next to its main model.");
            return;
        }
        File directory = new File(getContext().getFilesDir(), "sofey-models");
        if (!directory.exists() && !directory.mkdirs()) { call.reject("Could not create Sofey model storage."); return; }
        File destination = new File(directory, UUID.randomUUID().toString() + ".gguf");
        long copied = 0;
        try (InputStream input = getContext().getContentResolver().openInputStream(uri);
             OutputStream output = new FileOutputStream(destination)) {
            if (input == null) throw new IllegalStateException("Could not open the selected model.");
            byte[] buffer = new byte[1024 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) { output.write(buffer, 0, count); copied += count; }
            output.flush();
            if (copied < 1024 * 1024) throw new IllegalStateException("This file is only " + Math.max(1, copied / 1024) + " KB. A GGUF chat model is at least a few hundred MB, so this is probably not a model file.");
            String arch;
            try (java.io.RandomAccessFile file = new java.io.RandomAccessFile(destination, "r")) {
                byte[] magic = new byte[4]; file.readFully(magic);
                if (magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') {
                    throw new IllegalStateException("This file is not a GGUF model: it does not start with the GGUF header. Choose a .gguf chat model.");
                }
                // Name the model type from its own metadata instead of calling an
                // unloadable file broken. Null when the header cannot be read.
                arch = readGgufArchitecture(file);
            }
            if (arch != null && (arch.equals("qwen35") || arch.equals("qwen3_5") || arch.equals("qwen3next"))) {
                // Refuse at import time: copying several GB of a model this engine
                // cannot load only fills the phone with a file that will never run.
                //noinspection ResultOfMethodCallIgnored
                destination.delete();
                call.reject("This is a " + arch + " model. Sofey's bundled llama.cpp engine cannot load that architecture yet. Import a Gemma 3, Llama 3.x or Qwen2.5 model instead. Nothing was copied.");
                return;
            }
            JSObject response = new JSObject();
            response.put("name", name); response.put("path", destination.getAbsolutePath()); response.put("size", copied);
            if (arch != null) response.put("arch", arch);
            call.resolve(response);
        } catch (Exception error) {
            // A failed or incomplete copy must never be offered to the inference engine.
            //noinspection ResultOfMethodCallIgnored
            destination.delete();
            call.reject("Could not copy the GGUF into Sofey's private storage: " + error.getMessage(), error);
        }
    }

    // ---------------------------------------------------------------- download
    //
    // The catalog tiers are fetched here, natively, instead of by the WebView:
    // the GGUF never crosses JS memory, an interrupted download resumes with a
    // Range request instead of starting over, and the file is only handed to the
    // inference engine after its size and header check out. Same pattern the
    // voice-model downloader already uses (SofeyTtsPlugin), applied to models.

    private volatile Thread downloadThread;
    private final AtomicBoolean cancelDownload = new AtomicBoolean(false);

    private File modelDir() {
        File dir = new File(getContext().getFilesDir(), "sofey-models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private void emitProgress(long received, long total) {
        JSObject event = new JSObject();
        event.put("received", received);
        event.put("total", total);
        notifyListeners("downloadProgress", event);
    }

    private static String sha256Of(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new java.io.FileInputStream(file)) {
            byte[] buffer = new byte[256 * 1024];
            int count;
            while ((count = in.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    private static boolean hasGgufHeader(File file) {
        try (java.io.RandomAccessFile f = new java.io.RandomAccessFile(file, "r")) {
            byte[] magic = new byte[4];
            f.readFully(magic);
            return magic[0] == 'G' && magic[1] == 'G' && magic[2] == 'U' && magic[3] == 'F';
        } catch (Exception error) {
            return false;
        }
    }

    /** Downloads a catalog model into app-private storage. Resumable, size-checked. */
    @PluginMethod
    public void downloadModel(final PluginCall call) {
        final String url = call.getString("url");
        final String fileName = call.getString("fileName", "model.gguf");
        final Long expectedBytes = call.getLong("bytes");
        final String expectedSha = call.getString("sha256");
        if (url == null || url.isEmpty()) { call.reject("Missing model URL."); return; }
        if (fileName.contains("/") || fileName.contains("..")) { call.reject("Invalid model file name."); return; }

        final File dir = modelDir();
        final File target = new File(dir, fileName);
        final File part = new File(dir, fileName + ".part");
        final long expected = expectedBytes != null && expectedBytes > 0 ? expectedBytes : -1L;
        cancelDownload.set(false);

        downloadThread = new Thread(() -> {
            // A partial file is kept across a dropped connection: on a slow line a
            // 2.5 GB model never finishes if every drop starts again at zero. It is
            // deleted only when the file itself is wrong - wrong size, wrong checksum,
            // or not a GGUF - because that file must never reach the engine.
            boolean keepPartial = true;
            try {
                if (target.exists() && (expected <= 0 || withinMargin(target.length(), expected))) {
                    JSObject existing = new JSObject();
                    existing.put("path", target.getAbsolutePath());
                    existing.put("size", target.length());
                    call.resolve(existing);
                    return;
                }
                if (expected > 0) {
                    long free = dir.getUsableSpace();
                    if (free < (long) (expected * 1.2)) {
                        throw new IOException("Not enough free storage for this model: needs about " + (expected / 1048576) + " MB.");
                    }
                }
                IOException lastError = null;
                boolean cancelled = false;
                for (int attempt = 1; attempt <= 3 && !cancelled; attempt++) {
                    long have = part.exists() ? part.length() : 0;
                    if (expected > 0 && withinMargin(have, expected)) break;
                    HttpURLConnection connection = null;
                    try {
                        connection = (HttpURLConnection) new URL(url).openConnection();
                        connection.setConnectTimeout(20000);
                        connection.setReadTimeout(30000);
                        connection.setInstanceFollowRedirects(true);
                        connection.setRequestProperty("User-Agent", "Sofey/1.0 (Android)");
                        if (have > 0) connection.setRequestProperty("Range", "bytes=" + have + "-");
                        int code = connection.getResponseCode();
                        boolean resumed = code == HttpURLConnection.HTTP_PARTIAL && have > 0;
                        if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
                            throw new IOException("Download failed with HTTP " + code + ".");
                        }
                        if (!resumed) have = 0;
                        long total = expected > 0 ? expected : connection.getContentLengthLong() + have;
                        long done = have;
                        try (InputStream input = connection.getInputStream();
                             FileOutputStream output = new FileOutputStream(part, resumed)) {
                            byte[] buffer = new byte[256 * 1024];
                            int count;
                            long lastEmit = 0;
                            while ((count = input.read(buffer)) != -1) {
                                if (cancelDownload.get()) { cancelled = true; throw new IOException("cancelled"); }
                                output.write(buffer, 0, count);
                                done += count;
                                long now = System.currentTimeMillis();
                                if (now - lastEmit > 250) { lastEmit = now; emitProgress(done, total); }
                            }
                            output.flush();
                        }
                        emitProgress(done, total);
                        if (expected > 0 && !withinMargin(part.length(), expected)) {
                            // Short read without an exception: worth another attempt from
                            // where it stopped, not a fresh start.
                            throw new IOException("Download stopped short: " + part.length() + " of " + expected + " bytes.");
                        }
                        lastError = null;
                        break;
                    } catch (IOException error) {
                        lastError = error;
                        if (cancelled) break;
                        if (attempt < 3) {
                            try { Thread.sleep(2000L * attempt); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); break; }
                        }
                    } finally {
                        if (connection != null) connection.disconnect();
                    }
                }
                if (cancelled) throw new IOException("cancelled");
                if (lastError != null) throw lastError;
                if (expected > 0 && !withinMargin(part.length(), expected)) {
                    keepPartial = false;
                    throw new IOException("Download incomplete: got " + part.length() + " of " + expected + " bytes.");
                }
                if (!hasGgufHeader(part)) {
                    keepPartial = false;
                    throw new IOException("The downloaded file is not a GGUF model.");
                }
                String actualSha = null;
                if (expectedSha != null && !expectedSha.isEmpty()) {
                    actualSha = sha256Of(part);
                    if (!actualSha.equalsIgnoreCase(expectedSha)) {
                        keepPartial = false;
                        throw new IOException("Checksum mismatch: the downloaded model is not the expected file.");
                    }
                }
                if (target.exists() && !target.delete()) throw new IOException("Could not replace the existing model file.");
                if (!part.renameTo(target)) throw new IOException("Could not finalize the model file.");
                JSObject finished = new JSObject();
                finished.put("path", target.getAbsolutePath());
                finished.put("size", target.length());
                if (actualSha != null) finished.put("sha256", actualSha);
                call.resolve(finished);
            } catch (Throwable error) {
                if (!keepPartial && part.exists()) part.delete();
                call.reject("Could not download the model: " + error.getMessage(), "model_download_failed", error instanceof Exception ? (Exception) error : null);
            } finally {
                downloadThread = null;
            }
        }, "sofey-model-download");
        downloadThread.start();
    }

    /**
     * A model file counts as the right file when it is the expected size. The size
     * used to be compared for exact equality against a figure derived from the display
     * label ("2.5 GB"), which a real 2,489,758,112-byte file can never match - so a
     * finished download was deleted as incomplete. A one percent margin, or 64 KB,
     * whichever is larger, absorbs that.
     */
    private static boolean withinMargin(long have, long expected) {
        // The catalogue carries the exact byte count, so a finished file must match it.
        // 64 KB of slack only absorbs a server that appends a header of its own.
        return Math.abs(have - expected) <= 65536L;
    }

    @PluginMethod
    public void stopDownload(PluginCall call) {
        cancelDownload.set(true);
        call.resolve();
    }

    /** Reports whether a downloaded model file is present and usable. */
    @PluginMethod
    public void modelStatus(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) { call.reject("Missing model path."); return; }
        try {
            File root = modelDir().getCanonicalFile();
            File target = new File(path).getCanonicalFile();
            if (!target.getParentFile().equals(root)) { call.reject("Not a Sofey model file."); return; }
            JSObject result = new JSObject();
            result.put("exists", target.exists());
            result.put("size", target.exists() ? target.length() : 0);
            result.put("gguf", target.exists() && hasGgufHeader(target));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not read the model file: " + error.getMessage(), error);
        }
    }

    /**
     * Reads general.architecture out of the GGUF metadata: the model's own
     * declaration of its type ("qwen2", "gemma3", "llama", "qwen35", ...).
     * Returns null when the header cannot be read, which callers treat as
     * unknown and let the engine try.
     */
    private String readGgufArchitecture(java.io.RandomAccessFile file) {
        try {
            file.seek(4); // past the GGUF magic
            int version = Integer.reverseBytes(file.readInt());
            if (version < 2 || version > 3) return null;
            readLongLE(file); // tensor count
            long kvCount = readLongLE(file);
            if (kvCount <= 0 || kvCount > 100000) return null;
            for (long i = 0; i < Math.min(kvCount, 64); i += 1) {
                String key = readGgufString(file);
                if (key == null) return null;
                int type = Integer.reverseBytes(file.readInt());
                if (type == 8) { // STRING
                    String value = readGgufString(file);
                    if ("general.architecture".equals(key)) return value;
                } else if (!skipGgufValue(file, type)) {
                    return null;
                }
            }
        } catch (Exception ignored) {
            // Not fatal: an unknown architecture is better than refusing the file.
        }
        return null;
    }

    private long readLongLE(java.io.RandomAccessFile file) throws java.io.IOException {
        long low = Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
        long high = Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
        return low | (high << 32);
    }

    private String readGgufString(java.io.RandomAccessFile file) throws java.io.IOException {
        long length = readLongLE(file);
        if (length < 0 || length > 65536) return null;
        byte[] bytes = new byte[(int) length];
        file.readFully(bytes);
        return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
    }

    /** Skips one metadata value. False when it cannot be skipped safely. */
    private boolean skipGgufValue(java.io.RandomAccessFile file, int type) throws java.io.IOException {
        switch (type) {
            case 0: case 1: case 7: file.skipBytes(1); return true;
            case 2: case 3: file.skipBytes(2); return true;
            case 4: case 5: case 6: file.skipBytes(4); return true;
            case 10: case 11: case 12: file.skipBytes(8); return true;
            case 8: {
                long length = readLongLE(file);
                if (length < 0) return false;
                file.seek(file.getFilePointer() + length);
                return true;
            }
            case 9: {
                int itemType = Integer.reverseBytes(file.readInt());
                long count = readLongLE(file);
                if (count < 0 || count > 1000000) return false;
                for (long i = 0; i < count; i += 1) {
                    if (!skipGgufValue(file, itemType)) return false;
                }
                return true;
            }
            default:
                return false;
        }
    }
}
