export type Evidence = {
  ip?: string | null;
  status?: string;
  country?: string | null;
  countryCode?: string | null;
  city?: string | null;
  timezone?: string | null;
  organization?: string | null;
  asn?: string | number | null;
  networkType?: string | null;
  supportedRegion?: boolean | null;
  flags?: Record<string, boolean | null>;
  sources?: { name: string; status: string }[];
  observedAt?: string;
  cached?: boolean;
};
export type ProbeAttempt = {
  target: string;
  at: string;
  ms: number;
  state:
    | "response"
    | "opaque"
    | "error"
    | "timeout"
    | "cancelled"
    | "ice"
    | "unknown";
  httpStatus?: number;
  note?: string;
};
export type Endpoint = {
  name: string;
  url: string;
  reachable: boolean | null;
  ms: number | null;
  opaque?: boolean;
};
export type NetworkReport = {
  version: 1;
  at: string;
  exit: Evidence;
  domestic: { ip?: string; text?: string } | null;
  dns: { ip?: string; subnet?: string; evidence?: Evidence } | null;
  ipv4: string | null;
  ipv6: string | null;
  ipv6Evidence?: Evidence;
  webrtc: {
    state: "complete" | "unavailable";
    ips: string[];
    evidence?: Evidence[];
  };
  environment: {
    timezone: string;
    language: string;
    languages: string[];
    secure: boolean;
    online: boolean;
    timezoneOffsetMin?: number;
    intlLocale?: string;
    chineseFontCount?: number | null;
    webViewApp?: string | null;
    webdriver?: boolean;
  };
  endpoints: Endpoint[];
  routing: Endpoint[];
  attempts?: ProbeAttempt[];
};
export type Finding = {
  id: string;
  category: string;
  state: "pass" | "warn" | "unknown" | "info";
  title: string;
  detail: string;
  fix?: string;
  weight: number;
  severity?: "pass" | "warn" | "danger" | "info";
  deduction?: number;
};
export const detectorPath = "/tools/claude-environment-check";
export const choose = (en: boolean, zh: string, english: string) =>
  en ? english : zh;
