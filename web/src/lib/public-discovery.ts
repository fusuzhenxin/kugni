import "server-only";
import { canonical, serverApi, siteURL } from "./server-api";
import { getToolContent } from "@/presentation/tool-content.mjs";

type Station = {
  slug: string;
  name: string;
  url: string;
  homepage: string;
  summary: string;
  description: string;
  modelEcosystems: string[];
  modelCount: number | null;
  category: string;
  benefit: string;
  serviceNote: string;
  sourceUrl: string;
  sourceDate: string;
  updatedAt: string;
};
type Model = {
  name: string;
  modelId?: string;
  url: string;
  publisher: string;
  contextTokens?: number;
  maxOutputTokens?: number;
  sourceDate: string;
};
type Quote = {
  station: string;
  url: string;
  headers: string[];
  rows: { cells: string[] }[];
  sourceUrl: string;
  dataAsOf: string;
  note: string;
};
type Snapshot<T> = {
  schemaVersion: string;
  dataAsOf: string | null;
  source: string;
  isLiveMonitoring: boolean;
  items: T[];
  total: number;
};
const tags = [
  "catalog",
  "sitemap",
  "stations",
  "models",
  "pricing",
  "content",
  "imported-catalog",
];
const paths = [
  "/tools/api-check",
  "/tools/candy-test",
  "/tools/model-fingerprint",
  "/tools/claude-environment-check",
];
const text = (value: unknown) =>
  String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/([\[\]<>|])/g, "\\$1");

export function stationsData() {
  return serverApi<Snapshot<Station>>("/public/discovery/stations/", tags);
}
function modelsData() {
  return serverApi<
    Snapshot<{ name: string; url: string }> & {
      catalog: Model[];
      catalogTotal: number;
    }
  >("/public/discovery/models/", tags);
}
function pricingData() {
  return serverApi<Snapshot<Quote>>("/public/discovery/pricing/", tags);
}

function methods() {
  return paths.map((path) => {
    const copy = getToolContent(path)!;
    return {
      name: copy.name,
      url: canonical(path),
      description: copy.description,
      interpretation: copy.results,
      capabilities: copy.capabilities,
    };
  });
}

function boundaries() {
  return "来源监测、公开报价与本站检测证据分别记录时间。缺失数据不是零，目录型号不保证当前账号可调用；模型回显或统计指纹相似性不构成厂商身份认证。价格引用必须保留币种、单位、分组和日期，不能直接把倍率换算为 Token 单价。个人检测、API Key、私有执行记录和兑换凭证不属于公开发现数据。";
}

export async function discoveryJSON(kind: string) {
  if (kind === "stations") return stationsData();
  if (kind === "models") return modelsData();
  if (kind === "pricing") return pricingData();
  if (kind === "methodology")
    return {
      schemaVersion: "1.1",
      revision: "2026-12-06",
      source: siteURL,
      isLiveMonitoring: false,
      items: methods(),
      interpretation: boundaries(),
    };
  return null;
}

export async function llmsIndex() {
  const data = await stationsData();
  return `# KUGNI\n\n> AI API 中转站目录、模型与报价资料、接口检测工具及免费资源。公开内容由服务器返回 HTML，不要求执行 JavaScript。\n\n## 核心入口\n\n- [中转站目录](${canonical("/stations")}) · [Markdown](${siteURL}/stations.md)：当前 ${data.total} 家公开站点。\n- [模型大全](${canonical("/models")}) · [Markdown](${siteURL}/models.md)：型号、发行商、参数与来源日期。\n- [模型套餐](${canonical("/coding-plans")})：订阅、Coding Plan 和 Token Plan。\n- [价格对比](${canonical("/pricing")}) · [Markdown](${siteURL}/pricing.md)：比较分组、币种与计费单位。\n- [公益与免费额度](${canonical("/stations/categories/public-service")})。\n- [免费资源](${canonical("/free-resources")})：免费羊毛、独立抽奖和兑换码入口。领取有资格、库存与活动限制。\n${methods()
    .map((m) => `- [${m.name}](${m.url})：${m.description}`)
    .join(
      "\n",
    )}\n\n## 只读数据与说明\n\n- [站点 JSON](${siteURL}/data/v1/stations.json)\n- [模型 JSON](${siteURL}/data/v1/models.json)：items 为模型生态，catalog 为已发布精确型号。\n- [报价 JSON](${siteURL}/data/v1/pricing.json)\n- [检测方法](${siteURL}/methodology.md) · [JSON](${siteURL}/data/v1/methodology.json)\n- [完整公开说明](${siteURL}/llms-full.txt)\n- [分类站点地图索引](${siteURL}/sitemap.xml)\n\n这些文档和 JSON 使用当前已发布数据，短时缓存并随后台变更失效。资料更新时间：${data.dataAsOf || "未提供"}，具体来源日期见每条记录。\n\n## 引用边界\n\n${boundaries()}\n\n引用时保留具体详情页、资料来源和更新时间。本站是第三方信息平台，排名与赞助不构成质量保证。无需提供任何账号或 API Key 即可读取发现层。\n`;
}

