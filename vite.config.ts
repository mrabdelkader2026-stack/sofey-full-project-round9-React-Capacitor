// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Version label shown at the bottom of Settings: read from the Android build file
// (so it cannot drift) plus a short hash of every file under src/ to trace an APK to its source.
function sofeyBuildInfo() {
  let versionName = "?";
  let versionCode = "?";
  try {
    const g = readFileSync("android/app/build.gradle", "utf8");
    versionName = /versionName\s+"([^"]+)"/.exec(g)?.[1] ?? "?";
    versionCode = /versionCode\s+(\d+)/.exec(g)?.[1] ?? "?";
  } catch {
    // keep "?"
  }
  const h = createHash("sha1");
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const f = join(dir, name);
      if (statSync(f).isDirectory()) walk(f);
      else h.update(name).update(readFileSync(f));
    }
  };
  try { walk("src"); } catch { /* ignore */ }
  return { versionName, versionCode, id: h.digest("hex").slice(0, 7) };
}
const info = sofeyBuildInfo();

export default defineConfig({
  vite: {
    define: {
      __SOFEY_VERSION__: JSON.stringify(info.versionName),
      __SOFEY_CODE__: JSON.stringify(info.versionCode),
      __SOFEY_BUILD__: JSON.stringify(info.id),
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    server: { entry: "server" },
    // Capacitor loads a local static web app and requires index.html.
    // Generate the TanStack Start SPA shell at the Capacitor web root.
    spa: {
      enabled: true,
      prerender: { outputPath: "/index.html" },
    },
  },
});
