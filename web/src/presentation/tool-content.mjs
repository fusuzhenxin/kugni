// Shared by server metadata, visible guides and FAQ structured data.
// Keep claims tied to the actual tests; statistical similarity is not identity verification.
import { claudeEnvironmentContent } from "./claude-environment-content.mjs";
const tools = {
  "/tools/claude-environment-check": claudeEnvironmentContent,
  "/tools/api-check": {
    "zh-CN": {
      name: "中转站检测",
      title: "AI API 中转站检测：接口兼容性、延迟与流式测试",
      description:
        "使用 KUGNI 检测 AI API 中转站的接口兼容性、响应延迟、首字响应和流式输出速度。完整检测包含 14 项检查，提供请求证据、异常说明与检测报告，并说明测试步骤和结果边界。",
      keywords: [
        "中转站检测",
        "API检测",
        "AI API测试",
        "接口兼容性",
        "首字响应时间",
        "流式输出速度",
      ],
      intro:
        "检测 AI API 中转站的接口兼容性、响应延迟与流式表现，逐项查看请求证据和异常原因。",
      heading: "中转站检测，先看接口是否适合你的应用",
      overview:
        "接入 GPT、Claude、Gemini 等模型前，可以先用中转站检测核对接口能否正常请求，再根据项目检查响应格式、指令执行与流式表现。检测结果对应本次所选模型、凭证和网络条件，不能代替长期稳定性记录。",
      capabilities: [
        [
          "兼容性与功能",
          "完整中转站检测包含 14 项检查，覆盖协议识别、响应结构、模型回显与一致性、流式响应、输出控制、上下文记忆、系统指令、工具调用、多模态、推理参数、用量审计、缓存与重放、长上下文真实性。",
        ],
        [
          "延迟与流式性能",
          "可单独选择基础可用性、延迟与成功率或流式性能项目，查看适用的请求耗时、首字响应时间和输出速度；未测得的数据不会按零值处理。",
        ],
        [
          "证据与异常",
          "报告保留逐项判定和响应证据，区分通过、异常、不支持及跳过等情况。长文检查使用约 4700 字样本，不能据此验证百万级上下文。",
        ],
      ],
      steps: [
        "填写服务商提供的 API 基础地址和专用测试 Key，核对余额、分组及调用权限。",
        "获取或输入具体模型 ID，选择检测项目；系统根据所选模型自动匹配接口。",
        "开始后进入执行结果页查看进度，完成后阅读逐项证据，并在检测历史中查看记录。",
      ],
      results:
        "先确认连通性和错误原因，再查看各项证据与性能指标。模型回显仅说明接口返回的名称；通过接口检测不等于模型身份真实，也不保证未来每次请求都成功。需要进一步对照模型行为时，可结合糖果测试和模型指纹测试。",
      faq: [
        [
          "中转站检测和模型检测有什么区别？",
          "中转站检测主要检查接口兼容性、功能和请求表现；糖果测试观察固定逻辑题的作答情况；模型指纹测试比较数字样本特征。三者的结论范围不同，不能只凭某一项认定服务商或模型的整体质量。",
        ],
        [
          "完整检测 14 项就是调用 14 次吗？",
          "不是。检查项目与请求次数不是同一概念，部分检查会复用响应，也可能因不支持、跳过或失败而改变实际请求次数。真实调用可能消耗服务商额度，请先使用受限额的测试 Key。",
        ],
        [
          "为什么可以获取模型，但实际调用失败？",
          "模型列表和实际调用可能使用不同权限，还可能受余额、分组、地区、协议路径或限流影响。请结合状态码与脱敏错误证据，核对服务商控制台中的权限和账单。",
        ],
        [
          "API Key 和检测报告会公开吗？",
          "本页提交的临时检测凭证经加密后供任务执行，完成或取消后清除。个人检测记录按账户权限查看，公开报告与分享链接按现有审核和分享规则处理；分享前请确认报告内容。",
        ],
      ],
    },
    en: {
      name: "API Testing",
      title: "AI API Relay Testing: Compatibility, Latency and Streaming",
      description:
        "Test AI API relay compatibility, latency, time to first token and streaming speed with KUGNI. Explore 14 checks, request evidence, troubleshooting, test steps and report limitations.",
      keywords: [
        "AI API testing",
        "API relay test",
        "API compatibility",
        "time to first token",
        "streaming speed",
      ],
      intro:
        "Check AI API relay compatibility, response latency and streaming behavior, with request evidence and explanations of errors.",
      heading: "Check whether an API relay fits your application",
      overview:
        "Before connecting to GPT, Claude, Gemini or another model, check that the endpoint accepts requests, then examine response formats, instruction handling and streaming. Results describe the selected model, credential and network conditions for this run; they do not replace long-term reliability records.",
      capabilities: [
        [
          "Compatibility and features",
          "The full suite has 14 checks: protocol detection, response structure, model echo and consistency, streaming, output control, conversation memory, system instructions, tool calls, multimodal input, reasoning parameters, usage auditing, caching and replay, and long-context behavior.",
        ],
        [
          "Latency and streaming",
          "Choose basic availability, latency and success rate, or streaming performance separately. Review request duration, time to first token and output speed where applicable; missing measurements are not treated as zero.",
        ],
        [
          "Evidence and exceptions",
          "Reports retain individual findings and response evidence, distinguishing passes, issues, unsupported features and skipped checks. The long-text check uses roughly 4,700 Chinese characters; it cannot validate a million-token context window.",
        ],
      ],
      steps: [
        "Enter the provider's API base URL and a dedicated test Key. Check balance, group access and model permissions.",
        "Fetch or enter the exact model ID and choose a test. The interface is matched automatically to the selected model.",
        "Start the run to open its execution page, follow progress and read the evidence. Revisit saved runs in test history.",
      ],
      results:
        "Check connectivity and errors first, then examine individual findings and performance metrics. A returned model name is only an API response field. Passing does not verify model identity or guarantee future availability. Use Candy Test and Model Fingerprint Test for additional behavioral comparisons.",
      faq: [
        [
          "How does API testing differ from model testing?",
          "API testing examines interface compatibility, features and request behavior. Candy Test checks answers to fixed reasoning questions. Model Fingerprint Test compares numerical sample patterns. Each has a different scope; none alone establishes overall provider or model quality.",
        ],
        [
          "Do 14 checks mean exactly 14 API requests?",
          "No. Checks and requests are different: some checks reuse responses, while unsupported features, skips or failures can change the request count. Real requests may consume provider credits. Use a test Key with a spending limit.",
        ],
        [
          "Why can I fetch models but not call them?",
          "Listing models and calling them may require different permissions. Balance, account groups, region restrictions, protocol paths and rate limits can also matter. Review status codes and sanitized error evidence alongside the provider's access settings and billing records.",
        ],
        [
          "Are my API Key and reports public?",
          "Temporary test credentials submitted here are encrypted for execution and cleared after completion or cancellation. Personal records follow account permissions; public reports and share links follow the existing review and sharing rules. Check report contents before sharing.",
        ],
      ],
    },
  },
  "/tools/candy-test": {
    "zh-CN": {
      name: "糖果测试",
      title: "AI 模型糖果测试：逻辑推理评分、逐题答案与报告",
      description:
        "通过 KUGNI 糖果测试观察 AI 模型的逻辑推理表现。按当前启用题库选择题量，查看总分、正确率、四项得分和逐题答案，记录本轮题库与提示词版本，了解测试方法与评分边界。",
      keywords: [
        "糖果测试",
        "AI模型测试",
        "模型逻辑测试",
        "逻辑推理测试",
        "模型评分",
        "糖果测试报告",
      ],
      intro:
        "用同一套逻辑题观察 AI 模型的作答表现。按当前题库选择题量，完成后查看得分、对错和分项结果。",
      heading: "糖果测试，用同一套题观察模型表现",
      overview:
        "糖果测试是一项基于固定选择题的 AI 模型测试，适合核对模型在直觉陷阱、计算和逻辑约束上的本轮表现。逐题独立调用可保留回答与判题依据，便于比较相同题量、相同模型配置下的结果。",
      capabilities: [
        [
          "四类逻辑题",
          "题目按迷惑辨析、数量关系、约束求解和演绎推理整理，分别观察题意辨析、计算、条件满足与结论推导。可用数量以当前启用题库为准。",
        ],
        [
          "从快速体验到完整题库",
          "题量选项随启用题库更新，页面显示本轮题目分布。比较时应保持题库版本、题量及模型配置一致，避免将不同测试条件下的分数直接排序。",
        ],
        [
          "逐题答案与评分",
          "报告展示总分、正确率、四项得分和每道题的模型答案，可进一步核对错题、未完成题目与异常请求。",
        ],
      ],
      steps: [
        "填写 API 地址和测试 Key，获取或输入具体模型 ID。",
        "选择题量并确认本轮题目分布，开始真实接口测试。",
        "在结果页查看执行进度；完成后核对总分、各类表现与逐题答案，再按需要分享报告。",
      ],
      results:
        "分数描述本轮固定题库的作答表现。采样设置、提示词处理、偶发错误和测试题量都可能影响结果；一次低分不能证明模型被替换，一次高分也不能证明中转站长期稳定或模型身份真实。",
      faq: [
        [
          "糖果测试能检测模型是否降智吗？",
          "它可以帮助发现固定逻辑题上的错答或与历史结果的差异，但“降智”没有统一的单次判定标准。建议在相同题量与配置下重复对照，并检查原始答案和错误原因，不要把一次分数当作结论。",
        ],
        [
          "糖果测试与模型指纹测试怎么选？",
          "想看固定题目的逻辑推理和答题得分，使用糖果测试；想比较数字样本与统计库内模型的特征，使用模型指纹测试。需要了解 API 功能和延迟时，使用中转站检测。",
        ],
        [
          "测试会消耗 API 额度吗？",
          "会向你提供的接口发起真实请求，每道题独立调用，可能消耗服务商额度。可先选择较少题目体验，再决定是否执行完整题库；实际费用以服务商计费为准。",
        ],
        [
          "能查看历史测试并分享结果吗？",
          "可以在检测历史中查看账户对应的执行记录，在报告中使用现有的复制链接、分享海报等功能。分享范围受报告状态和权限约束，记录本轮题量与模型配置有助于他人理解结果。",
        ],
      ],
    },
    en: {
      name: "Candy Test",
      title: "AI Model Candy Test: Reasoning Scores, Answers and Reports",
      description:
        "Explore AI model reasoning with KUGNI Candy Test. Choose from the active question bank, review scores, accuracy, category results and individual answers, and retain the question and prompt version used in each run.",
      keywords: [
        "Candy Test",
        "AI model testing",
        "reasoning test",
        "model scores",
        "AI reasoning evaluation",
      ],
      intro:
        "Observe AI model answers to consistent reasoning questions. Choose a question count from the current bank, then review scores, mistakes and category results.",
      heading: "Use the same questions to observe model behavior",
      overview:
        "Candy Test evaluates AI model answers to fixed multiple-choice questions about intuitive traps, arithmetic and logical constraints. Each question is sent independently, preserving answers and grading evidence for comparisons using the same question count and model configuration.",
      capabilities: [
        [
          "Four reasoning categories",
          "Questions cover ambiguity and traps, quantitative relationships, constraint solving and deductive reasoning. Availability follows the current active bank.",
        ],
        [
          "Quick runs or the full bank",
          "Available question counts follow the active bank. Review the category distribution before starting, and keep the bank version, question count and model configuration consistent when comparing runs.",
        ],
        [
          "Answers and grading",
          "Reports show the total score, accuracy, four category scores and individual model answers. Inspect incorrect answers, incomplete questions and failed requests for context.",
        ],
      ],
      steps: [
        "Enter your API base URL and test Key, then fetch or enter the exact model ID.",
        "Choose the question count, review the distribution and start the real API test.",
        "Follow progress on the result page. Review overall and category results and individual answers before sharing the report.",
      ],
      results:
        "Scores describe this run on a fixed question bank. Sampling settings, prompt handling, intermittent errors and question count can all affect results. A low score does not prove model substitution, and a high score does not establish long-term relay reliability or authentic model identity.",
      faq: [
        [
          "Can Candy Test detect a decline in model capability?",
          "It can reveal incorrect answers or differences from earlier runs on fixed questions, but there is no universal single-run threshold for a capability decline. Compare repeated runs with the same question count and settings, and inspect answers and errors rather than relying on one score.",
        ],
        [
          "Should I use Candy Test or Model Fingerprint Test?",
          "Use Candy Test for reasoning answers and scores on fixed questions. Use Model Fingerprint Test to compare numerical sample features with models in the reference bank. Use API Testing for interface features and latency.",
        ],
        [
          "Does the test consume API credits?",
          "Yes. It sends real requests to your endpoint, independently for each question, and may consume provider credits. Start with a smaller question count before choosing the full bank. Actual charges depend on the provider's billing rules.",
        ],
        [
          "Can I revisit and share test results?",
          "Test history contains execution records associated with your account. Reports offer existing link-copying and share-poster features, subject to report status and permissions. Include the question count and model configuration so others can interpret the run.",
        ],
      ],
    },
  },
  "/tools/model-fingerprint": {
    "zh-CN": {
      name: "模型指纹测试",
      title: "AI 模型检测与指纹测试：数字样本对照与候选模型分析",
      description:
        "使用 KUGNI 模型指纹测试进行 AI 模型检测，通过三道数字题采样，采用 ModelTrace 对照数字分布和顺序特征。支持 API 自动检测或手动粘贴回答，查看库内候选、相对概率与样本证据；结果不等同于模型身份认证。",
      keywords: [
        "模型检测",
        "AI模型检测",
        "模型指纹测试",
        "模型指纹检测",
        "GPT模型检测",
        "Claude模型检测",
        "ModelTrace",
      ],
      intro:
        "用模型指纹测试辅助 AI 模型检测：通过三道数字题对照样本特征，查看统计库内候选及相对概率。",
      heading: "AI 模型检测，指纹结果能说明什么？",
      overview:
        "当接口标注 GPT、Claude 等模型时，只问“你是什么模型”不足以确认实际型号。模型指纹检测改用三道独立整数题，通过 ModelTrace 比较数字分布与顺序特征，为核对模型一致性提供一组行为样本。它分析的是与统计库的相似程度，不是官方模型认证。",
      capabilities: [
        [
          "两种采样方式",
          "可以连接 API 自动采样，也可以复制题目到模型对话中，再手动粘贴回答。手动模式无需 API Key；每题应新开对话，并关闭工具、联网和代码执行。",
        ],
        [
          "样本与库内候选",
          "数字范围为 1–355，每题至少达到要求数量的 55% 且不少于 80 个整数才计入。有效样本与本地统计库对照，结果展示候选、相对概率和样本证据。",
        ],
        [
          "独立对照，不计综合分",
          "模型指纹测试不评逻辑能力，也不计入综合评分。库外模型、样本不足、接口采样差异或模型版本变化，都可能使候选结果失去代表性。",
        ],
      ],
      steps: [
        "选择 API 自动检测或手动粘贴回答。自动模式填写接口、Key 和模型；手动模式复制本页题目。",
        "对同一模型完成三道独立数字题，保留题目条件和原始回答，尽量避免额外系统指令干扰。",
        "查看样本有效性与候选对照，结合接口记录及重复测试分析差异；证据不足时保留无法判定的结论。",
      ],
      results:
        "候选相对概率描述当前统计库和算法中的相对匹配关系，不是经过身份认证的置信度。不要把排名第一的候选直接当作实际型号，也不要仅凭一次指纹差异认定中转站换模；需要结合多次独立样本与其他证据。",
      faq: [
        [
          "模型检测能判断 GPT 或 Claude 的真假吗？",
          "模型指纹测试可以提供行为特征对照，辅助核对标称模型与样本是否一致，但无法保证识别实际型号，也不能作为官方真伪认证。模型不在统计库、版本变化或样本不足时，尤其需要谨慎解释。",
        ],
        [
          "为什么不直接问模型“你是谁”？",
          "模型的自我介绍可能受系统提示词、服务商配置和训练内容影响。这里使用数字样本而非自我介绍作对照，不过行为指纹同样受采样条件影响，仍需结合其他证据。",
        ],
        [
          "没有 API Key 可以做模型指纹检测吗？",
          "可以。切换到手动粘贴回答，每题新开对话，使用同一模型并关闭工具、联网和代码执行；复制本页题目后粘贴原始回答。题目保留中文原文以保持条件一致。第三方对话服务自身的使用规则和费用仍适用。",
        ],
        [
          "指纹结果与所选模型不同，应该怎么看？",
          "先检查数字样本是否有效、三题是否来自同一模型，以及是否使用了额外工具或不同提示词。再比较重复测试和其他接口证据。候选相对概率只在当前库内比较，不能直接换算为模型真实身份的概率。",
        ],
      ],
    },
    en: {
      name: "Model Fingerprint Test",
      title: "AI Model Detection and Fingerprint Test: Sample Comparison",
      description:
        "Compare AI model fingerprints with KUGNI using ModelTrace and three numerical prompts. Sample via API or paste answers manually to review reference-bank candidates, relative probabilities and evidence. Results do not certify model identity.",
      keywords: [
        "AI model detection",
        "model fingerprint test",
        "GPT model detection",
        "Claude model detection",
        "ModelTrace",
        "model consistency",
      ],
      intro:
        "Use model fingerprints to assist AI model detection: compare three numerical samples with reference-bank candidates and relative probabilities.",
      heading: "AI model detection: what can a fingerprint tell you?",
      overview:
        "An endpoint labeled GPT or Claude cannot be verified just by asking the model to identify itself. Model Fingerprint Test uses three independent integer prompts and ModelTrace to compare numerical distributions and sequence features, providing behavioral evidence for consistency checks. It measures similarity to a reference bank, not official model authenticity.",
      capabilities: [
        [
          "Two sampling methods",
          "Sample automatically through an API, or copy prompts into model conversations and paste the answers back. Manual mode needs no API Key. Start a new conversation for each prompt and disable tools, browsing and code execution.",
        ],
        [
          "Samples and reference candidates",
          "Integers must be in the range 1–355. A sample counts only when it reaches at least 55% of the requested length and contains at least 80 integers. Valid samples are compared with the local reference bank to display candidates, relative probabilities and evidence.",
        ],
        [
          "A separate comparison, without a score",
          "Fingerprint testing does not assess reasoning ability or contribute to an overall score. Models outside the bank, insufficient samples, different API sampling settings and model version changes can make candidate results unrepresentative.",
        ],
      ],
      steps: [
        "Choose API sampling or manual answers. Enter the endpoint, Key and model for API mode, or copy this page's prompts for manual mode.",
        "Complete three independent numerical prompts with the same model. Preserve the original prompts and answers and avoid extra system instructions where possible.",
        "Review sample validity and candidate comparisons alongside API records and repeated runs. Retain an inconclusive finding when evidence is insufficient.",
      ],
      results:
        "Relative probabilities describe matching within the current reference bank and algorithm; they are not certified identity confidence levels. Do not treat the top candidate as the actual model or infer substitution from one mismatch. Compare multiple independent samples and other evidence.",
      faq: [
        [
          "Can model detection verify whether GPT or Claude is authentic?",
          "Fingerprint testing provides behavioral comparisons that may help check consistency with a claimed model. It cannot guarantee identification or certify authenticity. Interpret results cautiously when the model is outside the bank, versions have changed or samples are insufficient.",
        ],
        [
          "Why not just ask the model what it is?",
          "Self-identification can be influenced by system prompts, provider configuration and training data. This test compares numerical samples instead. Behavioral fingerprints are also affected by sampling conditions, so other evidence remains necessary.",
        ],
        [
          "Can I run a model fingerprint test without an API Key?",
          "Yes. Switch to manual answers, start a new conversation for each prompt, use the same model and disable tools, browsing and code execution. Copy the prompts and paste the original answers back. Prompts remain in Chinese to preserve test conditions. Any usage rules and fees of the external chat service still apply.",
        ],
        [
          "What if the fingerprint differs from the selected model?",
          "Check sample validity, confirm all three answers came from the same model and review tools or prompt changes. Compare repeated runs and other API evidence. Relative probabilities only compare candidates within the current bank; they are not probabilities of authentic model identity.",
        ],
      ],
    },
  },
};

