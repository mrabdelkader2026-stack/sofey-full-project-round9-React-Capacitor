package com.clara.personalassistant;

import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Asks the phone, before a call starts, whether its speech service can actually
 * recognise a given language - instead of starting a call, getting three
 * "No match" turns and guessing what that meant.
 *
 * Android 13 (API 33) added SpeechRecognizer.checkRecognitionSupport(), which
 * answers with the languages the service supports online, the languages it can
 * run on-device, and which of those are already installed. On older phones there
 * is no such API, so this plugin says so plainly (reason "needs-android-13")
 * rather than pretending.
 */
@CapacitorPlugin(name = "SofeyRecognitionSupport")
public class SofeyRecognitionSupportPlugin extends Plugin {

    /** How long to wait for the service to answer before giving up and saying "unknown". */
    private static final long CHECK_TIMEOUT_MS = 4000;

    @PluginMethod
    public void checkLanguage(PluginCall call) {
        final String language = call.getString("language", "");
        final JSObject ret = new JSObject();
        ret.put("language", language);
        ret.put("apiLevel", Build.VERSION.SDK_INT);

        boolean service = false;
        try {
            service = SpeechRecognizer.isRecognitionAvailable(getContext());
        } catch (Exception ignored) {
            // treated as "no service"
        }
        ret.put("available", service);

        if (language == null || language.isEmpty()) {
            ret.put("supported", org.json.JSONObject.NULL);
            ret.put("reason", "no-language");
            call.resolve(ret);
            return;
        }
        if (Build.VERSION.SDK_INT < 33) {
            ret.put("supported", org.json.JSONObject.NULL);
            ret.put("reason", "needs-android-13");
            call.resolve(ret);
            return;
        }
        if (!service) {
            ret.put("supported", false);
            ret.put("reason", "no-service");
            call.resolve(ret);
            return;
        }

        final Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);

        final AtomicBoolean answered = new AtomicBoolean(false);
        final SpeechRecognizer recognizer;
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
        } catch (Exception error) {
            ret.put("supported", org.json.JSONObject.NULL);
            ret.put("reason", "exception");
            ret.put("errorText", String.valueOf(error.getMessage()));
            call.resolve(ret);
            return;
        }

        final Handler handler = new Handler(Looper.getMainLooper());
        final Runnable timeout = () -> {
            if (answered.compareAndSet(false, true)) {
                ret.put("supported", org.json.JSONObject.NULL);
                ret.put("reason", "timeout");
                call.resolve(ret);
                safeDestroy(recognizer);
            }
        };
        handler.postDelayed(timeout, CHECK_TIMEOUT_MS);

        try {
            recognizer.checkRecognitionSupport(intent, getActivity().getMainExecutor(), new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(RecognitionSupport support) {
                    if (!answered.compareAndSet(false, true)) return;
                    handler.removeCallbacks(timeout);
                    fillSupport(ret, support, language);
                    call.resolve(ret);
                    safeDestroy(recognizer);
                }

                @Override
                public void onError(int error) {
                    if (!answered.compareAndSet(false, true)) return;
                    handler.removeCallbacks(timeout);
                    ret.put("supported", false);
                    ret.put("reason", "check-failed");
                    ret.put("errorCode", error);
                    ret.put("errorText", errorText(error));
                    call.resolve(ret);
                    safeDestroy(recognizer);
                }
            });
        } catch (Exception error) {
            if (answered.compareAndSet(false, true)) {
                handler.removeCallbacks(timeout);
                ret.put("supported", org.json.JSONObject.NULL);
                ret.put("reason", "exception");
                ret.put("errorText", String.valueOf(error.getMessage()));
                call.resolve(ret);
                safeDestroy(recognizer);
            }
        }
    }

    /** Turns the platform's answer into flags the app can act on. */
    private void fillSupport(JSObject ret, RecognitionSupport support, String language) {
        List<String> online = support.getOnlineLanguages();
        List<String> installed = support.getInstalledOnDeviceLanguages();
        List<String> supported = support.getSupportedOnDeviceLanguages();
        List<String> pending = support.getPendingOnDeviceLanguages();

        boolean inOnline = containsLanguage(online, language);
        boolean inInstalled = containsLanguage(installed, language);
        boolean inSupported = containsLanguage(supported, language);
        boolean inPending = containsLanguage(pending, language);

        ret.put("online", inOnline);
        ret.put("installedOnDevice", inInstalled);
        ret.put("supportedOnDevice", inSupported);
        ret.put("pendingOnDevice", inPending);
        ret.put("onlineLanguages", toArray(online));
        ret.put("installedLanguages", toArray(installed));
        ret.put("supportedLanguages", toArray(supported));

        boolean ok = inOnline || inInstalled || inSupported || inPending;
        ret.put("supported", ok);
        ret.put("reason", ok ? "ok" : "not-supported");
    }

    /**
     * The service may answer with a region variant ("ar" for "ar-EG"), so compare
     * on the language part and fall back to an exact match.
     */
    private boolean containsLanguage(List<String> tags, String language) {
        if (tags == null || language == null) return false;
        String wanted = language.trim().toLowerCase();
        String base = wanted.split("[-_]")[0];
        for (String tag : tags) {
            if (tag == null) continue;
            String t = tag.trim().toLowerCase().replace('_', '-');
            if (t.equals(wanted)) return true;
            if (t.split("[-_]")[0].equals(base)) return true;
        }
        return false;
    }

    private com.getcapacitor.JSArray toArray(List<String> tags) {
        com.getcapacitor.JSArray out = new com.getcapacitor.JSArray();
        if (tags != null) {
            for (String tag : tags) {
                if (tag != null) out.put(tag);
            }
        }
        return out;
    }

    private void safeDestroy(SpeechRecognizer recognizer) {
        try {
            recognizer.destroy();
        } catch (Exception ignored) {
            // nothing to clean up
        }
    }

    /** Mirrors the codes the app already understands, plus the one the plugin forgets. */
    private String errorText(int errorCode) {
        switch (errorCode) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "Audio recording error";
            case SpeechRecognizer.ERROR_CLIENT:
                return "Client side error";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Insufficient permissions";
            case SpeechRecognizer.ERROR_NETWORK:
                return "Network error";
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Network timeout";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "No match";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "RecognitionService busy";
            case SpeechRecognizer.ERROR_SERVER:
                return "error from server";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "No speech input";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                return "Language not supported";
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "Language unavailable";
            default:
                return "Didn't understand, please try again.";
        }
    }
}
