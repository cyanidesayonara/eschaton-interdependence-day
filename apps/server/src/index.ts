// apps/server/src/index.ts

import { routePartykitRequest } from "partyserver";
export { EschatonRoom } from "./EschatonRoom";

export interface Env extends Record<string, unknown> {
  EschatonRoom: DurableObjectNamespace;
}

const ALLOWED_ORIGINS: readonly RegExp[] = [
  /^https:\/\/.*\.itch\.zone$/,
  /^https:\/\/[a-z0-9-]+\.github\.io$/,
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const isAllowed =
      origin === "" || ALLOWED_ORIGINS.some((pattern) => pattern.test(origin));

    if (!isAllowed) {
      return new Response("Origin not allowed", { status: 403 });
    }

    const partyResponse = await routePartykitRequest(request, env);
    if (partyResponse) {
      return partyResponse;
    }

    return new Response("ESCHATON: Interdependence Day — PartyServer Online", {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
};
