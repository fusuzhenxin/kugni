import "server-only";
import { cache } from "react";
import { getPublicPayload, type PublicCommon } from "./public-data";
import { editorial } from "./editorial";
import { createPresentation } from "@/presentation/render.mjs";
import { createLocalizer } from "@/presentation/localization.mjs";
import type { Station } from "./types";
import { importedCatalogMeta } from "@/presentation/templates/imported-catalog.mjs";
import { getToolContent } from "@/presentation/tool-content.mjs";
import { categorySEO } from "./category-seo";
import { resourcePages } from "@/presentation/free-resource-content.mjs";

export const privatePublicPath = (path: string) =>
  /^\/(account|auth|compare)(\/|$)/.test(path) ||
  /^\/tools\/(history|.*reports?|api-check\/executions)(\/|$)/.test(path);
export const getPublicSEO = cache(
  async (path: string, shared?: PublicCommon) => {
    const payload = await getPublicPayload(path, "zh-CN", shared);
    const { catalog, content } = payload;
    const tool = getToolContent(path);
    const englishTool = getToolContent(path, "en");
    const categoryCopy = path.startsWith("/stations/categories/")
      ? categorySEO[path.split("/").at(-1)!]
      : undefined;
    const resource = resourcePages[path as keyof typeof resourcePages];
    const defaultCopy =
      tool ||
      categoryCopy ||
      (resource
        ? {
            title: resource.title,
            description: resource.description,
            keywords: [resource.name, "AI免费资源", "免费额度", "免费API"],
          }
        : undefined);
    const englishDefaultCopy =
      englishTool ||
      categoryCopy?.english ||
      (resource
        ? {
            title: resource.englishTitle,
            description: resource.englishDescription,
            keywords: [
              resource.englishName,
              "free AI resources",
              "free AI credits",
            ],
          }
        : undefined);
    const imported = importedCatalogMeta(payload);
    if (imported) {
      const preview = createPresentation({ ...payload, locale: "en" });
      const missing = preview.missingTranslations;
      return {
        title: imported.title,
        description: imported.description.slice(0, 180),
        keywords: [
          imported.item?.modelId || imported.item?.name || imported.title,
          "AI模型",
          "模型套餐",
          "参数与价格",
        ],
        english: {
          title: imported.englishTitle,
          description: imported.englishDescription.slice(0, 320),
          keywords: ["AI models", "model specifications", "AI subscriptions"],
        },
        allowIndex: true,
        englishReady:
          missing.length === 0 &&
          !!preview.main &&
          !!imported.englishDescription &&
          !/[\u3400-\u9fff]/.test(
            imported.englishTitle + imported.englishDescription,
          ),
        missing,
      };
    }
    let title = "",
      description = "",
      keywords: string[] = [],
      allowIndex = !privatePublicPath(path);
    if (content.article) {
      title=String(content.article.seoTitle || content.article.name);
      description=String(content.article.seoDescription || content.article.summary || '');
      keywords=['API中转站','模型检测',String(content.article.type||'使用指南')];
    } else if (path === '/articles') {
      title='AI API 使用指南与模型评测教程';
      description='阅读 KUGNI 原创指南，了解 API 接入、模型指纹、糖果测试、Claude 环境检测、价格与缓存计费，以及渠道状态与实测的区别。';
      keywords=['API使用指南','模型评测教程','中转站检测'];
    } else if (/^\/stations\/[^/]+$/.test(path)) {
      const station = payload.stations.find(
        (s) => s.slug === path.split("/").at(-1),
      ) as Station;
      title = String(
        station.seoTitle || station.name + " · 模型、价格与服务资料",
      );
      description = String(station.seoDescription || station.summary);
      keywords = [station.name, "API中转站", ...station.models];
    } else if (path.startsWith("/stations/categories/")) {
      const category = catalog.categories.find(
        (c) => c.slug === path.split("/").at(-1),
      )!;
      title = String(
        content.seo?.title ||
          categoryCopy?.title ||
          category.title ||
          category.name,
      );
      description = String(
        content.seo?.description ||
          categoryCopy?.description ||
          category.description ||
          "",
      );
      keywords = content.seo?.keywords
        ? String(content.seo.keywords)
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : categoryCopy?.keywords || [category.name, "API中转站"];
      allowIndex &&= content.seo?.index !== "否";
    } else if (/^\/models\/[^/]+$/.test(path)) {
      const model = catalog.models.find(
        (m) => m.slug === path.split("/").at(-1),
      )!;
      title = model.name + " 模型生态与服务商";
      description = String(
        model.summary || "核对模型生态、公开资料与服务商支持范围。",
      );
    } else {
      title = String(
        content.seo?.title ||
          editorial[path]?.title ||
          defaultCopy?.title ||
          content.page?.title ||
          (path === "/models" ? "模型资料库" : "KUGNI 服务发现"),
      );
      description = String(
        content.seo?.description ||
          editorial[path]?.description ||
          defaultCopy?.description ||
          content.page?.description ||
          "发现 AI API 服务商，核对公开报价和模型支持。",
      );
      keywords = content.seo?.keywords
        ? String(content.seo.keywords)
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : defaultCopy?.keywords || content.page?.keywords || [];
      allowIndex &&= content.seo?.index !== "否";
    }
    if (privatePublicPath(path))
      title = path.includes("points")
        ? "积分中心"
        : path.includes("report") || path.includes("/executions/")
          ? "检测报告"
          : path.startsWith("/auth")
            ? "账户登录与注册"
            : "个人中心";
    const en = createLocalizer(
      "en",
      payload.translations,
      payload.pendingTranslations,
    );
    const english = {
      title:
        defaultCopy && title === defaultCopy.title
          ? englishDefaultCopy!.title
          : en.text(title, true),
      description: (defaultCopy && description === defaultCopy.description
        ? englishDefaultCopy!.description
        : en.text(description, true)
      ).slice(0, 320),
      keywords:
        defaultCopy && !content.seo?.keywords
          ? englishDefaultCopy!.keywords
          : keywords.map((word) => en.text(word, true)),
    };
    const preview = createPresentation({ ...payload, locale: "en" });
    if (payload.lottery?.current) {
      const round = payload.lottery.current;
      [round.name, round.description, round.prizeName, round.prizeValue]
        .filter(Boolean)
        .forEach((value) => en.text(value, true));
    }
    const missing = [
      ...new Set([...preview.missingTranslations, ...en.missing]),
    ];
    return {
      title,
      description: description.slice(0, 180),
      keywords,
      english,
      allowIndex,
      englishReady: missing.length === 0 && !!preview.main,
      missing,
    };
  },
);
