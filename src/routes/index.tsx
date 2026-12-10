import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-500.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@/clara/clara.css";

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
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <SofeyApp />
    </Suspense>
  );
}