export function maskIP(ip?: string | null): string {
  if (!ip) return "—";
  return ip.includes(":")
    ? ip.split(":").slice(0, 3).join(":") + ":…"
    : ip.split(".").slice(0, 2).join(".") + ".*.*";
}
export function isPublicIP(value: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) {
    const a = value.split(".").map(Number);
    return (
      a.every((n) => n >= 0 && n <= 255) &&
      ![0, 10, 127].includes(a[0]) &&
      a[0] < 224 &&
      !(a[0] === 169 && a[1] === 254) &&
      !(a[0] === 172 && a[1] >= 16 && a[1] <= 31) &&
      !(a[0] === 192 && a[1] === 168) &&
      !(a[0] === 100 && a[1] >= 64 && a[1] <= 127)
    );
  }
  return (
    /^[\da-f:]+$/i.test(value) &&
    value.includes(":") &&
    !/^(?:fc|fd|fe[89ab]|ff|::)/i.test(value)
  );
}
const aborted = () => new DOMException("Cancelled", "AbortError");
async function jsonProbe(
  url: string,
  signal: AbortSignal,
  timeout = 6500,
  attempts?: ProbeAttempt[],
): Promise<any> {
  const controller = new AbortController();
  const start = performance.now(),
    at = new Date().toISOString();
  let status: number | undefined;
  const cancel = () => controller.abort();
  if (signal.aborted) throw aborted();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    status = response.status;
    if (!response.ok) throw new Error("Probe unavailable");
    const value = await response.json();
    attempts?.push({
      target: safeTarget(url),
      at,
      ms: Math.round(performance.now() - start),
      state: "response",
      httpStatus: status,
    });
    return value;
  } catch (error) {
    attempts?.push({
      target: safeTarget(url),
      at,
      ms: Math.round(performance.now() - start),
      state: signal.aborted
        ? "cancelled"
        : controller.signal.aborted
          ? "timeout"
          : "error",
      httpStatus: status,
      note: status
        ? "HTTP / JSON response was not usable"
        : "No readable response: network, CORS or browser policy may be responsible",
    });
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
function safeTarget(url: string): string {
  // Never retain lookup query strings, returned IPs or redirect tokens in traces.
  return url.startsWith("/")
    ? url.split("?")[0]
    : new URL(url).origin + new URL(url).pathname;
}
async function endpoint(
  name: string,
  url: string,
  signal: AbortSignal,
  attempts?: ProbeAttempt[],
): Promise<Endpoint> {
  const controller = new AbortController(),
    start = performance.now();
  const at = new Date().toISOString();
  const cancel = () => controller.abort();
  if (signal.aborted) throw aborted();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 8000);
  try {
    const response = await fetch(url, {
      mode: url.startsWith("/") ? "same-origin" : "no-cors",
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    const ms = Math.round(performance.now() - start);
    attempts?.push({
      target: safeTarget(url),
      at,
      ms,
      state: response.type === "opaque" ? "opaque" : "response",
      httpStatus: response.type === "opaque" ? undefined : response.status,
      note:
        response.type === "opaque"
          ? "HTTP status, response body and API authorization cannot be read"
          : undefined,
    });
    return {
      name,
      url,
      reachable: response.type === "opaque" || response.ok ? true : null,
      ms,
      opaque: response.type === "opaque",
    };
  } catch {
    attempts?.push({
      target: safeTarget(url),
      at,
      ms: Math.round(performance.now() - start),
      state: signal.aborted
        ? "cancelled"
        : controller.signal.aborted
          ? "timeout"
          : "error",
      note: "No readable response: network, CORS or browser policy may be responsible",
    });
    return { name, url, reachable: null, ms: null };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
async function webRTC(signal: AbortSignal): Promise<NetworkReport["webrtc"]> {
  if (signal.aborted) throw aborted();
  if (typeof RTCPeerConnection === "undefined")
    return { state: "unavailable", ips: [] };
  let peer: RTCPeerConnection | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish: () => void = () => {};
  try {
    peer = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.cloudflare.com:3478" },
        { urls: "stun:stun.l.google.com:19302" },
      ],
    });
    const ips = new Set<string>();
    const done = new Promise<void>((resolve) => {
      finish = resolve;
      peer!.onicecandidate = (event) => {
        if (!event.candidate) {
          resolve();
          return;
        }
        const value =
          event.candidate.address || event.candidate.candidate.split(" ")[4];
        if (value && isPublicIP(value)) ips.add(value);
      };
      timer = setTimeout(resolve, 6000);
    });
    signal.addEventListener("abort", finish, { once: true });
    peer.createDataChannel("kugni-network-probe");
    await peer.setLocalDescription(await peer.createOffer());
    await done;
    if (signal.aborted) throw aborted();
    return {
      state: peer.iceGatheringState === "complete" ? "complete" : "unavailable",
      ips: Array.from(ips).slice(0, 3),
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return { state: "unavailable", ips: [] };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", finish);
    if (peer) {
      peer.onicecandidate = null;
      peer.close();
    }
  }
}
function chineseFontAvailability(): number | null {
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    const sample = "mmmmmmmmmmlli中文测试123",
      bases = ["monospace", "sans-serif", "serif"];
    const widths = bases.map((base) => {
      ctx.font = "72px " + base;
      return ctx.measureText(sample).width;
    });
    return [
      "PingFang SC",
      "Microsoft YaHei",
      "SimHei",
      "Hiragino Sans GB",
      "STHeiti",
      "Noto Sans CJK SC",
      "Source Han Sans SC",
    ].filter((font) =>
      bases.some((base, i) => {
        ctx.font = '72px "' + font + '", ' + base;
        return ctx.measureText(sample).width !== widths[i];
      }),
    ).length;
  } catch {
    return null;
  }
}
export async function runNetworkCheck(
  signal: AbortSignal,
  progress: (index: number) => void,
): Promise<NetworkReport> {
  let completed = 0;
  const attempts: ProbeAttempt[] = [];
  const group = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch {
      return null;
    } finally {
      if (!signal.aborted) progress(++completed);
    }
  };
  const lookup = (ip: string) =>
    jsonProbe(
      "/api/v1/network/lookup/?ip=" + encodeURIComponent(ip),
      signal,
      15000,
      attempts,
    ) as Promise<Evidence>;
  const [exit, domestic, dns, dual, rtc, routing, endpoints] =
    await Promise.all([
      group(() =>
        jsonProbe("/api/v1/network/inspect/", signal, 15000, attempts),
      ),
      group(async () => {
        const data = await jsonProbe(
          "https://myip.ipip.net/json",
          signal,
          6500,
          attempts,
        );
        const ip = data.data?.ip || data.ip;
        return ip && isPublicIP(ip)
          ? {
              ip,
              text: Array.isArray(data.data?.location)
                ? data.data.location.filter(Boolean).join(" ")
                : String(data.data?.location || ""),
            }
          : null;
      }),
      group(async () => {
        const data = await jsonProbe(
          "https://edns.ip-api.com/json",
          signal,
          6500,
          attempts,
        );
        const ip = data.dns?.ip;
        return {
          ip: ip && isPublicIP(ip) ? ip : undefined,
          subnet: typeof data.edns?.ip === "string" ? data.edns.ip : undefined,
          evidence: ip && isPublicIP(ip) ? await lookup(ip) : undefined,
        };
      }),
      group(async () => {
        const values = await Promise.allSettled([
          jsonProbe(
            "https://api4.ipify.org?format=json",
            signal,
            6500,
            attempts,
          ),
          jsonProbe(
            "https://api6.ipify.org?format=json",
            signal,
            6500,
            attempts,
          ),
        ]);
        const ips = values.map((value) =>
          value.status === "fulfilled" &&
          typeof value.value.ip === "string" &&
          isPublicIP(value.value.ip)
            ? value.value.ip
            : null,
        );
        return {
          ipv4: ips[0],
          ipv6: ips[1],
          ipv6Evidence: ips[1]
            ? await lookup(ips[1]).catch(() => undefined)
            : undefined,
        };
      }),
      group(async () => {
        const start = performance.now(),
          at = new Date().toISOString();
        const result = await webRTC(signal);
        attempts.push({
          target: "STUN · stun.cloudflare.com:3478 / stun.l.google.com:19302",
          at,
          ms: Math.round(performance.now() - start),
          state: result.ips.length ? "ice" : "unknown",
          note:
            "Public ICE candidates: " +
            result.ips.length +
            "; no audio/video permission requested",
        });
        return {
          ...result,
          evidence: await Promise.all(
            result.ips.map((ip) =>
              lookup(ip).catch(() => ({ ip, status: "unknown" })),
            ),
          ),
        };
      }),
      group(() =>
        Promise.all([
          endpoint("KUGNI", "/api/v1/network/ping/", signal, attempts),
          endpoint(
            "Baidu",
            "https://www.baidu.com/favicon.ico",
            signal,
            attempts,
          ),
        ]),
      ),
      group(() =>
        Promise.all([
          endpoint(
            "Claude Web",
            "https://claude.ai/favicon.ico",
            signal,
            attempts,
          ),
          endpoint(
            "Anthropic API",
            "https://api.anthropic.com/",
            signal,
            attempts,
          ),
          endpoint(
            "Console / OAuth",
            "https://platform.claude.com/favicon.ico",
            signal,
            attempts,
          ),
        ]),
      ),
    ]);
  if (signal.aborted) throw aborted();
  return {
    version: 1,
    at: new Date().toISOString(),
    exit: exit || { status: "unknown" },
    domestic,
    dns,
    ipv4: dual?.ipv4 || null,
    ipv6: dual?.ipv6 || null,
    ipv6Evidence: dual?.ipv6Evidence,
    webrtc: rtc || { state: "unavailable", ips: [] },
    endpoints: endpoints || [],
    routing: routing || [],
    attempts: attempts.sort((a, b) => a.at.localeCompare(b.at)),
    environment: {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      language: navigator.language,
      languages: Array.from(navigator.languages).slice(0, 5),
      secure: window.isSecureContext,
      online: navigator.onLine,
      timezoneOffsetMin: new Date().getTimezoneOffset(),
      intlLocale: Intl.NumberFormat().resolvedOptions().locale,
      chineseFontCount: chineseFontAvailability(),
      webViewApp:
        /MicroMessenger|QQ\/|AlipayClient|BytedanceWebview|Douyin|DingTalk|Weibo/i.test(
          navigator.userAgent,
        )
          ? "WebView"
          : null,
      webdriver: !!navigator.webdriver,
    },
  };
}
export function assessNetwork(report: NetworkReport, en = false) {
  const t = (zh: string, english: string) => choose(en, zh, english);
  type Tone = "pass" | "warn" | "danger" | "info";
  const findings: Finding[] = [];
  const definitions = [
    ["region", 25],
    ["quality", 35],
    ["leak", 15],
    ["environment", 15],
    ["routing", 10],
  ] as const;
  const groups = Object.fromEntries(
    definitions.map(([id, maxScore]) => [
      id,
      { id, maxScore, score: maxScore as number, known: 0 },
    ]),
  ) as Record<
    string,
    { id: string; maxScore: number; score: number; known: number }
  >;
  const add = (
    id: string,
    category: string,
    severity: Tone,
    known: boolean,
    weight: number,
    deduction: number,
    title: string,
    detail: string,
    fix?: string,
  ) => {
    groups[category].score -= deduction;
    if (known) groups[category].known += weight;
    findings.push({
      id,
      category,
      state: known
        ? severity === "danger" || severity === "warn"
          ? "warn"
          : severity === "info"
            ? "info"
            : "pass"
        : "unknown",
      severity,
      weight,
      deduction,
      title,
      detail,
      fix,
    });
  };
  const country = report.exit.countryCode,
    supported = report.exit.supportedRegion;
  add(
    "region",
    "region",
    supported === false ? "danger" : supported === true ? "pass" : "info",
    typeof supported === "boolean",
    25,
    supported === false ? 25 : supported === true ? 0 : 10,
    t("访问 KUGNI 的出口地区", "Exit region toward KUGNI"),
    t(
      "按本站观察到的 IP 地区核对官方支持名单。分流时访问 Claude 可能使用另一出口，不能据此证明 Claude 出口或账号资格。",
      "Checks the site-observed IP region against the supported list. Split routing can use another exit toward Claude; this does not establish Claude's exit or account eligibility.",
    ),
    supported === false
      ? t(
          "核对实际使用资格及官方支持地区政策。",
          "Review actual eligibility and the supported-region policy.",
        )
      : undefined,
  );
  const flags = report.exit.flags || {},
    values = ["datacenter", "proxy", "vpn", "tor", "abuser"].map(
      (k) => flags[k],
    );
  const qualityKnown = values.filter((v) => typeof v === "boolean").length;
  const dc =
    flags.datacenter === true ||
    /datacenter|hosting/i.test(report.exit.networkType || "");
  let networkType = t("未分类网络", "Unclassified network"),
    qualityDeduction = 0,
    qualityTone: Tone = "info",
    qualityTitle = t("网络类型未完全确认", "Network type not fully confirmed");
  if (flags.tor === true) {
    networkType = "Tor";
    qualityDeduction = 35;
    qualityTone = "danger";
    qualityTitle = t("命中 Tor 出口标记", "Tor exit flagged");
  } else if (flags.abuser === true) {
    networkType = t("滥用记录 IP", "Abuse-flagged IP");
    qualityDeduction = 26;
    qualityTone = "danger";
    qualityTitle = t("IP 命中滥用记录", "IP abuse flag");
  } else if (flags.proxy === true || flags.vpn === true) {
    networkType = t("代理 / VPN 网络", "Proxy / VPN network");
    qualityDeduction = 18;
    qualityTone = "warn";
    qualityTitle = t("识别为代理或 VPN", "Proxy or VPN flagged");
  } else if (dc) {
    networkType = t("机房 / VPS", "Datacenter / VPS");
    qualityDeduction = 15;
    qualityTone = "warn";
    qualityTitle = t("机房或云服务器 IP", "Datacenter or cloud IP");
  } else if (
    qualityKnown === 5 &&
    /isp|residential|mobile/i.test(report.exit.networkType || "")
  ) {
    networkType = t("住宅 / ISP", "Residential / ISP");
    qualityTone = "pass";
    qualityTitle = t("未命中已返回的风险标记", "No returned flags were raised");
  } else qualityDeduction = 6;
  add(
    "ip-classification",
    "quality",
    qualityTone,
    qualityKnown > 0,
    qualityKnown * 7,
    qualityDeduction,
    qualityTitle,
    t(
      "第三方情报分类，可能误报。缺失的代理、Tor 或滥用字段不会当作未命中，也不是 Anthropic 官方风控结果。",
      "Third-party classification may be inaccurate. Missing proxy, Tor or abuse fields are not clear results, and this is not an Anthropic verdict.",
    ),
    qualityTone !== "pass"
      ? t(
          "结合来源、线路用途与实际服务表现核对，不能只凭标签判断账号状态。",
          "Review the source, intended route and actual service behavior; a label alone cannot determine account status.",
        )
      : undefined,
  );
  for (const [key, zh, english] of [
    ["datacenter", "数据中心标记", "Datacenter flag"],
    ["proxy", "代理标记", "Proxy flag"],
    ["vpn", "VPN 标记", "VPN flag"],
    ["tor", "Tor 标记", "Tor flag"],
    ["abuser", "滥用记录标记", "Abuse flag"],
  ]) {
    const value = flags[key];
    findings.push({
      id: "quality-" + key,
      category: "quality-evidence",
      state: typeof value !== "boolean" ? "unknown" : value ? "warn" : "pass",
      severity: typeof value !== "boolean" ? "info" : value ? "warn" : "pass",
      weight: 0,
      deduction: 0,
      title: t(zh, english),
      detail:
        typeof value !== "boolean"
          ? t(
              "来源未提供，保持未知。",
              "Not provided by the source; remains unknown.",
            )
          : value
            ? t(
                "来源命中此标签，可能误报。",
                "Flagged by the source; false positives are possible.",
              )
            : t(
                "来源本次未命中，不构成安全保证。",
                "Not flagged by this source at this time; not a safety guarantee.",
              ),
    });
  }
  const rtcKnown = !!report.exit.ip && report.webrtc.ips.length > 0;
  const rtcMismatch =
    rtcKnown && report.webrtc.ips.some((ip) => ip !== report.exit.ip);
  add(
    "webrtc",
    "leak",
    rtcMismatch ? "danger" : rtcKnown ? "pass" : "info",
    rtcKnown,
    5,
    rtcMismatch ? 8 : rtcKnown ? 0 : 2,
    rtcMismatch
      ? t("WebRTC 暴露不同公网 IP", "WebRTC exposes a different public IP")
      : t("WebRTC UDP 出口", "WebRTC UDP exit"),
    rtcMismatch
      ? t(
          "UDP 公网候选与主 HTTP 出口不同，可能有路径绕行；多出口网络也会造成差异，不能单独证明泄露。",
          "A public UDP candidate differs from the main HTTP exit. Multiple exits can explain this; it alone does not prove a leak.",
        )
      : t(
          "仅比较本次观察到的公网候选；没有候选保持未知，不宣称受到保护。",
          "Compares observed public candidates only. No candidate remains unknown and does not prove protection.",
        ),
    rtcMismatch
      ? t(
          "核对预期的 WebRTC 与 UDP 路由，修改前先确认应用需求。",
          "Review intended WebRTC and UDP routing before making changes.",
        )
      : undefined,
  );
  const dnsCountry = report.dns?.evidence?.countryCode,
    dnsKnown = !!country && !!dnsCountry,
    dnsMismatch = dnsKnown && country !== dnsCountry;
  add(
    "dns",
    "leak",
    dnsMismatch ? "danger" : dnsKnown ? "pass" : "info",
    dnsKnown,
    5,
    dnsMismatch ? 5 : dnsKnown ? 0 : 2,
    dnsMismatch
      ? t("DNS 解析器与出口地区不同", "DNS resolver and exit regions differ")
      : t("DNS 解析器地区", "DNS resolver region"),
    t(
      "解析器地区差异是路由线索，公共 DNS / Anycast 同样会造成差异；没有地区证据时不作一致结论。",
      "Resolver geography is a routing clue. Public DNS / anycast can differ; missing country evidence is not a match.",
    ),
    dnsMismatch
      ? t(
          "核对系统 DNS、浏览器加密 DNS 和预期路由。",
          "Review system DNS, browser encrypted DNS and intended routing.",
        )
      : undefined,
  );
  const dualKnown = !!report.exit.ip && !!(report.ipv4 || report.ipv6);
  const dualMismatch =
    dualKnown &&
    (report.exit.ip!.includes(":")
      ? !!report.ipv4 || (!!report.ipv6 && report.ipv6 !== report.exit.ip)
      : !!report.ipv6 || (!!report.ipv4 && report.ipv4 !== report.exit.ip));
  add(
    "ipv6",
    "leak",
    dualMismatch ? "warn" : dualKnown ? "pass" : "info",
    dualKnown,
    5,
    dualMismatch ? 4 : dualKnown ? 0 : 2,
    dualMismatch
      ? t("IPv4 / IPv6 出口不一致", "IPv4 / IPv6 exits differ")
      : t("IPv4 / IPv6 出口对照", "IPv4 / IPv6 exit comparison"),
    t(
      "按地址及地址族与主出口对照，而非只比较国家。双栈天然使用不同地址，差异仅提示核对是否符合预期。",
      "Compares addresses and address families with the main exit, not just countries. Dual stack naturally uses different addresses; differences call for review, not a leak verdict.",
    ),
    dualMismatch
      ? t(
          "核对 IPv4、IPv6 是否遵循预期网络策略。",
          "Review whether IPv4 and IPv6 follow the intended network policy.",
        )
      : undefined,
  );
  const env = report.environment,
    tzKnown = !!report.exit.timezone && !!env.timezone,
    tzMismatch =
      tzKnown && report.exit.timezone !== env.timezone && supported !== false;
  const chinaZone =
    ["Asia/Shanghai", "Asia/Chongqing", "Asia/Harbin", "Asia/Urumqi"].includes(
      env.timezone,
    ) || env.timezoneOffsetMin === -480;
  add(
    "timezone",
    "environment",
    tzMismatch ? (chinaZone ? "danger" : "warn") : tzKnown ? "pass" : "info",
    tzKnown,
    5,
    tzMismatch ? (chinaZone ? 8 : 4) : tzKnown ? 0 : 3,
    t("系统时区与出口对照", "System and exit timezone comparison"),
    t(
      "时区与出口不同可能来自旅行、远程网络或系统设置，是环境一致性信号，不是封号依据。",
      "Timezone differences can reflect travel, remote networks or system settings. This is a consistency signal, not a ban prediction.",
    ),
    tzMismatch
      ? t(
          "按实际使用环境核对设备时区，不要为分数伪造配置。",
          "Review the timezone against the actual environment; do not spoof settings for a score.",
        )
      : undefined,
  );
  const languageKnown = !!env.language,
    chineseLanguage = [
      env.language,
      ...env.languages,
      env.intlLocale || "",
    ].some((v) => /^zh(-|_|$)/i.test(v));
  const languageSignal = chineseLanguage && supported !== false;
  add(
    "language",
    "environment",
    languageSignal ? "warn" : languageKnown ? "pass" : "info",
    languageKnown,
    5,
    languageSignal ? 5 : 0,
    t("浏览器语言一致性提示", "Browser language consistency signal"),
    t(
      "按参考规则，中文语言与非受限地区出口构成弱一致性信号；中文使用本身没有问题，不代表账号风险。",
      "Under the reference rule, Chinese language with a nonrestricted exit is a weak consistency signal. Chinese usage is not a problem or an account-risk verdict.",
    ),
    languageSignal
      ? t(
          "确有跨地区一致性需求时，再按实际用途核对语言顺序，无需为分数改变中文使用习惯。",
          "Review language preference order only if your actual cross-region workflow needs it; do not change normal Chinese usage for a score.",
        )
      : undefined,
  );
  const fontsKnown = typeof env.chineseFontCount === "number",
    fontSignal = fontsKnown && env.chineseFontCount! > 0 && supported !== false;
  add(
    "fonts",
    "environment",
    fontSignal ? "info" : fontsKnown ? "pass" : "info",
    fontsKnown,
    5,
    fontSignal ? 2 : 0,
    t("本机字体弱信号", "Local font availability signal"),
    t(
      "仅在本机对少量常见中文字体做可用性比较，不上传字体名单、不保存指纹；这是弱信号，不证明风险。",
      "A small common-font availability comparison runs locally. Font lists and fingerprints are not uploaded or stored. It is a weak signal, not proof of risk.",
    ),
  );
  const domesticKnown = !!report.domestic?.ip,
    split =
      domesticKnown &&
      !!report.exit.ip &&
      report.domestic!.ip !== report.exit.ip;
  const routeKnown =
    domesticKnown || report.routing.some((v) => v.reachable === true);
  add(
    "split-routing",
    "routing",
    split ? "warn" : routeKnown ? "pass" : "info",
    routeKnown,
    10,
    split ? 4 : routeKnown ? 0 : 2,
    split
      ? t(
          "检出不同线路出口 / 规则分流",
          "Different route exits / split routing observed",
        )
      : t("分流路径对照", "Split-route comparison"),
    t(
      "对照国内接口和本站观察到的出口。不同地址提示分流，不代表 Claude 一定使用哪条线路。",
      "Compares the domestic endpoint and site-observed exits. Different addresses suggest split routing, not the exact route toward Claude.",
    ),
    split
      ? t(
          "根据实际需求核对分流规则与第三方请求路径。",
          "Review split-routing rules and third-party request paths for your actual needs.",
        )
      : undefined,
  );
  if (env.webViewApp)
    add(
      "webview",
      "routing",
      "danger",
      true,
      0,
      4,
      t("正在使用内置浏览器", "Embedded browser detected"),
      t(
        "内置 WebView 的代理行为可能与系统浏览器不同。",
        "An embedded WebView may route differently from the system browser.",
      ),
      t("使用系统浏览器对照检测。", "Compare using a system browser."),
    );
  if (env.webdriver)
    add(
      "automation",
      "routing",
      "info",
      true,
      0,
      4,
      t("浏览器自动化标记", "Browser automation flag"),
      t(
        "检测到 webdriver，仅是环境信号，不代表账号状态。",
        "A webdriver flag is an environment signal, not an account verdict.",
      ),
    );
  for (const target of report.endpoints)
    findings.push({
      id: "endpoint-" + target.name,
      category: "endpoints",
      state: target.reachable === true ? "pass" : "unknown",
      severity: target.reachable === true ? "pass" : "info",
      weight: 0,
      deduction: 0,
      title: target.name,
      detail: t(
        "本项仅观察浏览器连接；不透明响应无法读取 HTTP 状态，也没有验证登录、OAuth 或 API 调用。",
        "This observes a browser connection only. Opaque HTTP status cannot be read; login, OAuth and API calls are not verified.",
      ),
      fix:
        target.reachable !== true
          ? t(
              "检查实际网络错误，并从自己的终端对照。",
              "Check actual network errors and compare from your own terminal.",
            )
          : undefined,
    });
  const connectionEvidenceComplete = ["Claude Web", "Anthropic API"].every(
    (name) =>
      report.endpoints.some((v) => v.name === name && v.reachable === true),
  );
  const categories = definitions.map(([id]) => {
    const g = groups[id],
      rows = findings.filter((f) => f.category === id);
    const tone: Tone = rows.some((f) => f.severity === "danger")
      ? "danger"
      : rows.some((f) => f.severity === "warn")
        ? "warn"
        : rows.some((f) => f.severity === "info")
          ? "info"
          : "pass";
    return {
      id,
      maxScore: g.maxScore,
      score: g.known > 0 ? Math.max(0, g.score) : null,
      coverage: Math.min(100, Math.round((g.known / g.maxScore) * 100)),
      tone,
    };
  });
  const coverage = Math.round(
    definitions.reduce(
      (sum, [id]) => sum + Math.min(groups[id].maxScore, groups[id].known),
      0,
    ),
  );
  const categoryTotal = categories.reduce((sum, c) => sum + (c.score ?? 0), 0);
  const regionCapApplied = supported === false && categoryTotal > 24;
  const rawScore = Math.max(
    0,
    Math.min(supported === false ? 24 : 100, categoryTotal),
  );
  // Environment evidence and browser endpoint reachability are separate results.
  // A failed/opaque endpoint does not erase measured IP, DNS and local signals.
  const score = coverage >= 50 ? rawScore : null;
  const grade =
    score === null || coverage < 75
      ? "—"
      : score >= 90
        ? "S"
        : score >= 75
          ? "A"
          : score >= 55
            ? "B"
            : score >= 30
              ? "C"
              : "F";
  const issues = findings.filter(
    (f) => f.fix && (f.state === "warn" || f.state === "unknown"),
  );
  const severe =
    supported === false || flags.tor === true || flags.abuser === true;
  const tone: Tone =
    score === null
      ? "info"
      : severe || (score !== null && score < 55)
        ? "danger"
        : issues.length
          ? "warn"
          : "pass";
  const title =
    score === null
      ? t(
          "环境证据不足 · 继续核对",
          "Insufficient environment evidence · Review probes",
        )
      : tone === "danger"
        ? t("高风险信号 · 优先排查", "High-risk signals · Review first")
        : tone === "warn"
          ? t(
              "发现待核对项 · 建议优化",
              "Findings to review · Improvements suggested",
            )
          : t(
              "已测项目一致 · 保持观察",
              "Measured checks are consistent · Keep monitoring",
            );
  const description =
    score === null
      ? t(
          "可用于环境评分的证据覆盖不足 50%，暂不计算总分；已有分项和端点请求结果仍可查看。",
          "Environment evidence coverage is below 50%, so no total is calculated. Available categories and endpoint requests remain visible.",
        )
      : tone === "danger"
        ? t(
            "检测到出口、DNS、WebRTC 或环境一致性冲突，建议先按明细核对。结果仅反映本次浏览器线索，不是封号概率。",
            "Exit, DNS, WebRTC or environment consistency signals need review. These browser observations do not predict account bans.",
          )
        : t(
            "逐项查看线路与环境差异，再结合实际服务表现判断。IP 情报和一致性规则均不能替代真实登录或调用。",
            "Review route and environment differences alongside actual service behavior. IP intelligence and consistency rules do not replace real login or API calls.",
          );
  return {
    findings,
    score,
    grade,
    coverage,
    categories,
    connectionEvidenceComplete,
    regionCapApplied,
    networkType,
    tone,
    title,
    description,
    issues,
  };
}
export type SharedReport = {
  version: 1;
  scoringRevision?: 2 | 3 | 4;
  at: string;
  score: number | null;
  coverage: number;
  grade: string;
  exit: string;
  country: string;
  issues: string[];
};
export function redactReport(report: NetworkReport, en = false): SharedReport {
  const assessment = assessNetwork(report, en);
  return {
    version: 1,
    scoringRevision: 4,
    at: report.at,
    score: assessment.score,
    coverage: assessment.coverage,
    grade: assessment.grade,
    exit: maskIP(report.exit.ip),
    country: report.exit.countryCode || "—",
    issues: assessment.findings
      .filter((f) => f.state === "warn")
      .map((f) => f.id),
  };
}
export function parseSharedReport(value: unknown): SharedReport | null {
  if (!value || typeof value !== "object") return null;
  const r = value as SharedReport;
  if (
    r.version !== 1 ||
    typeof r.at !== "string" ||
    !Number.isFinite(Date.parse(r.at)) ||
    !(
      r.score === null ||
      (Number.isInteger(r.score) && r.score >= 0 && r.score <= 100)
    ) ||
    !Number.isInteger(r.coverage) ||
    r.coverage < 0 ||
    r.coverage > 100 ||
    !["—", "S", "A", "B", "C", "D", "F"].includes(r.grade) ||
    typeof r.exit !== "string" ||
    r.exit.length > 60 ||
    !/^(?:\d{1,3}\.\d{1,3}\.\*\.\*|[\da-f:]+:…|—)$/i.test(r.exit) ||
    !/^(?:[A-Z]{2}|—)$/.test(r.country) ||
    !Array.isArray(r.issues) ||
    r.issues.length > 30 ||
    !r.issues.every((v) => typeof v === "string" && /^[a-z\d-]{1,60}$/i.test(v))
  )
    return null;
  // Reconstruct the allowlisted summary; unknown keys never enter history/share.
  return {
    version: 1,
    ...([2, 3, 4].includes(r.scoringRevision || 0)
      ? { scoringRevision: r.scoringRevision }
      : {}),
    at: r.at,
    score: r.score,
    coverage: r.coverage,
    grade: r.grade,
    exit: r.exit,
    country: r.country,
    issues: r.issues,
  };
}
export function repairPrompt(report: NetworkReport, en = false): string {
  const issues = assessNetwork(report, en).findings.filter(
    (f) => (f.state === "warn" || f.state === "unknown") && f.fix,
  );
  return [
    choose(
      en,
      "请根据以下脱敏 Claude 环境检测信息帮助排查，先解释原因和拟议步骤，未经我确认不要修改系统、代理或安全设置。不要索取密码、Cookie 或 API Key。",
      "Help investigate this redacted Claude environment report. Explain causes and proposed steps first; do not change OS, proxy or security settings without confirmation. Do not request passwords, cookies or API Keys.",
    ),
    `KUGNI · ${report.at} · ${maskIP(report.exit.ip)} · ${report.exit.countryCode || "unknown"}`,
    ...issues.map((f) => `- ${f.title}: ${f.detail} ${f.fix}`),
    choose(
      en,
      "这些是本次探测线索，不是账号风控结论。无法测得的项请标记未知。",
      "These are probe observations, not account-risk verdicts. Mark unmeasured items unknown.",
    ),
  ].join("\n");
}
