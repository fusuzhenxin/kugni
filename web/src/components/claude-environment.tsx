"use client";

import { useEffect, useRef, useState } from "react";
import {trackTest}from'./track';
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Globe2,
  History,
  Info,
  LoaderCircle,
  Monitor,
  Network,
  Play,
  RefreshCw,
  ScanLine,
  Share2,
  ShieldCheck,
  Terminal,
  TriangleAlert,
  Wifi,
  X,
} from "lucide-react";
import {
  assessNetwork,
  choose,
  detectorPath,
  maskIP,
  parseSharedReport,
  redactReport,
  repairPrompt,
  runNetworkCheck,
  type NetworkReport,
  type SharedReport,
} from "@/lib/claude-network";
import { copyText } from "@/lib/clipboard.mjs";
import { NetworkProbeEvidence } from "./network-probe-evidence";
import { ClaudeReportSummary } from "./claude-report-summary";
import {
  getToolContent,
  renderToolGuide,
} from "@/presentation/tool-content.mjs";

const historyKey = "kugni-claude-network-history-v1";
const categoryNames: Record<string, [string, string]> = {
  region: ["地区合规", "Region"],
  quality: ["IP 纯净度", "IP quality"],
  leak: ["防泄露", "Leak checks"],
  environment: ["环境一致", "Consistency"],
  routing: ["分流路径", "Routing"],
};