const labels = {
  "zh-CN": {
    capabilities: "能检测什么",
    steps: "如何开始测试",
    results: "如何理解结果",
    faq: "常见问题",
    related: "选择适合你的检测工具",
    relatedLabel: "相关工具",
    guide: "检测说明与常见问题",
    expand: "展开",
    collapse: "收起",
  },
  en: {
    capabilities: "What the test covers",
    steps: "How to start",
    results: "How to read results",
    faq: "Frequently asked questions",
    related: "Choose a test for your task",
    relatedLabel: "Related tests",
    guide: "Test guide and FAQs",
    expand: "Expand",
    collapse: "Collapse",
  },
};

export function getToolContent(path, locale = "zh-CN") {
  return tools[path]?.[locale === "en" ? "en" : "zh-CN"];
}

const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export function renderToolGuide(path, locale = "zh-CN") {
  const tool = getToolContent(path, locale);
  if (!tool) return "";
  const ui = labels[locale === "en" ? "en" : "zh-CN"];
  return `<div class="container"><section class="tool-guide" aria-labelledby="tool-guide-toggle">
    <details class="tool-guide-disclosure"><summary id="tool-guide-toggle"><span>${ui.guide}</span><span class="tool-guide-toggle"><span class="tool-guide-expand">${ui.expand}</span><span class="tool-guide-collapse">${ui.collapse}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></span></summary><div class="tool-guide-body">
    <header><span class="tool-guide-eyebrow">${esc(tool.name)}</span><h2 id="tool-guide-heading">${esc(tool.heading)}</h2><p>${esc(tool.overview)}</p></header>
    <div class="tool-guide-columns"><section><h3>${ui.capabilities}</h3><ul>${tool.capabilities.map(([title, text]) => `<li><strong>${esc(title)}</strong><p>${esc(text)}</p></li>`).join("")}</ul></section>
    <section><h3>${ui.steps}</h3><ol>${tool.steps.map((text) => `<li>${esc(text)}</li>`).join("")}</ol><h3>${ui.results}</h3><p>${esc(tool.results)}</p></section></div>
    <section class="tool-guide-faq" aria-labelledby="tool-faq-heading"><h3 id="tool-faq-heading">${ui.faq}</h3>${tool.faq.map(([question, answer], index) => `<details${index === 0 ? " open" : ""}><summary>${esc(question)}<span aria-hidden="true">+</span></summary><p>${esc(answer)}</p></details>`).join("")}</section>
    </div></details>
    <nav class="tool-guide-related" aria-label="${ui.related}"><span>${ui.relatedLabel}</span>${Object.keys(
      tools,
    )
      .filter((target) => target !== path)
      .map(
        (target) =>
          `<a href="${target}/">${esc(getToolContent(target, locale).name)} <span aria-hidden="true">↗</span></a>`,
      )
      .join("")}</nav>
  </section></div>`;
}
