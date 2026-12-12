package com.clara.personalassistant;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;

import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Sofey's offline neural voices.
 *
 * Arabic: Supertonic 3 (preset F1, the voice Sameh picked), English: Piper en_US-amy-medium.
 * Both run through the sherpa-onnx runtime on the CPU, fully offline, once their model
 * archives have been downloaded into app-private storage.
 *
 * The models are NOT shipped in the APK. The plugin downloads one bz2 archive per language,
 * checks its SHA-256, unpacks it under filesDir/sofey-tts/models/ and marks it ready.
 * Every method degrades cleanly: if a model is missing or a synthesis throws, the JS side
 * falls back to the phone's own TextToSpeech, which is untouched.
 */
@CapacitorPlugin(name = "SofeyTts")
public class SofeyTtsPlugin extends Plugin {

    private static final String TAG = "SofeyTts";

    private static final String AR_URL =
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2";
    private static final String AR_SHA =
            "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427";
    private static final long AR_BYTES = 128774318L;
    private static final String AR_DIR = "sherpa-onnx-supertonic-3-tts-int8-2026-05-11";

    private static final String EN_URL =
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-amy-medium-int8.tar.bz2";
    private static final String EN_SHA =
            "bd23c0aa629eb3719448582f45ede49e8fa6a679061fed5eab16a6a6fd8e7e82";
    private static final long EN_BYTES = 21028122L;
    private static final String EN_DIR = "vits-piper-en_US-amy-medium-int8";

    private static final int AR_SID = 0;      // preset F1
    private static final float AR_SPEED = 1.0f;
    private static final float EN_SPEED = 0.95f;

    private OfflineTts arTts;
    private OfflineTts enTts;
    private AudioTrack track;
    private final AtomicBoolean stopRequested = new AtomicBoolean(false);
    private volatile Thread speakThread;
    private final Object engineLock = new Object();

    // ---------------------------------------------------------------- paths

