# ops

Working procedures for anyone doing Sofey work in this repo, human or agent.

This folder holds how-to, not app code. App code lives in `src/`, `android/` and
`.github/workflows/`. Nothing here is imported, built or shipped in the APK.

- `bootstrap.sh` - sets up the Python and Node tooling on a fresh Linux box.
- `procedures/` - one file per recurring job, written so it can be followed
  without asking anyone. Start with `procedures/sofey-build.md`.

Who it is for: the build agents that cut and ship APKs from this repo, and
Sameh's assistant, so a build is done the same way every time. Written in
English, kept short, and updated when a step changes or a new trap is hit.
