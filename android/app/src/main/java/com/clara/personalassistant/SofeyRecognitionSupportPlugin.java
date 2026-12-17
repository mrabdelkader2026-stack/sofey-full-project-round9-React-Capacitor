package com.clara.personalassistant;

import android.os.Build;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Asks the phone, before a call starts, whether its speech service can actually
 * recognise a given language - instead of starting a call, getting three
 * "No match" turns and guessing what that meant.
 *
 * Android 13 (API 33) added SpeechRecognizer.checkRecognitionSupport(). On older
 * phones there is no such API, so this plugin answers "needs-android-13" plainly.
 *
 * KEEP THIS CLASS FREE OF NEWER-ANDROID TYPES. MainActivity registers it at
 * launch, so the class is loaded on every phone. If it named a type that only
 * exists on a newer Android version (as it did until this fix), the class loader
 * would throw NoClassDefFoundError on an older phone and the app would die before
 * the first screen. Everything that needs those types lives in
 * SofeyRecognitionSupportApi33, which is loaded only when the phone has them.
 */
@CapacitorPlugin(name = "SofeyRecognitionSupport")
public class SofeyRecognitionSupportPlugin extends Plugin {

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

        // Only now, on a phone that has the API, is the API-33 class loaded.
        SofeyRecognitionSupportApi33.check(call, this, ret, language);
    }
}