    private File root() {
        File dir = new File(getContext().getFilesDir(), "sofey-tts");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File modelsDir() {
        File dir = new File(root(), "models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File arModelDir() {
        return new File(modelsDir(), AR_DIR);
    }

    private File enModelDir() {
        return new File(modelsDir(), EN_DIR);
    }

    private File readyFlag(String lang) {
        return new File(root(), lang + ".ready");
    }

    private boolean isArReady() {
        return readyFlag("ar").exists()
                && new File(arModelDir(), "vector_estimator.int8.onnx").exists()
                && new File(arModelDir(), "tts.json").exists()
                && new File(arModelDir(), "voice.bin").exists();
    }

    private boolean isEnReady() {
        return readyFlag("en").exists()
                && new File(enModelDir(), "en_US-amy-medium.onnx").exists()
                && new File(enModelDir(), "tokens.txt").exists()
                && new File(enModelDir(), "espeak-ng-data").isDirectory();
    }

    // ---------------------------------------------------------------- engines

    private OfflineTts engine(String lang) {
        synchronized (engineLock) {
            if ("ar".equals(lang)) {
                if (arTts == null) {
                    File d = arModelDir();
                    OfflineTtsSupertonicModelConfig supertonic = OfflineTtsSupertonicModelConfig.builder()
                            .setDurationPredictor(new File(d, "duration_predictor.int8.onnx").getAbsolutePath())
                            .setTextEncoder(new File(d, "text_encoder.int8.onnx").getAbsolutePath())
                            .setVectorEstimator(new File(d, "vector_estimator.int8.onnx").getAbsolutePath())
                            .setVocoder(new File(d, "vocoder.int8.onnx").getAbsolutePath())
                            .setTtsJson(new File(d, "tts.json").getAbsolutePath())
                            .setUnicodeIndexer(new File(d, "unicode_indexer.bin").getAbsolutePath())
                            .setVoiceStyle(new File(d, "voice.bin").getAbsolutePath())
                            .build();
                    OfflineTtsModelConfig model = OfflineTtsModelConfig.builder()
                            .setSupertonic(supertonic)
                            .setNumThreads(2)
                            .setDebug(false)
                            .setProvider("cpu")
                            .build();
                    OfflineTtsConfig config = OfflineTtsConfig.builder()
                            .setModel(model)
                            .setRuleFsts("")
                            .setRuleFars("")
                            .setMaxNumSentences(1)
                            .setSilenceScale(0.2f)
                            .build();
                    arTts = new OfflineTts(config);
                }
                return arTts;
            }
            if (enTts == null) {
                File d = enModelDir();
                OfflineTtsVitsModelConfig vits = OfflineTtsVitsModelConfig.builder()
                        .setModel(new File(d, "en_US-amy-medium.onnx").getAbsolutePath())
                        .setTokens(new File(d, "tokens.txt").getAbsolutePath())
                        .setDataDir(new File(d, "espeak-ng-data").getAbsolutePath())
                        .setLexicon("")
                        .setDictDir("")
                        .build();
                OfflineTtsModelConfig model = OfflineTtsModelConfig.builder()
                        .setVits(vits)
                        .setNumThreads(2)
                        .setDebug(false)
                        .setProvider("cpu")
                        .build();
                OfflineTtsConfig config = OfflineTtsConfig.builder()
                        .setModel(model)
                        .setRuleFsts("")
                        .setRuleFars("")
                        .setMaxNumSentences(1)
                        .setSilenceScale(0.2f)
                        .build();
                enTts = new OfflineTts(config);
            }
            return enTts;
        }
    }

    // ---------------------------------------------------------------- plugin API

    @PluginMethod
    public void isReady(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ar", isArReady());
        result.put("en", isEnReady());
        call.resolve(result);
    }

    @PluginMethod
    public void modelsStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ar", isArReady());
        result.put("en", isEnReady());
        result.put("dir", modelsDir().getAbsolutePath());
        result.put("arBytes", AR_BYTES);
        result.put("enBytes", EN_BYTES);
        call.resolve(result);
    }

    /** Downloads and unpacks the models for the given languages ("ar", "en" or both). */
    @PluginMethod
    public void ensureModels(final PluginCall call) {
        String lang = call.getString("lang", "ar");
        final List<String> wanted = new ArrayList<>();
        if (lang == null || lang.contains("ar")) wanted.add("ar");
        if (lang != null && lang.contains("en")) wanted.add("en");
        if (wanted.isEmpty()) wanted.add("ar");

        new Thread(() -> {
            try {
                for (String l : wanted) {
                    if ("ar".equals(l) && !isArReady()) fetch(AR_URL, AR_SHA, AR_BYTES, "ar");
                    if ("en".equals(l) && !isEnReady()) fetch(EN_URL, EN_SHA, EN_BYTES, "en");
                }
                JSObject result = new JSObject();
                result.put("ar", isArReady());
                result.put("en", isEnReady());
                call.resolve(result);
            } catch (Exception error) {
                Log.e(TAG, "model download failed", error);
                call.reject("Could not install the voice: " + error.getMessage(), error);
            }
        }, "sofey-tts-download").start();
    }

    /** Speaks text with the neural voice of that language. Resolves when playback ends. */
    @PluginMethod
    public void speak(final PluginCall call) {
        final String text = call.getString("text", "");
        String lang = call.getString("lang", "ar");
        final String language = "en".equals(lang) ? "en" : "ar";
        final Float speedArg = call.getFloat("speed");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Nothing to speak.");
            return;
        }
        boolean ready = "en".equals(language) ? isEnReady() : isArReady();
        if (!ready) {
            call.reject("model-not-installed");
            return;
        }
        stopRequested.set(false);
        final String parts[] = splitForSpeech(text);
        speakThread = new Thread(() -> {
            try {
                OfflineTts tts = engine(language);
                float speed = speedArg != null ? speedArg : ("en".equals(language) ? EN_SPEED : AR_SPEED);
                int sid = "en".equals(language) ? 0 : AR_SID;
                int sampleRate = tts.getSampleRate();
                openTrack(sampleRate);
                notifyListeners("ttsStart", new JSObject().put("lang", language));
                for (String part : parts) {
                    if (stopRequested.get()) break;
                    tts.generateWithCallback(part, sid, speed, samples -> {
                        if (stopRequested.get()) return 0;
                        writeSamples(samples);
                        return 1;
                    });
                }
                releaseTrack();
                JSObject done = new JSObject();
                done.put("stopped", stopRequested.get());
                notifyListeners("ttsDone", done);
                call.resolve(done);
            } catch (Throwable error) {
                Log.e(TAG, "speak failed", error);
                releaseTrack();
                call.reject("speak-failed: " + error.getMessage(), error);
            } finally {
                speakThread = null;
            }
        }, "sofey-tts-speak");
        speakThread.start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopRequested.set(true);
        releaseTrack();
        call.resolve();
    }

    // ---------------------------------------------------------------- audio out

