"use client";
import { useEffect, useRef, useState } from "react";
import { api, send } from "@/lib/client-api";
import { copyText } from "@/lib/clipboard.mjs";
import { useAuth } from "./providers";
import { Icon } from "./ui";
import { createLocalizer } from "@/presentation/localization.mjs";
import "@/styles/lottery.css";

export interface LotteryRound {
  id: string;
  name: string;
  description: string;
  mode: string;
  phase: string;
  prizeName: string;
  prizeValue: string;
  prizeCount: number;
  cost: number;
  perUserLimit: number;
  startsAt: string;
  closesAt: string;
  drawAt: string;
  publishAt: string;
  participantCount: number;
  totalTickets: number;
  seedCommitment: string;
  seed?: string;
  drawnAt?: string;
  entryDigest?: string;
  winners?: { ticket: number; participant: string; prizeName: string }[];
}
export interface LotteryData {
  current: LotteryRound | null;
  history: LotteryRound[];
  serverTime: string;
}
interface Entry {
  id: string;
  roundId: string;
  name: string;
  tickets: number[];
  cost: number;
  status: string;
  createdAt: string;
  prizes: {
    ticket: number;
    prizeName: string;
    delivery: string;
    code: string;
  }[];
}
interface Mine {
  balance: number;
  entries: Entry[];
}
const timestamp = (v: string) =>
  Date.parse(/[Zz]|[+-]\d\d:\d\d$/.test(v) ? v : v + "+08:00");

