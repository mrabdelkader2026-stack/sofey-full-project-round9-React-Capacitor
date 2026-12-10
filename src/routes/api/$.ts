import { createFileRoute } from "@tanstack/react-router";
import { handleClaraApi } from "@/lib/clara-api.server";

// Every Clara /api/* call; each request is authenticated inside handleClaraApi.
const handle = ({ request, params }: { request: Request; params: { _splat?: string } }) =>
  handleClaraApi(request, params._splat ?? "");

export const Route = createFileRoute("/api/$")({
  server: { handlers: { GET: handle, POST: handle, PUT: handle, DELETE: handle, OPTIONS: handle } },
});
