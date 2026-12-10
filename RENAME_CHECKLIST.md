# Rename to "Virtual AI Assistance"
Done in src/App.tsx: APP_NAME constant, header wordmark, splash, lock-screen notification title, document.title.
Do by hand (files not provided):
- capacitor.config.ts/json -> appName: 'Virtual AI Assistance'
- android/app/src/main/res/values/strings.xml -> app_name and title_activity_main
- index.html -> <title>
- package.json -> "name": "virtual-ai-assistance" (optional)
- public/manifest.json -> name, short_name
Do NOT change appId. Then: npm run build && npx cap sync android
Also: AvatarPortrait.tsx must render <video autoPlay loop muted playsInline> when src starts with 'data:video'.
Import src/layout.css in main.tsx.
