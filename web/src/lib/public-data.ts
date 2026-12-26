import { modelBrand } from "@/presentation/model-catalog.mjs";
import "server-only";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { serverApi, ApiError } from "./server-api";
import type {
  Catalog,
  Content,
  Entity,
  ListResult,
  Station,
  PricingData,
} from "./types";
import type { PublicPayload } from "@/components/public-controller";
import { localePath } from "@/presentation/localization.mjs";
import { compactPublicPayload } from "./public-payload";

const common = cache(async (fullPricing: boolean) => {
  const [catalog, listing, pricing, reports, plans, localization] =
    await Promise.all([
      serverApi<Catalog>("/public/catalog/", [
        "catalog",
        "stations",
        "models",
        "content",
      ]),
      serverApi<ListResult<Station>>("/public/stations/?page_size=100", [
        "stations",
      ]),
      serverApi<PricingData>(
        "/public/pricing/" + (fullPricing ? "?catalog=true" : "?summary=true"),
        ["pricing", "stations"],
      ),
      serverApi<{ items: Entity[] }>("/public/reports/", ["stations"], 60),
      serverApi<{ items: Entity[] }>("/public/coding-plans/", ["pricing"]),
      // Translation availability must never block Chinese publishing or rendering.
      serverApi<{
        dictionary: Record<string, string>;
        pendingSources: string[];
        interfaceSources?: string[];
      }>("/public/localization/", ["translations", "catalog"]).catch(() => ({
        dictionary: {},
        pendingSources: [],
      })),
    ]);
  return {
    catalog,
    stations: listing.items,
    pricing,
    reports: reports.items,
    plans: plans.items,
    translations: localization.dictionary,
    pendingTranslations: localization.pendingSources,
    interfaceSources:
      "interfaceSources" in localization
        ? localization.interfaceSources
        : undefined,
  };
});

export const getPublicCommon = common;
export type PublicCommon = Awaited<ReturnType<typeof common>>;

export const getPublicPayload = cache(
  async (
    path: string,
    locale = "zh-CN",
    shared?: PublicCommon,
    requestedModel?: string,
    requestedPage?: string,
  ): Promise<PublicPayload> => {
    if (path === "/benefits")
      permanentRedirect(localePath("/free-resources/", locale));
    try {
      const { interfaceSources, ...base } =
        shared ||
        (await common(path === "/pricing" || /^\/models\/[^/]+$/.test(path)));
      const series = base.catalog.models.find(m => m.slug === path.slice("/models/".length));
      const family = series ? modelBrand(String(series.slug || ""), String(series.vendor || ""))?.key : undefined;
      const importedModels =
        path === "/models" || path.startsWith("/models/")
          ? await serverApi<{
              items: Entity[];
              total: number;
              updatedAt: string;
            }>(
              "/public/model-directory/" +
                (path.startsWith("/models/")
                  ? family ? "?family=" + encodeURIComponent(family) : "?slug=" + encodeURIComponent(path.slice("/models/".length))
                  : ""),
              ["imported-catalog"],
            )
          : undefined;
      const importedPackages =
        path === "/coding-plans" || path.startsWith("/coding-plans/")
          ? await serverApi<{
              items: Entity[];
              total: number;
              updatedAt: string;
            }>(
              "/public/model-packages/" +
                (path.startsWith("/coding-plans/")
                  ? "?slug=" +
                    encodeURIComponent(path.slice("/coding-plans/".length))
                  : ""),
              ["imported-catalog"],
            )
          : undefined;
      let pricing = base.pricing;
      const exactModel = importedModels?.items.find((m) => m.slug === path.slice('/models/'.length));
      if (path === '/pricing' || exactModel) {
        const model = path === '/pricing' ? requestedModel || '' : String(exactModel!.modelId || '');
        pricing = await serverApi<PricingData>('/public/pricing/?model=' + encodeURIComponent(model), ['pricing', 'stations', 'models']);
      }
      const resourceKind =
        path === "/free-resources/giveaways"
          ? "giveaways"
          : path === "/free-resources/redeem-codes"
            ? "redeem-codes"
            : "deals";
      const freeResources =
        path === "/free-resources" || path === "/free-resources/redeem-codes"
          ? await serverApi<{
              kind: string;
              items: Entity[];
              total: number;
              updatedAt: string | null;
            }>("/public/free-resources/?kind=" + resourceKind, [
              "free-resources",
              "content",
            ])
          : undefined;
      const lottery =
        path === "/free-resources/giveaways"
          ? await serverApi<import("@/components/lottery-page").LotteryData>(
              "/public/lottery/",
              ["free-resources"],
            )
          : undefined;
      let stations = base.stations;
      const content = await serverApi<Content>(
        "/public/content/?path=" + encodeURIComponent(path),
        ["content"],
      );
      const articles = path === '/articles' ? await serverApi<{items:Entity[];total:number;page:number;pageSize:number}>('/public/articles/?page='+encodeURIComponent(/^\d+$/.test(requestedPage||'')?requestedPage!:'1'),['content']) : undefined;
      if (/^\/stations\/[^/]+$/.test(path)) {
        const station = await serverApi<Station & { redirect?: string }>(
          "/public/stations/" + path.split("/").at(-1) + "/",
          ["stations", "station:" + path.split("/").at(-1)],
        );
        if (station.redirect)
          permanentRedirect(localePath(station.redirect, locale));
        stations = stations.map((s) => (s.id === station.id ? station : s));
        if (!stations.some((s) => s.id === station.id)) stations.push(station);
      }
      if (
        path.startsWith("/stations/categories/") &&
        !base.catalog.categories.some((c) => c.slug === path.split("/").at(-1))
      )
        notFound();
      if (
        /^\/models\/[^/]+$/.test(path) &&
        !base.catalog.models.some((c) => c.slug === path.split("/").at(-1)) &&
        !importedModels?.items.some((c) => c.slug === path.split("/").at(-1))
      )
        notFound();
      if (
        path.startsWith("/coding-plans/") &&
        !importedPackages?.items.some(
          (c) => c.slug === path.slice("/coding-plans/".length),
        )
      )
        notFound();
      const extra = [
        "/auth/login",
        "/auth/register",
        "/auth/password-reset",
        "/auth/password-reset/confirm",
        "/account",
        "/account/settings",
        "/account/points",
        "/account/invitations",
        "/account/submissions",
        "/account/favorites",
        "/compare/stations",
        "/tools/history",
      ];
      if (
        !base.catalog.routes.some((r) => r.path === path) &&
        !extra.includes(path) &&
        !/^\/stations\/[^/]+$/.test(path) &&
        !/^\/stations\/categories\/[^/]+$/.test(path) &&
        !/^\/models\/[^/]+$/.test(path) &&
        !/^\/coding-plans\/[^/]+\/[^/]+$/.test(path) &&
        !/^\/tools\/api-check\/reports\/[^/]+$/.test(path) &&
        !/^\/tools\/api-check\/executions\/[^/]+$/.test(path) &&
        !content.article
      )
        notFound();
      if (/^\/(admin|publisher|en)(\/|$)/.test(path)) notFound();
      return compactPublicPayload(
        {
          ...base,
          pricing,
          path,
          locale,
          query: "",
          stations,
          content,
          articles,
          importedModels,
          importedPackages,
          freeResources,
          lottery,
        },
        interfaceSources,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }
  },
);
