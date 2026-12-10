import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.clara.personalassistant',
  appName: 'Sofey',
  webDir: '.output/public',
  android: {
    allowMixedContent: false,
  },
};

export default config;