export function LotteryPage({
  initial,
  locale,
  translations,
}: {
  initial?: LotteryData;
  locale: string;
  translations?: Record<string, string>;
}) {
  const { user, loading } = useAuth(),
    en = locale === "en";
  const t = (zh: string, english: string) => (en ? english : zh);
  const tr = createLocalizer(locale, translations).text;
  const [data, setData] = useState(initial),
    [mine, setMine] = useState<Mine>(),
    [tab, setTab] = useState("current"),
    [quantity, setQuantity] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [clock, setClock] = useState(initial ? timestamp(initial.serverTime) : 0);
  const currentId = useRef(""),
    request = useRef(""),
    generation = useRef(0);
  const round = data?.current;
  const localLink = (path: string) => (en ? "/en" : "") + path;
  const format = (value: string) =>
    new Date(timestamp(value)).toLocaleString(en ? "en-GB" : "zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  async function refresh(id = currentId.current) {
    const next = await api<LotteryData>(
      "/public/lottery/" + (id ? "?round_id=" + encodeURIComponent(id) : ""),
      { cache: "no-store" },
    );
    setData(next);
    setClock(timestamp(next.serverTime));
  }
  useEffect(() => {
    let alive = true;
    const cycle = () => refresh().catch(() => {});
    cycle();
    const timer = window.setInterval(() => {
      if (!document.hidden) cycle();
    }, 15000);
    const tick = window.setInterval(() => {
      if (alive) setClock((v) => v + 1000);
    }, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => {
    const version = ++generation.current;
    setMine(undefined);
    if (!user) return;
    const load = () =>
      api<Mine>("/member/lottery/")
        .then((v) => {
          if (version === generation.current) setMine(v);
        })
        .catch((e) => setError(e.message));
    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, 15000);
    return () => {
      clearInterval(timer);
      generation.current++;
    };
  }, [user?.id]);
  const owned = (mine?.entries || []).filter(
    (entry) => entry.roundId === round?.id,
  );
  const tickets = owned.flatMap((entry) => entry.tickets);
  const remaining = Math.max(0, (round?.perUserLimit || 0) - tickets.length);
  const cost = round?.mode === "演示活动" ? 0 : round?.cost || 0;
  const phase = !round
    ? ""
    : round.phase === "报名进行中" && clock >= timestamp(round.closesAt)
      ? "等待开奖"
      : round.phase;
  const phaseLabel = (value: string) =>
    en
      ? (
          {
            报名进行中: "Open",
            未开始: "Upcoming",
            等待开奖: "Awaiting draw",
            待公开: "Awaiting results",
            已开奖: "Drawn",
            已取消: "Cancelled",
          } as Record<string, string>
        )[value] || value
      : value;
  const deadline = round
    ? Math.max(
        0,
        timestamp(
          phase === "未开始"
            ? round.startsAt
            : phase === "报名进行中"
              ? round.closesAt
              : round.drawAt,
        ) - clock,
      )
    : 0;
  const countdown = [
    Math.floor(deadline / 3600000),
    Math.floor(deadline / 60000) % 60,
    Math.floor(deadline / 1000) % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  async function enter() {
    if (!round || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    request.current ||= crypto.randomUUID();
    try {
      const result = await send<{ tickets: number[] }>(
        `/member/lottery/${round.id}/enter/`,
        { quantity, requestId: request.current },
      );
      request.current = "";
      setMessage(
        t("参与成功，你的编号：", "Entry confirmed. Tickets: ") +
          result.tickets.map((v) => "#" + v).join("、"),
      );
      await Promise.all([
        refresh(),
        api<Mine>("/member/lottery/").then(setMine),
      ]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="container page lottery-page">
      <header className="lottery-heading">
        <div>
          <span className="lottery-eyebrow">
            KUGNI · {t("免费资源", "Free resources")}
          </span>
          <h1>
            {t("免费抽奖", "Free giveaways")}
            <span>
              <Icon name="sparkles" size={16} />
              {t("好福利，一起分享", "Good things, shared")}
            </span>
          </h1>
          <p>
            {t(
              "参与 AI 额度抽奖，查看你的抽奖编号、中奖记录和每轮公开结果。",
              "Join AI credit draws and track your tickets, prizes and published results.",
            )}
          </p>
        </div>
        <a className="lottery-points" href={localLink("/account/points/")}>
          <Icon name="coins" size={20} />
          <span>
            {t("我的积分", "My points")}
            <b>{user ? (mine?.balance ?? "—") : "—"}</b>
          </span>
          <span>↗</span>
        </a>
      </header>
      <nav
        className="lottery-sections"
        aria-label={t("免费资源入口", "Resource sections")}
      >
        <a href={localLink("/free-resources/")}>
          {t("免费羊毛", "Free offers")}
        </a>
        <a href={localLink("/free-resources/giveaways/")} aria-current="page">
          {t("免费抽奖", "Giveaways")}
        </a>
        <a href={localLink("/free-resources/redeem-codes/")}>
          {t("免费兑换码", "Redemption codes")}
        </a>
      </nav>
      {round?.mode === "演示活动" && (
        <div className="lottery-demo">
          <Icon name="shield" size={17} />
          <span>
            {t(
              "演示活动：可以体验报名与抽奖编号，不扣积分，不发放真实奖品。",
              "Demo round: try entering and receiving tickets. No points are deducted and no real prizes are issued.",
            )}
          </span>
        </div>
      )}
      <div
        className="lottery-tabs"
        role="tablist"
        aria-label={t("抽奖记录", "Lottery views")}
      >
        {[
          ["current", t("当前轮次", "Current round")],
          ["mine", t("我的记录", "My entries")],
          ["history", t("历史开奖", "Past results")],
        ].map(([key, label]) => (
          <button
            key={key}
            id={"lottery-tab-" + key}
            role="tab"
            aria-selected={tab === key}
            aria-controls="lottery-panel"
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="status" className="lottery-feedback">
        {message}
      </div>
      {error && (
        <p className="lottery-error" role="alert">
          {error}
        </p>
      )}
      <div
        id="lottery-panel"
        role="tabpanel"
        aria-labelledby={"lottery-tab-" + tab}
      >
        {tab === "current" &&
          (round ? (
            <>
              <section className="lottery-pool">
                <div className="lottery-pool-top">
                  <div>
                    <span
                      className={
                        "lottery-phase " + (phase === "已开奖" ? "drawn" : "")
                      }
                    >
                      {phaseLabel(phase)}
                    </span>
                    <h2>{tr(round.name)}</h2>
                    <p>{tr(round.description)}</p>
                  </div>
                  <div className="lottery-countdown">
                    <span>
                      {phase === "报名进行中"
                        ? t("距离报名截止", "Entries close in")
                        : phase === "未开始"
                          ? t("距离开始", "Opens in")
                          : t("开奖时间 · 北京时间", "Draw time · Beijing")}
                    </span>
                    <strong>
                      {["报名进行中", "未开始"].includes(phase)
                        ? countdown
                        : format(round.drawAt)}
                    </strong>
                  </div>
                </div>
                <div className="lottery-stats">
                  {[
                    [
                      t("奖品数量", "Prizes"),
                      `${round.prizeCount}`,
                      tr(round.prizeName),
                    ],
                    [
                      t("单份奖品", "Each prize"),
                      tr(round.prizeValue),
                      round.mode === "演示活动"
                        ? t("仅供体验", "Demo only")
                        : t("以活动规则为准", "Subject to round rules"),
                    ],
                    [
                      t("当前参与", "Participants"),
                      String(round.participantCount),
                      t("人", "people"),
                    ],
                    [
                      t("总抽奖份额", "Total tickets"),
                      String(round.totalTickets),
                      t("每个编号独立参与开奖", "Each ticket enters the draw"),
                    ],
                  ].map(([label, value, note]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                      <small>{note}</small>
                    </div>
                  ))}
                </div>
              </section>
              <div className="lottery-columns">
                <section className="lottery-card">
                  <h2>
                    <Icon name="ticket" size={20} />
                    {t("我的抽奖", "My tickets")}
                  </h2>
                  <div className="lottery-personal">
                    <div>
                      <span>{t("当前积分", "Points")}</span>
                      <b>{mine?.balance ?? "—"}</b>
                    </div>
                    <div>
                      <span>{t("本轮已参与", "Entries this round")}</span>
                      <b>
                        {tickets.length} / {round.perUserLimit}
                      </b>
                    </div>
                    <div>
                      <span>{t("每次消耗", "Points per ticket")}</span>
                      <b>
                        {cost} <small>{t("积分", "pts")}</small>
                      </b>
                    </div>
                  </div>
                  <h3>{t("我的编号", "Your ticket numbers")}</h3>
                  <div className="lottery-tickets">
                    {tickets.length ? (
                      tickets.map((ticket) => (
                        <span key={ticket}>
                          #{String(ticket).padStart(5, "0")}
                        </span>
                      ))
                    ) : (
                      <p>
                        {t(
                          "还没有抽奖编号，参与后将在这里显示。",
                          "Your tickets will appear here after you enter.",
                        )}
                      </p>
                    )}
                  </div>
                  {!user ? (
                    <a
                      className="lottery-primary"
                      href={localLink(
                        "/auth/login/?next=" +
                          encodeURIComponent(
                            localLink("/free-resources/giveaways/"),
                          ),
                      )}
                    >
                      {loading
                        ? t("加载账户…", "Loading account…")
                        : t("登录后参与", "Sign in to enter")}
                    </a>
                  ) : (
                    <div className="lottery-enter">
                      <label>
                        {t("参与份数", "Tickets")}
                        <input
                          aria-label={t("参与份数", "Number of tickets")}
                          type="number"
                          min={1}
                          max={Math.max(1, remaining)}
                          value={quantity}
                          disabled={
                            busy || phase !== "报名进行中" || remaining === 0
                          }
                          onChange={(e) => {
                            setQuantity(
                              Math.max(
                                1,
                                Math.min(
                                  remaining || 1,
                                  Number(e.target.value) || 1,
                                ),
                              ),
                            );
                            request.current = "";
                          }}
                        />
                      </label>
                      <button
                        className="lottery-primary"
                        disabled={
                          busy ||
                          !mine ||
                          phase !== "报名进行中" ||
                          remaining === 0 ||
                          quantity * cost > (mine?.balance || 0)
                        }
                        onClick={enter}
                      >
                        {busy
                          ? t("正在参与…", "Entering…")
                          : remaining === 0
                            ? t("已达到本轮上限", "Entry limit reached")
                            : phase !== "报名进行中"
                              ? phaseLabel(phase)
                              : t("立即参与抽奖", "Enter the draw")}{" "}
                        <span>↗</span>
                      </button>
                    </div>
                  )}
                  <p className="lottery-hint">
                    {round.mode === "演示活动"
                      ? t(
                          "此轮是演示，参与不扣除积分，中奖也不会发放真实权益。",
                          "This is a demo. Entry is free and prizes have no real value.",
                        )
                      : t(
                          `本次消耗 ${cost * quantity} 积分。每个编号机会相同，不保证中奖；活动取消后退回所扣积分。`,
                          `This entry costs ${cost * quantity} points. Each ticket has equal odds; winning is not guaranteed. Cancelled rounds refund deducted points.`,
                        )}
                  </p>
                  {user && !!mine && quantity * cost > mine.balance && (
                    <a
                      className="lottery-text-link"
                      href={localLink("/account/points/")}
                    >
                      {t(
                        "积分不足，去完成积分任务 →",
                        "Not enough points. View points tasks →",
                      )}
                    </a>
                  )}
                </section>
                <section className="lottery-card">
                  <h2>
                    <Icon name="list" size={20} />
                    {t("本轮规则", "Round rules")}
                  </h2>
                  <dl className="lottery-rules">
                    {[
                      [
                        t("每人参与上限", "Per-person limit"),
                        `${round.perUserLimit} ${t("份", "tickets")}`,
                      ],
                      [t("报名开始", "Entries open"), format(round.startsAt)],
                      [t("报名截止", "Entries close"), format(round.closesAt)],
                      [t("开奖时间", "Draw time"), format(round.drawAt)],
                      [
                        t("结果公开", "Results published"),
                        format(round.publishAt),
                      ],
                      [
                        t("时间口径", "Time zone"),
                        t("北京时间 UTC+8", "Beijing UTC+8"),
                      ],
                      [
                        t("随机来源", "Random source"),
                        t(
                          "服务器安全随机种子，开奖后公开",
                          "Secure server seed, revealed after draw",
                        ),
                      ],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <details className="lottery-proof">
                    <summary>
                      {t("公平性与开奖校验", "Fairness and verification")}
                    </summary>
                    <p>
                      {t(
                        "报名开始前提交种子哈希，报名后锁定规则。开奖按种子、参与摘要和编号的 SHA-256 排序选取中奖编号。",
                        "A seed commitment is published before entry. Rules lock once entries exist. Tickets are ranked by SHA-256 of the revealed seed, entry digest and ticket number.",
                      )}
                    </p>
                    <span>{t("种子承诺", "Seed commitment")}</span>
                    <code>{round.seedCommitment}</code>
                    {round.seed && (
                      <>
                        <span>{t("公开种子", "Revealed seed")}</span>
                        <code>{round.seed}</code>
                        <span>{t("参与摘要", "Entry digest")}</span>
                        <code>{round.entryDigest}</code>
                        <a
                          href={`/api/v1/public/lottery/${round.id}/proof/`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t(
                            "查看公开校验数据 ↗",
                            "View verification data ↗",
                          )}
                        </a>
                      </>
                    )}
                  </details>
                </section>
              </div>
              {round.winners && (
                <section className="lottery-card lottery-results">
                  <h2>{t("本轮开奖结果", "Round results")}</h2>
                  {round.winners.length ? (
                    round.winners.map((winner) => (
                      <div className="lottery-winner" key={winner.ticket}>
                        <span>✦</span>
                        <b>#{String(winner.ticket).padStart(5, "0")}</b>
                        <span>{winner.participant}</span>
                        <strong>{tr(winner.prizeName)}</strong>
                      </div>
                    ))
                  ) : (
                    <p>
                      {t(
                        "本轮无人参与，无中奖编号。",
                        "No entries were received for this round.",
                      )}
                    </p>
                  )}
                </section>
              )}
            </>
          ) : (
            <section className="lottery-empty">
              <Icon name="gift" size={32} />
              <h2>{t("暂无开放轮次", "No open round")}</h2>
              <p>
                {t(
                  "活动发布后会在这里展示奖池与参与方式。",
                  "Published rounds will appear here with prizes and entry rules.",
                )}
              </p>
            </section>
          ))}
        {tab === "mine" && (
          <section className="lottery-card lottery-records">
            <h2>{t("我的参与记录", "My entries")}</h2>
            {!user ? (
              <a
                className="lottery-primary"
                href={localLink(
                  "/auth/login/?next=" +
                    encodeURIComponent(localLink("/free-resources/giveaways/")),
                )}
              >
                {t("登录查看记录", "Sign in to view entries")}
              </a>
            ) : !mine ? (
              <p>{t("正在加载…", "Loading…")}</p>
            ) : mine.entries.length ? (
              mine.entries.map((entry) => (
                <article key={entry.id}>
                  <div>
                    <h3>{tr(entry.name)}</h3>
                    <span>
                      {format(entry.createdAt)} · {entry.cost}{" "}
                      {t("积分", "points")} · {entry.status}
                    </span>
                  </div>
                  <div className="lottery-tickets">
                    {entry.tickets.map((ticket) => (
                      <span key={ticket}>
                        #{String(ticket).padStart(5, "0")}
                      </span>
                    ))}
                  </div>
                  {entry.prizes.map((prize) => (
                    <div className="lottery-prize" key={prize.ticket}>
                      <b>✦ {tr(prize.prizeName)}</b>
                      <span>{prize.delivery}</span>
                      {prize.code && (
                        <>
                          <code>{prize.code}</code>
                          <button
                            onClick={async () => {
                              try {
                                await copyText(prize.code);
                                setMessage(t("兑换码已复制", "Code copied"));
                              } catch {
                                setError(
                                  t(
                                    "复制失败，请手动复制",
                                    "Copy failed. Please copy manually.",
                                  ),
                                );
                              }
                            }}
                          >
                            {t("复制兑换码", "Copy prize code")}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </article>
              ))
            ) : (
              <p>
                {t("你还没有参与记录。", "You have not entered a round yet.")}
              </p>
            )}
          </section>
        )}
        {tab === "history" && (
          <section className="lottery-card lottery-history">
            <h2>{t("历史开奖", "Past results")}</h2>
            {data?.history.length ? (
              data.history.map((item) => (
                <article key={item.id}>
                  <div>
                    <h3>
                      {tr(item.name)}
                      {item.mode === "演示活动" && (
                        <small>{t("演示", "Demo")}</small>
                      )}
                    </h3>
                    <p>
                      {format(item.drawAt)} · {phaseLabel(item.phase)} ·{" "}
                      {item.totalTickets} {t("份参与", "tickets")}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      try {
                        currentId.current = item.id;
                        await refresh(item.id);
                        setTab("current");
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    }}
                  >
                    {t("查看结果", "View results")} →
                  </button>
                </article>
              ))
            ) : (
              <p>
                {t(
                  "暂无历史开奖，已结算的轮次会自动归档。",
                  "Settled rounds will be archived here.",
                )}
              </p>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
