import { PublicSite } from "./public-controller";
import { JsonLD } from "./public-pages";
import { getPublicPayload } from "@/lib/public-data";
import { canonical } from "@/lib/server-api";
import { createLocalizer, localePath } from "@/presentation/localization.mjs";
import { importedCatalogMeta } from "@/presentation/templates/imported-catalog.mjs";
import { getToolContent } from "@/presentation/tool-content.mjs";
import { resourcePages } from "@/presentation/free-resource-content.mjs";

export async function RestoredPublicPage({
  path,
  query,
  locale = "zh-CN",
}: {
  path: string;
  query: Record<string, string | string[] | undefined>;
  locale?: string;
}) {
  const payload = await getPublicPayload(path, locale, undefined, typeof query.model === 'string' ? query.model : undefined, typeof query.page === 'string' ? query.page : undefined);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (typeof value === "string") params.set(key, value);
  const t = createLocalizer(locale, payload.translations).text;
  const imported = importedCatalogMeta(payload);
  const tool = getToolContent(path, locale);
  const resource = resourcePages[path as keyof typeof resourcePages];
  const category = payload.catalog.categories.find(
    (item) => path === `/stations/categories/${item.slug}`,
  );
  const article=payload.content.article;
  return (
    <>
      <PublicSite payload={{ ...payload, query: params.toString() }} />
      <JsonLD
        data={{
          "@context": "https://schema.org",
          "@type":
            article ? 'Article' : imported?.kind === "model"
              ? "SoftwareApplication"
              : imported?.kind === "product"
                ? "Product"
                : path === "/"
                  ? "WebSite"
                  : imported
                    ? "CollectionPage"
                    : "WebPage",
          name: article ? t(article.name) : resource
            ? locale === "en"
              ? resource.englishName
              : resource.name
            : tool
              ? tool.name
              : category
                ? t(String(category.title || category.name))
                : imported
                  ? locale === "en"
                    ? imported.englishTitle
                    : imported.title
                  : t(payload.content.page?.title || "KUGNI"),
          ...(resource
            ? {
                description:
                  locale === "en"
                    ? resource.englishDescription
                    : resource.description,
              }
            : tool
              ? { description: tool.description }
              : category
                ? { description: t(String(category.description || "")) }
                : imported
                  ? {
                      description:
                        locale === "en"
                          ? imported.englishDescription
                          : imported.description,
                    }
                  : {}),
          ...(imported?.kind === "model"
            ? {
                applicationCategory: "AI model",
                operatingSystem: "Cloud API",
                identifier: imported.item.modelId,
              }
            : {}),
          inLanguage: locale,
          ...(article ? {headline:t(article.name),description:t(String(article.summary||'')),datePublished:article.published||article.created,dateModified:article.updated,author:{'@type':'Organization',name:t(String(article.author||'KUGNI 编辑部'))},publisher:{'@type':'Organization',name:'KUGNI'},...(article.cover?{image:article.cover}:{}),mainEntityOfPage:canonical(localePath(path,locale))} : {}),
          url: canonical(localePath(path, locale)),
        }}
      />
      {tool && (
        <JsonLD
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            inLanguage: locale,
            url: canonical(localePath(path, locale)),
            mainEntity: tool.faq.map(([question, answer]) => ({
              "@type": "Question",
              name: question,
              acceptedAnswer: { "@type": "Answer", text: answer },
            })),
          }}
        />
      )}
    </>
  );
}
