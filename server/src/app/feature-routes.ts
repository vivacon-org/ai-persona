import type { Hono } from "hono";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { FEATURES } from "./feature-catalog";
import type { FeatureView } from "./feature-view";
import type { Integrations } from "./integrations";

export type FeatureRoutesDeps = {
  integrations: Pick<Integrations, "features" | "plugins">;
  setFeatureChoice(feature: string, choice: Readonly<Record<string, boolean>>): Promise<void>;
};

function providersOf(data: JsonObject): { providers: string[] | null } {
  const providers: JsonValue | undefined = data.providers;
  if (providers === null) return { providers };
  if (!Array.isArray(providers) || !providers.every((id): id is string => typeof id === "string"))
    throw new DomainError("providers must be a list of ids, or null for automatic");
  return { providers };
}

/** Which provider does each part of the app's work: GET lists them, PUT saves the customer's choice. */
export function featureRoutes(app: Hono, { integrations, setFeatureChoice }: FeatureRoutesDeps): void {
  app.get("/api/features", async (ctx) => {
    const views: FeatureView[] = await integrations.features();
    return ctx.json(views);
  });

  app.put("/api/features/:id", jsonBody(providersOf), async (ctx) => {
    const feature = FEATURES.find(({ id }) => id === ctx.req.param("id"));
    if (!feature) throw new DomainError("Unknown feature", "not_found");
    const { providers } = ctx.req.valid("json");
    const known: string[] = integrations.plugins
      .filter(({ manifest }) => manifest.capabilities.includes(feature.id))
      .map(({ manifest }) => manifest.id);
    if (providers?.some((id) => !known.includes(id))) throw new DomainError("This provider cannot do that");
    if (providers && !providers.length) throw new DomainError("Keep at least one provider");
    if (feature.mode === "one" && providers && providers.length > 1) throw new DomainError("Choose one provider");
    const choice: [string, boolean][] = !providers
      ? []
      : feature.mode === "one"
        ? providers.map((id) => [id, true])
        : known.filter((id) => !providers.includes(id)).map((id) => [id, false]);
    await setFeatureChoice(feature.id, Object.fromEntries(choice));
    return ctx.json({ ok: true });
  });
}
