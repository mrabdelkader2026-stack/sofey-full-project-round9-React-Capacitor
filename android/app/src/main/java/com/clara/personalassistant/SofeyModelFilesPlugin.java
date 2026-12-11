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
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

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
            call.reject("Choose a standalone GGUF chat model, not a projector file.");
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
            if (copied < 1024 * 1024) throw new IllegalStateException("The selected file is too small to be a GGUF model.");
            try (java.io.RandomAccessFile file = new java.io.RandomAccessFile(destination, "r")) {
                byte[] magic = new byte[4]; file.readFully(magic);
                if (magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') throw new IllegalStateException("The selected file does not have a valid GGUF header.");
            }
            JSObject response = new JSObject();
            response.put("name", name); response.put("path", destination.getAbsolutePath()); response.put("size", copied);
            call.resolve(response);
        } catch (Exception error) {
            // A failed or incomplete copy must never be offered to the inference engine.
            //noinspection ResultOfMethodCallIgnored
            destination.delete();
            call.reject("Could not copy the GGUF into Sofey's private storage: " + error.getMessage(), error);
        }
    }
}