    private void openTrack(int sampleRate) {
        releaseTrack();
        int minBuffer = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT);
        int bufferSize = Math.max(minBuffer, sampleRate); // at least ~0.5 s of headroom
        AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
        AudioFormat format = new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                .setSampleRate(sampleRate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build();
        track = new AudioTrack.Builder()
                .setAudioAttributes(attributes)
                .setAudioFormat(format)
                .setBufferSizeInBytes(bufferSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build();
        track.play();
    }

    private void writeSamples(float[] samples) {
        AudioTrack t = track;
        if (t == null) return;
        int offset = 0;
        while (offset < samples.length && !stopRequested.get()) {
            int written = t.write(samples, offset, samples.length - offset, AudioTrack.WRITE_BLOCKING);
            if (written <= 0) break;
            offset += written;
        }
    }

    private void releaseTrack() {
        AudioTrack t = track;
        track = null;
        if (t == null) return;
        try {
            t.pause();
            t.flush();
        } catch (Exception ignored) {
        }
        try {
            t.stop();
        } catch (Exception ignored) {
        }
        try {
            t.release();
        } catch (Exception ignored) {
        }
    }

    /** Splits long text on sentence ends so no single request exceeds the model's limits. */
    private static String[] splitForSpeech(String text) {
        String clean = text.replace("\r", " ").replace("\n", " ").trim();
        List<String> out = new ArrayList<>();
        int max = 220;
        int start = 0;
        while (start < clean.length()) {
            int end = Math.min(clean.length(), start + max);
            if (end < clean.length()) {
                int cut = Math.max(clean.lastIndexOf(". ", end), Math.max(clean.lastIndexOf("؟ ", end), clean.lastIndexOf("! ", end)));
                if (cut > start) end = cut + 1;
                else {
                    int space = clean.lastIndexOf(' ', end);
                    if (space > start) end = space;
                }
            }
            String part = clean.substring(start, end).trim();
            if (!part.isEmpty()) out.add(part);
            start = end;
        }
        return out.toArray(new String[0]);
    }

    // ---------------------------------------------------------------- download

    private void fetch(String urlString, String sha256, long expectedBytes, String lang) throws Exception {
        File archive = new File(root(), lang + ".tar.bz2");
        File part = new File(root(), lang + ".tar.bz2.part");
        long have = part.exists() ? part.length() : 0;

        HttpURLConnection connection = (HttpURLConnection) new URL(urlString).openConnection();
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        if (have > 0) connection.setRequestProperty("Range", "bytes=" + have + "-");
        int code = connection.getResponseCode();
        if (code != 200 && code != 206) throw new IOException("HTTP " + code);
        if (code == 200) have = 0; // server ignored the range request; start over

        long total = expectedBytes;
        long received = have;
        InputStream input = new BufferedInputStream(connection.getInputStream(), 1 << 16);
        OutputStream output = new BufferedOutputStream(new FileOutputStream(part, have > 0), 1 << 16);
        byte[] buffer = new byte[1 << 16];
        long lastReport = 0;
        try {
            int count;
            while ((count = input.read(buffer)) != -1) {
                output.write(buffer, 0, count);
                received += count;
                long now = System.currentTimeMillis();
                if (now - lastReport > 400) {
                    lastReport = now;
                    JSObject progress = new JSObject();
                    progress.put("lang", lang);
                    progress.put("received", received);
                    progress.put("total", total);
                    notifyListeners("downloadProgress", progress);
                }
            }
        } finally {
            try {
                output.flush();
                output.close();
            } catch (Exception ignored) {
            }
            input.close();
            connection.disconnect();
        }

        if (expectedBytes > 0 && part.length() != expectedBytes) {
            throw new IOException("download incomplete (" + part.length() + " of " + expectedBytes + " bytes)");
        }
        if (sha256 != null && !sha256.isEmpty()) {
            String actual = sha256Of(part);
            if (!actual.equalsIgnoreCase(sha256)) {
                part.delete();
                throw new IOException("checksum mismatch, download discarded");
            }
        }
        if (archive.exists()) archive.delete();
        if (!part.renameTo(archive)) throw new IOException("could not finalise the download");

        unpack(archive, modelsDir());
        archive.delete();

        File flag = readyFlag(lang);
        try (OutputStream ignored = new FileOutputStream(flag)) {
            flag.setLength(0);
        }
    }

    private static String sha256Of(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new BufferedInputStream(new FileInputStream(file), 1 << 16)) {
            byte[] buffer = new byte[1 << 16];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    /** Unpacks a .tar.bz2 model archive into targetDir, guarding against path escapes. */
    private static void unpack(File archive, File targetDir) throws Exception {
        String rootPath = targetDir.getCanonicalPath();
        try (TarArchiveInputStream tar = new TarArchiveInputStream(
                new BZip2CompressorInputStream(new BufferedInputStream(new FileInputStream(archive), 1 << 16)))) {
            TarArchiveEntry entry;
            while ((entry = tar.getNextEntry()) != null) {
                File target = new File(targetDir, entry.getName());
                String canonical = target.getCanonicalPath();
                if (!canonical.startsWith(rootPath + File.separator)) {
                    throw new IOException("archive entry outside the model folder: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    if (!target.exists() && !target.mkdirs()) throw new IOException("mkdir failed: " + target);
                    continue;
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("mkdir failed: " + parent);
                try (OutputStream out = new BufferedOutputStream(new FileOutputStream(target), 1 << 16)) {
                    byte[] buffer = new byte[1 << 16];
                    int count;
                    while ((count = tar.read(buffer)) != -1) out.write(buffer, 0, count);
                }
            }
        }
    }
}
