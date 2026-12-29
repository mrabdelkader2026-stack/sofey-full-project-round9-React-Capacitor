import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@/clara/clara.css";
import { SofeyBootFallback, SofeyErrorBoundary } from "@/clara/components/BootGate";

// Font weights trimmed to what the UI uses (Inter 400/500/600, Jakarta
// display 600/700, Plex Arabic 400/600); fontsource ships font-display: swap.
// Sofey is a device app (microphone, on-device model, local storage), so it renders in the browser only.
const SofeyApp = lazy(() => import("@/clara/App"));

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sofey — Your AI Companion" },
      { name: "description", content: "Sofey is an offline-first virtual companion with a natural voice, long-term memory and personal-assistant capabilities." },
      { property: "og:title", content: "Sofey — Your AI Companion" },
      { property: "og:description", content: "Sofey is an offline-first virtual companion with a natural voice, long-term memory and personal-assistant capabilities." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  // Boot safety: a failed lazy chunk or a render crash shows the branded
  // Sofey error screen with Retry, never a silent empty page.
  return (
    <SofeyErrorBoundary>
      <Suspense fallback={<SofeyBootFallback />}>
        <SofeyApp />
      </Suspense>
    </SofeyErrorBoundary>
  );
}
