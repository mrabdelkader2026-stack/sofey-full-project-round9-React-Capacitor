package com.clara.personalassistant;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;

import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Everything that needs android.speech.RecognitionSupport, which exists only on
 * Android 13 (API 33) and newer.
 *
 * This class lives on its own for one reason: it is loaded only when the phone
 * is new enough to have those types. If the same code sat inside the plugin
 * class, the class loader would try to resolve RecognitionSupport while loading
 * the plugin at launch on an older phone, throw NoClassDefFoundError, and the
 * app would die before the first screen.
 */
final class SofeyRecognitionSupportApi33 {

    /** How long to wait for the service to answer before giving up and saying "unknown". */
    private static final long CHECK_TIMEOUT_MS = 4000;

    private SofeyRecognitionSupportApi33() {
    }

    /** Called only from SofeyRecognitionSupportPlugin, and only on API 33 or newer. */
    static void check(PluginCall call, Plugin plugin, JSObject ret, String language) {
        final Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);

        final AtomicBoolean answered = new AtomicBoolean(false);
        final SpeechRecognizer recognizer;
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(plugin.getContext());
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
            recognizer.checkRecognitionSupport(intent, plugin.getActivity().getMainExecutor(), new RecognitionSupportCallback() {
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
    private static void fillSupport(JSObject ret, RecognitionSupport support, String language) {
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
    private static boolean containsLanguage(List<String> tags, String language) {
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

    private static com.getcapacitor.JSArray toArray(List<String> tags) {
        com.getcapacitor.JSArray out = new com.getcapacitor.JSArray();
        if (tags != null) {
            for (String tag : tags) {
                if (tag != null) out.put(tag);
            }
        }
        return out;
    }

    private static void safeDestroy(SpeechRecognizer recognizer) {
        try {
            recognizer.destroy();
        } catch (Exception ignored) {
            // nothing to clean up
        }
    }

    /** Mirrors the codes the app already understands, plus the ones the plugin forgets. */
    private static String errorText(int errorCode) {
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