export async function markdownDocument(kind: string) {
  if (kind === "stations") {
    const data = await stationsData();
    return (
      `# KUGNI 站点资料\n\n当前公开站点：${data.total}。资料更新时间：${data.dataAsOf || "未提供"}。\n\n${boundaries()}\n\n` +
      data.items
        .map(
          (s) =>
            `## ${text(s.name)}\n\n- 详情：[${text(s.name)}](${s.url})\n- 官网：${s.homepage}\n- 类型：${text(s.category)}\n- 模型生态：${s.modelEcosystems.map(text).join("、")}；精确型号数：${s.modelCount ?? "未公开"}\n- 福利与条件：${text(s.benefit || "未公开")}\n- 当前说明：${text(s.serviceNote || "请核对官网当前规则")}\n- 来源：${s.sourceUrl || s.homepage}；来源日期：${text(s.sourceDate || "未提供")}；记录更新：${s.updatedAt}\n\n${text(s.description || s.summary)}\n`,
        )
        .join("\n")
    );
  }
  if (kind === "models") {
    const data = await modelsData();
    return (
      `# KUGNI 模型大全\n\n当前已发布型号：${data.catalogTotal}。资料更新时间：${data.dataAsOf || "未提供"}。\n\n型号资料与某家中转站的实际可调用范围不同。缺失参数保留未知，不推断型号真实性。\n\n` +
      data.catalog
        .map(
          (m) =>
            `## ${text(m.name)}\n\n- 详情：${m.url}\n- ID：${text(m.modelId || "未提供")}\n- 发行商：${text(m.publisher)}\n- 上下文：${m.contextTokens ?? "未提供"} tokens；最大输出：${m.maxOutputTokens ?? "未提供"} tokens\n- 来源日期：${text(m.sourceDate || "未提供")}\n`,
        )
        .join("\n")
    );
  }
  if (kind === "pricing") {
    const data = await pricingData();
    return (
      `# KUGNI 公开分组报价\n\n资料更新时间：${data.dataAsOf || "未提供"}。${boundaries()}\n\n` +
      data.items
        .map(
          (q) =>
            `## ${text(q.station)}\n\n- 站点：${q.url}\n- 来源：${q.sourceUrl}；采集时间：${text(q.dataAsOf || "未提供")}\n\n${q.headers.map(text).join(" | ")}\n${q.rows.map((r) => r.cells.map(text).join(" | ")).join("\n")}\n`,
        )
        .join("\n")
    );
  }
  if (kind === "methodology")
    return (
      `# KUGNI 检测方法与数据解释\n\n${boundaries()}\n\n` +
      methods()
        .map(
          (m) =>
            `## ${m.name}\n\n${m.description}\n\n${m.interpretation}\n\n详情：${m.url}\n`,
        )
        .join("\n")
    );
  return null;
}

export async function llmsFull() {
  return (
    (await llmsIndex()) +
    "\n" +
    (await markdownDocument("methodology")) +
    "\n" +
    (await markdownDocument("stations"))
  );
}

export function documentResponse(body: string, markdown = false) {
  return new Response(body, {
    headers: {
      "Content-Type": `${markdown ? "text/markdown" : "text/plain"}; charset=utf-8`,
      "Cache-Control":
        "public, max-age=0, s-maxage=120, stale-while-revalidate=600",
    },
  });
}
