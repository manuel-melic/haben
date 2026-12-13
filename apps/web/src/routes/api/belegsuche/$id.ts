import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SUCHE_HOECHSTENS } from "../../../lib/belegseiten.ts";
import { lesend } from "../../../server/lese-route.ts";
import { belegSuche } from "../../../server/modules/belege/index.ts";

const KOPF = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
};

const antwort = (status: number, text: string) => new Response(text, { status, headers: { ...KOPF, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * Wo ein Text im PDF eines Belegs steht, für die Suche in der Vorschau: /api/belegsuche/<id>?q=<text>. Die Antwort ist
 * `{ hits, truncated }` aus `reader.search`, die Lagen in Punkt. Der Suchtext kann Inhalt des Belegs sein: Er bleibt aus
 * Cache und Log heraus.
 */
export const Route = createFileRoute("/api/belegsuche/$id")({
  server: {
    handlers: {
      GET: lesend<"id">(async ({ request, params }, user) => {
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return antwort(404, "Nicht gefunden");
        const text = new URL(request.url).searchParams.get("q");
        if (text === null || text.length > SUCHE_HOECHSTENS) return antwort(400, `Suchtext mit höchstens ${SUCHE_HOECHSTENS} Zeichen erwartet`);
        const fund = await belegSuche(user.id, id.data, text);
        if (fund === "ausgelastet") return antwort(429, "Vorschau ausgelastet");
        if (!fund) return antwort(404, "Nicht gefunden");
        return Response.json(fund, { headers: KOPF });
      }),
    },
  },
});