export function ClaudeEnvironment({ locale = "zh-CN" }: { locale?: string }) {
  const en = locale === "en",
    t = (zh: string, english: string) => choose(en, zh, english);
  const [report, setReport] = useState<NetworkReport | null>(null);
  const [running, setRunning] = useState(false),
    [progress, setProgress] = useState(0);
  const [showIP, setShowIP] = useState(false),
    [message, setMessage] = useState("");
  const [origin, setOrigin] = useState("https://www.kugni.com");
  const [history, setHistory] = useState<SharedReport[]>([]),
    [snapshot, setSnapshot] = useState<SharedReport | null>(null);
  const [showHistory, setShowHistory] = useState(false),
    [sharing, setSharing] = useState(false);
  const controller = useRef<AbortController | null>(null),
    shareDialog = useRef<HTMLDialogElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const previousIP = useRef<string | null>(null);
  const [stable, setStable] = useState<
    "first" | "same" | "changed" | "unknown"
  >("first");
  const tool = getToolContent(detectorPath, locale)!;
  useEffect(() => {
    setOrigin(location.origin);
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || "[]");
      if (Array.isArray(saved))
        setHistory(
          saved
            .map(parseSharedReport)
            .filter((r): r is SharedReport => !!r)
            .slice(0, 10),
        );
    } catch {
      /* Storage may be disabled. Detection remains available. */
    }
    const readShare = () => {
      if (!location.hash.startsWith("#report=")) return;
      try {
        const hash = location.hash;
        const value =
          hash.length < 6000
            ? parseSharedReport(JSON.parse(decodeURIComponent(hash.slice(8))))
            : null;
        if (!value) throw new Error("Invalid summary");
        setSnapshot(value);
      } catch {
        setMessage(
          t(
            "分享摘要无效，可以重新检测。",
            "Invalid shared summary. You can run a new check.",
          ),
        );
      }
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
    };
    readShare();
    window.addEventListener("hashchange", readShare);
    return () => {
      controller.current?.abort();
      window.removeEventListener("hashchange", readShare);
    };
    // The page is remounted on locale navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (sharing) shareDialog.current?.showModal();
    else shareDialog.current?.close();
  }, [sharing]);
  const assessment = report ? assessNetwork(report, en) : null;
  const address = (ip?: string | null) => (showIP ? ip || "—" : maskIP(ip));
  const val = (value: unknown) =>
    value ? String(value) : t("未测得", "Unknown");
  const terminal = `curl -fsS --max-time 20 "${origin}/api/v1/network/inspect/?format=text&mask=1"`;
  const copy = async (text: string) => {
    try {
      const result = await copyText(text, { locale });
      setMessage(
        result === "copied"
          ? t("已复制", "Copied")
          : t("请在弹窗中手动复制", "Copy the selected text in the dialog"),
      );
    } catch {
      setMessage(
        t("复制未完成，请重试。", "Copy did not complete. Please retry."),
      );
    }
  };
  const start = async () => {
    if (running) return;
    controller.current?.abort();
    const task = new AbortController();
    const analyticsRun='environment:'+Date.now();
    trackTest('test_start',analyticsRun);
    controller.current = task;
    setRunning(true);
    setProgress(0);
    setShowIP(false);
    setSnapshot(null);
    setMessage("");
    try {
      const next = await runNetworkCheck(task.signal, setProgress);
      if (task.signal.aborted) return;
      setStable(
        !next.exit.ip
          ? "unknown"
          : !previousIP.current
            ? "first"
            : previousIP.current === next.exit.ip
              ? "same"
              : "changed",
      );
      previousIP.current = next.exit.ip || null;
      setReport(next);
      trackTest('test_complete',analyticsRun);
      const summary = redactReport(next, en);
      setHistory((old) => {
        const rows = [summary, ...old].slice(0, 10);
        try {
          localStorage.setItem(historyKey, JSON.stringify(rows));
        } catch {
          /* Optional local history. */
        }
        return rows;
      });
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        }),
      );
    } catch {
      if (!task.signal.aborted)
        setMessage(
          t(
            "检测未完成，请重新运行。",
            "The check did not complete. Please retry.",
          ),
        );
    } finally {
      if (controller.current === task) {
        setRunning(false);
        controller.current = null;
      }
    }
  };
  const shareLink = () => {
    if (!report) return;
    const url = new URL(location.pathname, location.origin);
    url.hash =
      "report=" + encodeURIComponent(JSON.stringify(redactReport(report, en)));
    void copy(url.toString());
  };
  const poster = async () => {
    if (!report || !assessment) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 900;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f5f8ff";
    ctx.fillRect(0, 0, 1200, 900);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(50, 50, 1100, 800, 28);
    ctx.fill();
    ctx.fillStyle = "#2563eb";
    ctx.font = "bold 23px Arial";
    ctx.fillText("KUGNI / CLAUDE NETWORK CHECK", 100, 120);
    ctx.fillStyle = "#14213d";
    ctx.font = "bold 42px Arial";
    ctx.fillText(
      t("Claude 环境检测报告", "Claude environment report"),
      100,
      197,
    );
    ctx.font = "bold 106px Arial";
    ctx.fillText(String(assessment.score ?? "—"), 100, 340);
    ctx.fillStyle = "#50617b";
    ctx.font = "26px Arial";
    ctx.fillText(
      t(
        `参考分 · 证据覆盖 ${assessment.coverage}%`,
        `Heuristic score · Evidence ${assessment.coverage}%`,
      ),
      290,
      318,
    );
    const lines = [
      `${t("出口 IP", "Exit IP")}: ${maskIP(report.exit.ip)}  ·  ${report.exit.countryCode || "—"}`,
      `${t("检测时间", "Checked")}: ${new Date(report.at).toISOString()}`,
      ...assessment.categories.map(
        (c) =>
          `${categoryNames[c.id][en ? 1 : 0]}: ${c.score ?? "—"} / ${c.maxScore} · ${t("覆盖", "coverage")} ${c.coverage}%`,
      ),
      ...(assessment.regionCapApplied
        ? [
            t(
              "地区规则：参考总分封顶 24",
              "Region rule: reference total capped at 24",
            ),
          ]
        : []),
    ];
    ctx.font = "25px Arial";
    lines.forEach((line, i) => ctx.fillText(line, 100, 410 + i * 45));
    ctx.fillStyle = "#64748b";
    ctx.font = "20px Arial";
    ctx.fillText(
      t(
        "仅为本次浏览器探测，不验证账号资格或 API 调用成功。",
        "Browser observations only; account eligibility and API calls are not verified.",
      ),
      100,
      775,
    );
    ctx.fillText("www.kugni.com/tools/claude-environment-check/", 100, 810);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = "kugni-claude-environment.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  };
  const probeGroups = [
    t("出口与 IP 情报", "Exit & IP intelligence"),
    t("国内线路对照", "Domestic route"),
    t("DNS 解析器", "DNS resolver"),
    t("IPv4 / IPv6", "IPv4 / IPv6"),
    "WebRTC UDP",
    t("连接对照", "Connectivity"),
    t("Anthropic 端点", "Anthropic endpoints"),
  ];
  const summaryCard = (summary: SharedReport) => (
    <div className="ce-snapshot">
      <div>
        <span className="ce-eyebrow">
          {t("脱敏摘要 · 非认证报告", "Redacted summary · Unverified")}
        </span>
        <h2>{t("Claude 环境检测摘要", "Claude environment summary")}</h2>
        <p>
          {summary.exit} · {summary.country} ·{" "}
          {new Date(summary.at).toLocaleString(en ? "en-US" : "zh-CN")}
        </p>
      </div>
      <strong>
        {summary.score ?? "—"}
        <small>
          {t(`覆盖 ${summary.coverage}%`, `${summary.coverage}% coverage`)}
        </small>
      </strong>
      <button
        className="ce-icon"
        onClick={() => setSnapshot(null)}
        aria-label={t("关闭摘要", "Close summary")}
      >
        <X size={18} />
      </button>
      <p className="ce-note">
        {summary.scoringRevision !== 4 &&
          t(
            "旧版规则评分，仅作历史记录，不代表当前检测结论。",
            "Legacy rule score for history only, not a current conclusion.",
          )}
        {t(
          "此摘要由分享者的浏览器生成，未经过服务端认证。完整证据请自行运行检测。",
          "This summary was generated in the sender's browser and is not server-verified. Run a check for your own evidence.",
        )}
      </p>
    </div>
  );
  return (
    <div className="ce-page" onClick={(e) => e.stopPropagation()}>
      <div className="container">
        <header className="ce-heading">
          <div className="ce-heading-icon">
            <ScanLine size={28} />
          </div>
          <div>
            <div className="ce-eyebrow">CLAUDE NETWORK CHECK</div>
            <h1>{tool.name}</h1>
            <p>{tool.intro}</p>
          </div>
          <span className="ce-private">
            <ShieldCheck size={15} />
            {t("无需 Key · IP 默认脱敏", "No Key · Masked IPs")}
          </span>
        </header>
        <section className="ce-launch">
          <div>
            <h2>
              {report
                ? t("换一条线路，再对照一次", "Compare after a network change")
                : t(
                    "你的 Claude 连接环境，检查一下就知道",
                    "Get a clearer picture of your Claude connection",
                  )}
            </h2>
            <p>
              {t(
                "7 组实时探针，查看出口、DNS、WebRTC 和官方端点的连接线索。",
                "Seven live probe groups for exit IP, DNS, WebRTC and official endpoint observations.",
              )}
            </p>
          </div>
          <div className="ce-actions">
            <button
              className="ce-button ce-primary"
              onClick={() => void start()}
              disabled={running}
            >
              {running ? (
                <LoaderCircle size={17} className="ce-spin" />
              ) : report ? (
                <RefreshCw size={17} />
              ) : (
                <Play size={17} />
              )}{" "}
              {running
                ? t(`检测中 ${progress}/7`, `Checking ${progress}/7`)
                : report
                  ? t("重新检测", "Run again")
                  : t("开始检测", "Start check")}
            </button>
            {running && (
              <button
                className="ce-button"
                onClick={() => {
                  controller.current?.abort();
                  setRunning(false);
                  setMessage(
                    t(
                      "已取消检测，未完成结果不保存。",
                      "Check cancelled. Incomplete results were not saved.",
                    ),
                  );
                }}
              >
                {t("取消", "Cancel")}
              </button>
            )}
            <button
              className="ce-button"
              onClick={() => setShowHistory(!showHistory)}
              aria-expanded={showHistory}
            >
              <History size={17} />
              {t("本机历史", "Local history")}
              <span className="ce-count">{history.length}</span>
            </button>
          </div>
          <div className="ce-probe-list">
            {probeGroups.map((name, i) => (
              <span key={name}>
                <span
                  className={running ? "ce-probe-dot ce-pulse" : "ce-probe-dot"}
                />
                {name}
              </span>
            ))}
          </div>
          {running && (
            <div
              className="ce-progress"
              role="progressbar"
              aria-label={t("检测进度", "Check progress")}
              aria-valuemin={0}
              aria-valuemax={7}
              aria-valuenow={progress}
            >
              <i style={{ width: `${(progress / 7) * 100}%` }} />
            </div>
          )}
          <p className="ce-note">
            <Info size={14} />
            {t(
              "点击后才会连接 IP 情报、ipify、DNS、STUN、百度及 Anthropic 探针服务，相关服务会看到你的请求 IP。不请求摄像头、麦克风或定位；时区、语言及少量字体可用性仅在本机分析。",
              "Only starting a check contacts IP intelligence, ipify, DNS, STUN, Baidu and Anthropic probe services, which can see your request IP. No camera, microphone or geolocation permissions. Timezone, language and a small font-availability check are analyzed locally.",
            )}
          </p>
        </section>
        <div className="ce-message" role="status" aria-live="polite">
          {message}
        </div>
        {showHistory && (
          <section className="ce-card ce-history">
            <div className="ce-card-heading">
              <h2>
                <History size={18} />
                {t("本机检测历史", "Local check history")}
              </h2>
              <button
                className="ce-text-button"
                onClick={() => {
                  setHistory([]);
                  try {
                    localStorage.removeItem(historyKey);
                  } catch {}
                }}
              >
                {t("清空历史", "Clear history")}
              </button>
            </div>
            <p className="ce-note">
              {t(
                "仅保存最近 10 份脱敏摘要，不保存完整 IP，不上传报告。",
                "Only the last 10 redacted summaries are stored locally. Full IPs and reports are not uploaded.",
              )}
            </p>
            {history.length ? (
              <div className="ce-history-rows">
                {history.map((row, i) => (
                  <button key={row.at + i} onClick={() => setSnapshot(row)}>
                    <span>
                      {new Date(row.at).toLocaleString(en ? "en-US" : "zh-CN")}
                    </span>
                    <span>
                      {row.exit} · {row.country}
                    </span>
                    <strong>
                      {row.score ?? "—"}
                      <small>
                        {row.scoringRevision === 4
                          ? " / 100"
                          : t(" · 旧版", " · legacy")}
                      </small>
                    </strong>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </div>
            ) : (
              <p>{t("还没有检测记录。", "No check history yet.")}</p>
            )}
          </section>
        )}
        {snapshot && summaryCard(snapshot)}
        {report && assessment ? (
          <section
            ref={resultRef}
            className={running ? "ce-report ce-report-stale" : "ce-report"}
            aria-label={t("环境检测报告", "Environment report")}
          >
            <div className="ce-report-toolbar">
              <div>
                <span className="ce-eyebrow">NETWORK REPORT</span>
                <h2>{t("网络体检报告", "Network check report")}</h2>
                <p>
                  {new Date(report.at).toLocaleString(en ? "en-US" : "zh-CN")} ·{" "}
                  {t("仅代表本次探测", "This run only")}
                  {running &&
                    t(
                      " · 正在重测，下方为上次结果",
                      " · Rechecking; previous results below",
                    )}
                </p>
              </div>
              <div className="ce-actions">
                <button
                  className="ce-button"
                  onClick={() => setShowIP(!showIP)}
                >
                  {showIP ? <EyeOff size={16} /> : <Eye size={16} />}{" "}
                  {showIP ? t("隐藏 IP", "Mask IPs") : t("显示 IP", "Show IPs")}
                </button>
                <button
                  className="ce-button ce-soft"
                  onClick={() => setSharing(true)}
                >
                  <Share2 size={16} />
                  {t("分享报告", "Share report")}
                </button>
              </div>
            </div>
            <p className="ce-evidence-boundary">
              <Info size={16} />
              {t(
                "真实网络请求 · 非 Claude 官方检测。IP 是访问 KUGNI 的出口；本页无法确认访问 Claude 的实际出口，也未执行登录或付费 API 调用。",
                "Real network requests, not an official Claude test. The IP is the exit toward KUGNI; this page cannot establish the exit toward Claude and does not perform login or paid API calls.",
              )}
            </p>
            <ClaudeReportSummary
              report={report}
              assessment={assessment}
              en={en}
              showIP={showIP}
              stable={stable}
            />
            <section className="ce-repair">
              <div className="ce-repair-icon">
                <Terminal size={22} />
              </div>
              <div>
                <span className="ce-eyebrow">AGENT REPAIR BRIEF</span>
                <h3>
                  {assessment.issues.length
                    ? t(
                        `${assessment.issues.length} 项待处理，交给 Agent 排查`,
                        `${assessment.issues.length} open findings for your Agent`,
                      )
                    : t("本次没有待处理项目", "No open repair findings")}
                </h3>
                <p>
                  {t(
                    "自动整理异常与待排查端点；提示词保持脱敏，先给方案，再由你确认修改。",
                    "Summarize findings and incomplete endpoints in a redacted prompt. Review the proposed changes first.",
                  )}
                </p>
                <div className="ce-repair-tags">
                  {assessment.issues.slice(0, 3).map((issue) => (
                    <span key={issue.id} data-tone={issue.severity || "info"}>
                      <i />
                      {issue.title}
                    </span>
                  ))}
                  {assessment.issues.length > 3 && (
                    <span>+{assessment.issues.length - 3}</span>
                  )}
                </div>
              </div>
              <button
                className="ce-button ce-primary"
                onClick={() => void copy(repairPrompt(report, en))}
              >
                <Copy size={16} />
                {t("复制修复 Prompt", "Copy repair prompt")}
              </button>
            </section>
            <div className="ce-details-grid">
              <section className="ce-card">
                <div className="ce-card-heading">
                  <h2>
                    <Globe2 size={19} />
                    {t("IP 属性与情报", "IP attributes & intelligence")}
                  </h2>
                  <span className="ce-tag">
                    {t("第三方证据", "Third-party evidence")}
                  </span>
                </div>
                <dl className="ce-data">
                  <div>
                    <dt>{t("KUGNI 出口", "KUGNI exit")}</dt>
                    <dd>{address(report.exit.ip)}</dd>
                  </div>
                  <div>
                    <dt>{t("归属地", "Location")}</dt>
                    <dd>
                      {[report.exit.country, report.exit.city]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("机构 / ASN", "Organization / ASN")}</dt>
                    <dd>
                      {val(report.exit.organization)}
                      {report.exit.asn ? ` · AS${report.exit.asn}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("网络性质", "Network type")}</dt>
                    <dd>{val(report.exit.networkType)}</dd>
                  </div>
                </dl>
                <div className="ce-flags">
                  {assessment.findings
                    .filter((f) => f.category === "quality-evidence")
                    .map((f) => (
                      <span key={f.id} className={`ce-flag ce-${f.state}`}>
                        {f.state === "pass" ? (
                          <Check size={13} />
                        ) : f.state === "warn" ? (
                          <TriangleAlert size={13} />
                        ) : (
                          <Info size={13} />
                        )}{" "}
                        {f.title}
                      </span>
                    ))}
                </div>
                <p className="ce-note">
                  {t("情报来源", "Sources")}:{" "}
                  {report.exit.sources
                    ?.map((s) => `${s.name} (${s.status})`)
                    .join(" · ") || t("不可用", "Unavailable")}
                  {report.exit.observedAt &&
                    ` · ${new Date(report.exit.observedAt).toLocaleString(en ? "en-US" : "zh-CN")}`}
                  {report.exit.cached
                    ? t(
                        " · 使用缓存（最多 15 分钟）",
                        " · Cached (up to 15 minutes)",
                      )
                    : t(" · 本次查询", " · Queried this run")}
                </p>
              </section>
              <section className="ce-card">
                <div className="ce-card-heading">
                  <h2>
                    <Network size={19} />
                    {t("DNS 与双栈路由", "DNS & dual-stack routes")}
                  </h2>
                </div>
                <dl className="ce-data">
                  <div>
                    <dt>IPv4</dt>
                    <dd>{address(report.ipv4)}</dd>
                  </div>
                  <div>
                    <dt>IPv6</dt>
                    <dd>{address(report.ipv6)}</dd>
                  </div>
                  <div>
                    <dt>{t("DNS 解析器", "DNS resolver")}</dt>
                    <dd>
                      {address(report.dns?.ip)}{" "}
                      {report.dns?.evidence?.countryCode || ""}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("国内线路对照", "Domestic route")}</dt>
                    <dd>{address(report.domestic?.ip)}</dd>
                  </div>
                </dl>
                <p className="ce-note">
                  {t(
                    "DNS 解析器不等于设备出口；地区差异只是路由线索。IPv6 不可用本身不扣分。",
                    "A DNS resolver is not the device exit. Region differences are routing clues. Unavailable IPv6 is not penalized.",
                  )}
                </p>
              </section>
              <section className="ce-card">
                <div className="ce-card-heading">
                  <h2>
                    <Wifi size={19} />
                    WebRTC UDP
                  </h2>
                  <span className="ce-tag">
                    {report.webrtc.ips.length
                      ? t("已发现候选", "Candidates found")
                      : t("证据不足", "Insufficient evidence")}
                  </span>
                </div>
                <dl className="ce-data">
                  <div>
                    <dt>{t("公网候选地址", "Public candidates")}</dt>
                    <dd>
                      {report.webrtc.ips.length
                        ? report.webrtc.ips.map((ip) => (
                            <span className="ce-ip-line" key={ip}>
                              {address(ip)}
                            </span>
                          ))
                        : t("未测得公网地址", "No public address observed")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("采集状态", "Collection")}</dt>
                    <dd>
                      {report.webrtc.state === "complete"
                        ? t("ICE 收集完成", "ICE gathering completed")
                        : t("受限或未完成", "Limited or incomplete")}
                    </dd>
                  </div>
                </dl>
                <p className="ce-note">
                  {t(
                    "仅创建数据通道，不启用音视频。未出现候选地址不能证明 WebRTC 无泄露。",
                    "Data-channel probing only, without audio/video. No observed candidate does not prove leak protection.",
                  )}
                </p>
              </section>
              <section className="ce-card">
                <div className="ce-card-heading">
                  <h2>
                    <Monitor size={19} />
                    {t("浏览器环境", "Browser environment")}
                  </h2>
                </div>
                <dl className="ce-data">
                  <div>
                    <dt>{t("浏览器时区", "Browser timezone")}</dt>
                    <dd>{val(report.environment.timezone)}</dd>
                  </div>
                  <div>
                    <dt>{t("IP 情报时区", "IP timezone")}</dt>
                    <dd>{val(report.exit.timezone)}</dd>
                  </div>
                  <div>
                    <dt>{t("首选语言", "Preferred language")}</dt>
                    <dd>{report.environment.languages.join(" · ")}</dd>
                  </div>
                  <div>
                    <dt>{t("常见字体弱信号", "Common-font signal")}</dt>
                    <dd>
                      {typeof report.environment.chineseFontCount === "number"
                        ? t(
                            `检测到 ${report.environment.chineseFontCount} 项`,
                            `${report.environment.chineseFontCount} observed`,
                          )
                        : t("未检测", "Not measured")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("安全上下文", "Secure context")}</dt>
                    <dd>
                      {report.environment.secure
                        ? "HTTPS / localhost"
                        : t(
                            "HTTP · 部分浏览器能力可能受限",
                            "HTTP · Some capabilities may be limited",
                          )}
                    </dd>
                  </div>
                </dl>
                <p className="ce-note">
                  {t(
                    "时区、语言及少量常见字体可用性只作本机一致性分析，不上传字体名单，不代表封号概率。",
                    "Timezone, language and a small common-font availability check are local consistency signals; no font list is uploaded and they do not predict account bans.",
                  )}
                </p>
              </section>
            </div>
            <section className="ce-card ce-endpoints">
              <div className="ce-card-heading">
                <h2>
                  <Activity size={19} />
                  {t("Anthropic 端点连接", "Anthropic endpoint connections")}
                </h2>
                <span className="ce-tag">
                  {t("来自当前浏览器", "From this browser")}
                </span>
              </div>
              <div className="ce-endpoint-grid">
                {report.endpoints.map((target) => (
                  <div key={target.name}>
                    <div className="ce-endpoint-title">
                      <span
                        className={
                          target.reachable
                            ? "ce-status-dot ce-connected"
                            : "ce-status-dot"
                        }
                      />
                      <strong>{target.name}</strong>
                      <span>
                        {target.reachable
                          ? t("连接已完成", "Connection completed")
                          : t("未完成", "Incomplete")}
                      </span>
                    </div>
                    <code>{new URL(target.url).hostname}</code>
                    <p>
                      {target.ms === null ? "—" : `${target.ms} ms`}
                      <small>
                        {t("浏览器探测耗时", "Browser probe duration")}
                      </small>
                    </p>
                  </div>
                ))}
              </div>
              <p className="ce-note">
                <Info size={14} />
                {t(
                  "跨域探针使用 no-cors，无法读取真实 HTTP 状态。API 的 401/403 也可能完成连接，因此本项不等于 API 调用或 OAuth 登录成功。",
                  "Cross-origin no-cors probes cannot read HTTP status. Even API 401/403 responses may complete a connection; this does not mean API invocation or OAuth login succeeded.",
                )}
              </p>
              <details className="ce-routing">
                <summary>
                  {t("查看连接对照", "View comparison probes")}
                  <ChevronDown size={16} />
                </summary>
                {report.routing.map((row) => (
                  <div key={row.name}>
                    <strong>{row.name}</strong>
                    <span>
                      {row.reachable
                        ? t("连接已完成", "Connection completed")
                        : t("未完成", "Incomplete")}
                    </span>
                    <span>{row.ms === null ? "—" : `${row.ms} ms`}</span>
                  </div>
                ))}
              </details>
            </section>
            <section className="ce-card ce-findings">
              <div className="ce-card-heading">
                <h2>
                  <ShieldCheck size={19} />
                  {t("逐项检查与处理建议", "Findings & recommendations")}
                </h2>
                <span className="ce-tag">
                  {assessment.findings.length} {t("项", "checks")}
                </span>
              </div>
              {assessment.findings.map((f) => (
                <details key={f.id}>
                  <summary>
                    <span
                      className={`ce-finding-symbol ce-${f.severity === "danger" ? "danger" : f.state}`}
                    >
                      {f.state === "pass" ? (
                        <Check size={15} />
                      ) : f.state === "warn" ? (
                        <TriangleAlert size={15} />
                      ) : (
                        <Info size={15} />
                      )}
                    </span>
                    <strong>{f.title}</strong>
                    <span
                      className={`ce-finding-state ce-${f.severity === "danger" ? "danger" : f.state}`}
                    >
                      {f.state === "pass"
                        ? t("已对照", "Checked")
                        : f.state === "warn"
                          ? t("需核对", "Review")
                          : f.state === "info"
                            ? t("参考", "Info")
                            : t("未知", "Unknown")}
                    </span>
                    <ChevronDown size={15} />
                  </summary>
                  <div>
                    <p>{f.detail}</p>
                    {f.fix && (
                      <p className="ce-fix">
                        <ArrowRight size={14} />
                        {f.fix}
                      </p>
                    )}
                  </div>
                </details>
              ))}
              <p className="ce-note">
                {t(
                  "参照公开扣分方法：地区 25 分、IP 纯净度 35 分、防泄露 15 分、环境一致 15 分、分流路径 10 分。逐项扣分后相加；字体与语言仅为弱一致性信号，未知不视为通过。端点连接结果独立展示，不会隐藏环境参考分；环境证据不足 50% 不计算总分，不足 75% 不评级，地区不支持时参考总分最高 24。不同情报源与地区分类仍可能产生差值。",
                  "Reference-style deductions: region 25 points, IP quality 35, leak checks 15, consistency 15, routing 10. Category points are summed after deductions. Font and language are weak consistency signals; unknown is not a pass. Endpoint results are independent and do not hide environment scores. No total below 50% environment coverage, no grade below 75%; unsupported regions cap the reference total at 24. Different intelligence and region classifications can produce different scores.",
                )}{" "}
                <a
                  href="https://www.anthropic.com/supported-countries"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t(
                    "官方支持地区政策（核对于 2026-12-03）",
                    "Official region policy (checked 2026-12-03)",
                  )}
                </a>
              </p>
            </section>
            {!!report.attempts?.length && (
              <NetworkProbeEvidence attempts={report.attempts} english={en} />
            )}
          </section>
        ) : (
          !running && (
            <section className="ce-empty">
              <div className="ce-empty-visual">
                <span />
                <span />
                <span />
                <ShieldCheck size={38} />
              </div>
              <h2>{t("开始一次环境体检", "Start an environment check")}</h2>
              <p>
                {t(
                  "无需登录，也不用填写 API Key。检测结果会在这里逐项展开。",
                  "No login or API Key needed. Your evidence and findings will appear here.",
                )}
              </p>
              <div>
                <span>
                  <Check size={15} />
                  {t("浏览器真实探测", "Real browser probes")}
                </span>
                <span>
                  <Check size={15} />
                  {t("报告默认脱敏", "Redacted by default")}
                </span>
                <span>
                  <Check size={15} />
                  {t("本机历史记录", "Local history")}
                </span>
              </div>
            </section>
          )
        )}
        {running && !report && (
          <section className="ce-loading">
            <LoaderCircle className="ce-spin" size={34} />
            <h2>
              {t(
                "正在并行检查你的连接环境",
                "Checking your connections in parallel",
              )}
            </h2>
            <p>
              {t(
                "单项服务受限不会阻止其他结果，通常十几秒内完成。",
                "An unavailable probe will not block the others. Most checks finish in a few seconds.",
              )}
            </p>
          </section>
        )}
        <section className="ce-terminal">
          <div>
            <h2>
              <Terminal size={19} />
              {t("终端也测一下，和浏览器对照", "Compare with your terminal")}
            </h2>
            <p>
              {t(
                "浏览器无法读取 Claude Code 的代理或环境变量。请在运行 Claude Code 的终端自行执行以下只读命令。",
                "The browser cannot inspect Claude Code's proxy or environment variables. Run this read-only command in the terminal that runs Claude Code.",
              )}
            </p>
          </div>
          <div className="ce-code">
            <code>{terminal}</code>
            <button
              className="ce-icon"
              aria-label={t("复制终端命令", "Copy terminal command")}
              onClick={() => void copy(terminal)}
            >
              <Copy size={17} />
            </button>
          </div>
          <p className="ce-note">
            {t(
              "命令只检查到 KUGNI 的出口，不等于 Claude API 成功。需要自有代理时，可按实际配置使用 HTTPS_PROXY / HTTP_PROXY；本页不会自动更改配置。",
              "This command checks the exit toward KUGNI, not Claude API success. If you use a proxy, configure HTTPS_PROXY / HTTP_PROXY for your actual setup. This page does not change settings.",
            )}
          </p>
        </section>
      </div>
      <div
        dangerouslySetInnerHTML={{
          __html: renderToolGuide(detectorPath, locale),
        }}
      />
      <dialog
        ref={shareDialog}
        className="ce-share-dialog"
        onClose={() => setSharing(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSharing(false);
        }}
      >
        <div className="ce-card-heading">
          <h2>
            <Share2 size={19} />
            {t("分享环境检测", "Share environment check")}
          </h2>
          <button
            className="ce-icon"
            onClick={() => setSharing(false)}
            aria-label={t("关闭分享", "Close sharing")}
          >
            <X size={19} />
          </button>
        </div>
        <p>
          {t(
            "分享链接、海报和修复提示词始终脱敏，与你是否显示完整 IP 无关。",
            "Links, posters and repair prompts always remain redacted, even when full IPs are visible.",
          )}
        </p>
        {report && (
          <div className="ce-share-summary">
            <strong>
              {assessment?.score ?? "—"} <small>/ 100</small>
            </strong>
            <span>
              {maskIP(report.exit.ip)} · {report.exit.countryCode || "—"}
            </span>
          </div>
        )}
        <div className="ce-share-options">
          <button className="ce-button ce-primary" onClick={shareLink}>
            <Copy size={17} />
            {t("复制分享链接", "Copy share link")}
          </button>
          <button className="ce-button" onClick={() => void poster()}>
            <ArrowDownToLine size={17} />
            {t("下载分享海报", "Download poster")}
          </button>
        </div>
        <p className="ce-note">
          {t(
            "链接只包含脱敏摘要，不上传完整报告，不包含原始 IP。摘要未经过服务端认证。",
            "The link contains a redacted, unverified summary; no raw IPs or full reports are uploaded.",
          )}
        </p>
        <div role="status" className="ce-message">
          {message}
        </div>
      </dialog>
    </div>
  );
}
