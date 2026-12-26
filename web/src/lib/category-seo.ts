type Copy = { title: string; description: string; keywords: string[] };

// Search titles describe each category; the directory uses its own compact heading.
export const categorySEO: Record<string, Copy & { english: Copy }> = {
  "public-service": {
    title: "公益 API 中转站导航：支持模型、免费额度与接入方式",
    description:
      "查找公开标注公益服务的 AI API 中转站，了解支持模型、免费额度和接入方式，结合站点资料、公开报价与检测记录选择服务。使用前请核对站方最新的配额、限流和服务期限，公益服务不等于无限或长期免费。",
    keywords: [
      "公益API中转站",
      "公益AI API",
      "免费API额度",
      "模型接入",
      "API中转站导航",
    ],
    english: {
      title: "Public-Service API Relays: Models, Free Quotas and Access",
      description:
        "Explore AI API relays labeled as public-service providers. Review supported models, published free quotas, access details and test records. Check current provider limits and terms; public-service access does not imply unlimited or permanent free use.",
      keywords: [
        "public-service AI API",
        "API relays",
        "free API quotas",
        "model access",
      ],
    },
  },
  enterprise: {
    title: "企业 API 中转站导航：模型覆盖、公开报价与服务政策",
    description:
      "浏览公开资料中面向企业使用的 AI API 中转站，比较模型覆盖、公开报价、支付方式与开票政策，并查看接入资料和已公开的检测记录。分类沿用来源标签，实际稳定性、支持范围及服务承诺请向站方核实。",
    keywords: [
      "企业API中转站",
      "企业AI API",
      "模型覆盖",
      "API报价",
      "中转站服务政策",
    ],
    english: {
      title: "Enterprise API Relays: Models, Pricing and Service Terms",
      description:
        "Compare AI API relays described as serving business users, including model coverage, published prices, payments and invoicing policies. Review access information and public test records. Category labels do not certify reliability or provider commitments.",
      keywords: [
        "enterprise AI API",
        "API relay pricing",
        "model coverage",
        "API service terms",
      ],
    },
  },
  "newly-listed": {
    title: "新上榜 API 中转站导航：站点资料、模型支持与公开报价",
    description:
      "发现公开来源标注为新站上榜的 AI API 服务商，查看站点介绍、支持模型、公开报价、支付方式与接入资料，结合公告和公开测试记录进一步了解服务。标签来自资料快照，不代表今日新增或本站质量认证。",
    keywords: [
      "新上榜API中转站",
      "新站上榜",
      "AI API服务商",
      "模型支持",
      "中转站公开报价",
    ],
    english: {
      title: "Newly Listed AI API Relays: Models, Prices and Access",
      description:
        "Discover AI API providers labeled as newly listed by public sources. Explore provider details, models, published prices, payments and access information. Snapshot labels do not mean a provider was added today or that its quality has been certified.",
      keywords: [
        "newly listed API relays",
        "AI API providers",
        "supported models",
        "published API prices",
      ],
    },
  },
  "signup-bonus": {
    title: "新用户赠额 API 中转站：试用额度、领取条件与模型支持",
    description:
      "寻找公开资料中提供新用户赠额的 AI API 中转站，了解试用额度、领取条件、支持模型和充值政策，结合站点详情及接入资料核对使用范围。赠额、适用分组和活动期限可能调整，请以站方当前公告为准。",
    keywords: [
      "新用户赠额API",
      "API试用额度",
      "中转站注册赠额",
      "AI API免费试用",
      "模型支持",
    ],
    english: {
      title: "AI API Signup Bonuses: Trial Credits and Model Support",
      description:
        "Find AI API relays advertising signup bonuses. Review published trial credits, eligibility, supported models and recharge policies. Credits, eligible groups and offer periods can change; confirm the current terms with each provider before signing up.",
      keywords: [
        "AI API signup bonus",
        "API trial credits",
        "provider eligibility",
        "supported models",
      ],
    },
  },
};
