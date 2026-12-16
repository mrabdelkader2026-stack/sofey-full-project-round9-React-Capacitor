package com.clara.personalassistant;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(SofeyModelFilesPlugin.class);
        registerPlugin(SofeyTtsPlugin.class);
        registerPlugin(SofeyRecognitionSupportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
