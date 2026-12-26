export const claudeEnvironmentContent = {
  "zh-CN": {
    name: "Claude 环境检测",
    title: "Claude 环境检测：出口 IP、DNS、WebRTC 与 Claude Code 网络排查",
    description:
      "免费使用 KUGNI Claude 环境检测，检查出口 IP 情报、IPv4/IPv6 路由、DNS 解析器、WebRTC UDP 和 Anthropic Web、API、OAuth 端点连接。提供证据覆盖率、逐项建议、脱敏分享海报和本机历史，辅助排查 Claude Code 网络问题。",
    keywords: [
      "Claude环境检测",
      "Claude网络检测",
      "Claude Code网络排查",
      "IP检测",
      "DNS泄露检测",
      "WebRTC检测",
      "Anthropic API连接",
    ],
    intro:
      "检查出口 IP、DNS、WebRTC 与 Claude 官方端点连接，给 Claude 和 Claude Code 的网络问题找线索。",
    heading: "Claude 环境检测，先收集证据再排查",
    overview:
      "这是一项按需运行的浏览器网络体检，不需要 Claude 账号或 API Key。点击开始后并行运行 7 组探针，用于对照 HTTP 出口、IPv6、UDP 和 DNS 解析器的连接路径；页面不读取 Claude 的登录状态，也不会更改你的网络设置。",
    capabilities: [
      [
        "出口与 IP 情报",
        "查询出口地区、机构、ASN 及第三方数据中心、代理、VPN、Tor 和滥用标记。情报缺失保持未知，标记可能存在误报。地区规则核对于 2026-12-03 的 Anthropic 官方支持地区政策，IP 归属地不能证明实际使用资格。",
      ],
      [
        "DNS、双栈与 WebRTC",
        "在当前浏览器探测 IPv4、IPv6、DNS 解析器及 WebRTC 公网候选。不同地址或地区只是路由线索；公共 DNS、Anycast、多出口和浏览器策略都可能影响结果。",
      ],
      [
        "端点连接与终端对照",
        "分别探测 Claude Web、Anthropic API、Console / OAuth 的连接，并提供终端出口对照命令。浏览器无法直接读取 Claude Code 的代理环境变量，端点连接完成不等于实际 API 调用成功。",
      ],
    ],
    steps: [
      "确认愿意向页面列出的探针服务发起连接，然后点击开始检测。",
      "等待 7 组探针完成，查看证据覆盖率、逐项结果和未知项；不完整的检测不会强行给出满分结论。",
      "按建议核对实际网络配置，必要时在自己的终端对照；可以复制脱敏修复提示词、分享链接或下载海报。",
    ],
    results:
      "评分是公开规则下的启发式一致性参考，不是封号概率、账号资格或安全认证。地区 25 分、IP 纯净度 35 分、防泄露 15 分、环境一致 15 分、分流路径 10 分，按公开方法逐项扣分后相加。该权重未经实际可用性校准。端点连接结果独立展示，不会阻止环境评分；未知项不算通过，证据覆盖不足 50% 不显示总分，不足 75% 不评级。访问 KUGNI 的出口不等于访问 Claude 的出口。语言及少量常见字体仅作为弱一致性信号，中文使用本身不是风险；不上传字体名单。",
    faq: [
      [
        "Claude 环境检测能判断账号会不会封禁吗？",
        "不能。检测只提供当前浏览器和出口的网络证据，不知道你的实际所在地、账号行为、资格或 Anthropic 的内部判定。不要根据分数推断封号概率。",
      ],
      [
        "为什么 API 端点显示连接完成，Claude Code 仍然报错？",
        "跨域 no-cors 探针无法读取 HTTP 状态。API 返回 401 或 403 也可能完成连接；登录、额度、API Key、协议和终端代理仍可能使真实调用失败。请结合 Claude Code 实际错误排查。",
      ],
      [
        "DNS 和 WebRTC 地址不同就是泄露吗？",
        "不一定。公共 DNS、Anycast、不同地址族和多出口均可能造成差异。未获取 WebRTC 候选也不能证明没有泄露。报告明确区分线索、未知和已对照结果。",
      ],
      [
        "会保存或公开我的完整 IP 吗？",
        "完整地址仅供当前页面主动显示。本机历史、分享链接、海报与修复提示词始终脱敏，不上传完整报告。IP 查询服务会接收待查询地址，探针服务和正常服务器访问日志也可能记录请求 IP。",
      ],
      [
        "为什么某些项目显示未知？",
        "浏览器策略、CORS、广告拦截、UDP 限制、探针服务限流或情报源暂不可用都可能造成未知。未知不会被当作通过或直接判定服务故障。",
      ],
    ],
  },
  en: {
    name: "Claude Environment Check",
    title:
      "Claude Environment Check: IP, DNS, WebRTC and Claude Code Networking",
    description:
      "Check exit IP intelligence, IPv4/IPv6 routes, DNS resolvers, WebRTC UDP and Anthropic Web, API and OAuth endpoint connections for free. Review evidence coverage, recommendations, redacted share posters and local history to troubleshoot Claude Code networking.",
    keywords: [
      "Claude environment check",
      "Claude network test",
      "Claude Code networking",
      "IP check",
      "DNS leak test",
      "WebRTC test",
      "Anthropic API connectivity",
    ],
    intro:
      "Check your exit IP, DNS, WebRTC and official Claude endpoint connections to investigate Claude and Claude Code network issues.",
    heading: "Collect evidence before troubleshooting Claude connectivity",
    overview:
      "This on-demand browser network check needs no Claude account or API Key. Seven probe groups compare HTTP, IPv6, UDP and DNS routes after you start. The page cannot read Claude login state or change your network settings.",
    capabilities: [
      [
        "Exit IP intelligence",
        "Review country, organization, ASN and third-party datacenter, proxy, VPN, Tor and abuse flags. Missing evidence stays unknown and flags may be inaccurate. Region rules were checked against Anthropic's official policy on 2026-12-03; IP geography does not establish actual eligibility.",
      ],
      [
        "DNS, dual stack and WebRTC",
        "Probe IPv4, IPv6, DNS resolvers and public WebRTC candidates from this browser. Address or country differences are routing clues; public DNS, anycast, multiple exits and browser policies can affect results.",
      ],
      [
        "Endpoints and terminal comparison",
        "Check Claude Web, Anthropic API and Console / OAuth separately and compare a terminal exit command. Browser probes cannot inspect Claude Code proxy variables. Completing a connection does not establish API invocation success.",
      ],
    ],
    steps: [
      "Review which probe services will receive requests, then start the check.",
      "Wait for seven probe groups and review evidence coverage, findings and unknowns. Incomplete evidence is not presented as a perfect result.",
      "Review your actual network configuration and compare from your own terminal. Copy a redacted repair prompt, share a summary or download a poster.",
    ],
    results:
      "The score is a transparent heuristic, not a ban probability, eligibility decision or security certification. Reference-style points: region 25, IP quality 35, leak checks 15, consistency 15, routing 10. Deductions are summed by category. These weights are not calibrated against real availability. Endpoint results are independent and do not block environment scoring. No score below 50% environment coverage; no grade below 75%. The exit toward KUGNI may differ from the exit toward Claude. Language and a small common-font availability check are weak local consistency signals; Chinese usage is not a risk verdict and no font list is uploaded.",
    faq: [
      [
        "Can this check predict an account ban?",
        "No. It observes this browser and exit network. It does not know your physical location, account activity, eligibility or Anthropic's internal decisions. A score is not a ban probability.",
      ],
      [
        "Why does an endpoint connect while Claude Code still fails?",
        "Cross-origin no-cors probes cannot read HTTP status. An API 401 or 403 can complete a connection. Login, credits, API Keys, protocols and terminal proxy configuration can still prevent actual calls. Review the real Claude Code error.",
      ],
      [
        "Do different DNS and WebRTC addresses prove a leak?",
        "No. Public DNS, anycast, different address families and multiple exits can explain differences. No WebRTC candidates does not prove leak protection. Reports distinguish clues, unknowns and checked evidence.",
      ],
      [
        "Are full IPs stored or shared?",
        "Full addresses are revealed only on this page when requested. Local history, links, posters and repair prompts remain redacted; full reports are not uploaded. IP lookup services receive queried addresses, and probe providers and normal server access logs may record request IPs.",
      ],
      [
        "Why do some checks remain unknown?",
        "Browser policies, CORS, extensions, UDP restrictions, rate limits and unavailable intelligence providers can prevent evidence collection. Unknowns are neither passes nor proof of a service outage.",
      ],
    ],
  },
};
