"use client";

import { Icon } from "./ui";

export type Announcement = {
  name?: string;
  body?: string;
  date?: string;
  icon?: string;
  theme?: string;
  buttonText?: string;
  buttonUrl?: string;
  scope?: string;
  version?: string;
  delaySeconds?: number;
  repeatMode?: string;
  repeatHours?: number;
};

export function AnnouncementCard({
  value,
  onDismiss,
  preview = false,
  translate = (s) => s,
  link = (s) => s,
}: {
  value: Announcement;
  onDismiss?: () => void;
  preview?: boolean;
  translate?: (s: string) => string;
  link?: (s: string) => string;
}) {
  const t = translate;
  const icon = /^\/uploads\/[a-f0-9]{32}\.webp$/.test(value.icon || "")
    ? value.icon
    : "/favicon.svg";
  return (
    <article className="announcement-card" data-tone={value.theme || "品牌蓝"}>
      <header>
        <button
          type="button"
          className="announcement-close"
          aria-label={t("关闭公告")}
          onClick={onDismiss}
        >
          <Icon name="close" size={18} />
        </button>
        <span className="announcement-mark">
          <img src={icon} alt="" width={36} height={36} />
        </span>
        <span className="announcement-eyebrow">{t("网站公告")}</span>
        <h2 id={preview ? undefined : "site-announcement-title"}>
          {t(value.name || "公告标题")}
        </h2>
        {value.date && <time>{value.date}</time>}
      </header>
      <div className="announcement-copy">
        <p>{t(value.body || "公告正文将在这里展示。")}</p>
        <div className="announcement-actions">
          <button type="button" onClick={onDismiss}>
            {t("知道了")}
          </button>
          {value.buttonText &&
            value.buttonUrl &&
            (preview ? (
              <button type="button" className="announcement-primary">
                {t(value.buttonText)}
              </button>
            ) : (
              <a
                className="announcement-primary"
                href={link(value.buttonUrl)}
                onClick={onDismiss}
              >
                {t(value.buttonText)}
              </a>
            ))}
        </div>
      </div>
    </article>
  );
}
