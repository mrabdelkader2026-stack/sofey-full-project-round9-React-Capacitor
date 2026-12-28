# Sofey build procedure

How we cut, verify and ship a Sofey Android build from this repo. Follow the
steps in order. Step 1 and step 5 are the ones that cost data or trust when
skipped.

- Repo: `mrabdelkader2026-stack/sofey-full-project-round9-React-Capacitor` (private)
- Build branch: `step1-native-engine`. `main` is not the build branch.
- Workflow: `.github/workflows/android.yml`, "Android debug APK". It runs on
  every push to any branch, and on manual dispatch.
- Tests: `npm test` (vitest) runs inside the workflow before the web build, so a
  red suite stops the run before Gradle starts.

## 1. Back up the phone first, and never uninstall

Ask the owner to make a backup from inside Sofey (the Backup card in Settings)
and keep the file outside the app before he installs.

Installing the new APK over the old one keeps the downloaded GGUFs, the chat
memory and the settings. Uninstalling wipes all of it, including the roughly
500 MB of models he had to download on a slow connection.

If Android refuses the install with "App not installed", that is a signing-key
mismatch, not a bad APK: every CI run generates a fresh debug keystore, because
no keystore is committed and the workflow sets no `SOFEY_KEYSTORE_*` values.
Report the mismatch. Do not tell him to uninstall to get around it, and do not
wire a stable key yourself: he was offered one on Dec 14 and declined it for now.

## 2. Patch on a branch, push, never on `main`

- Clone `step1-native-engine`, create a branch off it, commit there, push that
  branch. Do not commit app code to `main`. Do not commit to
  `step1-native-engine` while a build of it is still being tested.
- One commit per thing that needs testing. Put what changed and why in the
  message; the commit is what we read back later.
- Push. The push starts the workflow; there is no separate trigger to fire.
- Pushing any branch starts a full APK build, a docs-only branch included. That
  is expected, not a mistake.

## 3. Wait for the run, then read the artifact

- A run takes about 8 to 10 minutes. Find the run whose head SHA is your commit,
  on the repo's Actions page.
- Green means all three: the conclusion is `success`, the "Run the test suite"
  step passed, and "Upload the APK" produced an artifact.
- Artifact: `sofey-debug-apk`, about 94 MB, built from
  `android/app/build/outputs/apk/debug/app-debug.apk`.
- The link to send is
  `https://github.com/<owner>/<repo>/actions/runs/<run_id>/artifacts/<artifact_id>`.
  The repo is private, so he must be signed in to GitHub to download it.

## 4. Verify before you send anything

Do not send a link until all four hold:

1. The run's head SHA equals your commit SHA.
2. The test step passed and you have the literal count, for example "Test Files
   14 passed, Tests 128 passed".
3. The artifact is there, with its size and sha256.
4. `git show --stat <sha>` is the change you meant to ship, and nothing else.

## 5. Send the link with the run number and what changed

Send: run number, commit, test count, artifact link, and one short line per
change in Egyptian Arabic, phrased so he can see what to look at on the phone.
Without the run number and the change list he cannot tell two APKs apart, and a
build he cannot identify is a build he cannot test.

## 6. Ask for one chat test and one call test

Ask for exactly these two, in the same message:

- Chat: send one message in Chat (he uses "Hi there"). It should answer. If a
  banner appears instead, he copies its exact text.
- Call: start a call, let her greet, say one sentence, let her answer, then
  interrupt her once. Report whether it transcribed, whether it answered, and
  whether the interrupt worked.

If the microphone message appears, ask him to say exactly when: at call start,
after her reply, or after he interrupted her. That timing is what tells the barge
probe apart from the listen turn holding the mic. Also worth having: the exact
banner text, whether it cleared on its own, the phone model and the build.

## Known traps

1. Chat template crash (Dec 15). Chat fails with "Cannot destructure property
   'minja' of 'this.model.chatTemplates' as it is undefined". The GGUFs do embed
   `tokenizer.chat_template`; the engine (`llama-cpp-pro` 0.2.4) throws because
   `this.model.chatTemplates` is undefined on the device, and it throws
   unconditionally, so passing an explicit template does not avoid it. The fix is
   code-side: `src/clara/lib/chatPrompt.ts` builds ChatML, Gemma or Llama 3
   prompts per model family and sends that family's stop tokens, and
   `offlineBrain.ts` falls back to it when the engine cannot render a template.
   `chatPrompt.test.ts` covers it in CI. Do not "fix" it by re-embedding
   templates into the GGUFs.

2. Doubled microphone error (Dec 15). The call screen printed our own sentence
   nested inside the provider's, so he read the same instruction twice with
   nested quotes. One sentence per error, passed through once, no nesting, and
   never send him into Google's app permissions from our banner
   (`OfflineVoiceCall.tsx`).

3. A held microphone treated as fatal (Dec 15). The recogniser's
   ERROR_INSUFFICIENT_PERMISSIONS (code 9) means the mic is busy at that instant
   as often as it means a real permission problem, so treating the first
   occurrence as fatal ended the call with a banner. Current behaviour:
   `listenOnce.ts` checks Sofey's own RECORD_AUDIO grant first and treats a
   refusal as mic-busy with a 400 ms re-check and one retry; `callLoop.ts` makes a
   held-mic refusal retryable with backoff instead of fatal.

## Do not

- Do not uninstall the app to install a build. Back up, then install over it.
- Do not push to `main`.
- Do not send an APK link without the run number and the change list.
- Do not call a build done because the workflow is green: the phone is the test.
