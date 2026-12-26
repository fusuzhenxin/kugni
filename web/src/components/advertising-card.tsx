"use client";
import { useEffect, useState } from "react";
import type { Advertisement, AdPosition } from "@/lib/advertising";
import "@/styles/advertising.css";

export function HomeSponsorBanner({
  ad,
  href,
  english = false,
}: {
  ad: Advertisement;
  href?: string;
  english?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [ad.creative]);
  const label = english ? "Sponsored" : "赞助";
  const name = ad.name || (english ? "Brand name" : "品牌名称");
  const content = (
    <>
      {ad.creative && !broken ? (
        <img src={ad.creative} alt={name} onError={() => setBroken(true)} />
      ) : (
        <span className="home-sponsor-fallback">
          <strong>{name}</strong>
          <span>{ad.description || (english ? "Visit website ↗" : "了解服务 ↗")}</span>
          {!href && broken && <span role="status">图片加载失败</span>}
        </span>
      )}
      <small className="home-sponsor-badge">{label}</small>
    </>
  );
  return href ? (
    <a
      className="home-sponsor-live"
      data-partner-id={ad.id}
      data-partner-position="home_sponsor"
      href={href}
      target="_blank"
      rel="sponsored nofollow noopener noreferrer"
    >
      {content}
    </a>
  ) : (
    <div className="home-sponsor-live">{content}</div>
  );
}

export function AdvertisingCard({
  ad,
  position,
  preview = false,
  mobile = false,
  href,
  close,
  english = false,
  imageOnly = false,
}: {
  ad: Advertisement;
  position: AdPosition;
  preview?: boolean;
  mobile?: boolean;
  href?: string;
  close?: () => void;
  english?: boolean;
  imageOnly?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [ad.creative]);
  const content = (
    <>
      <div className="partner-media">
        {ad.creative && !broken ? (
          <img
            src={ad.creative}
            alt=""
            loading={preview ? "eager" : "lazy"}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="partner-initial">
            {(ad.name || "K").slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="partner-label">{english ? "Sponsored" : "赞助"}</span>
      </div>
      {!imageOnly && <div className="partner-copy">
        <strong>{ad.name || (english ? "Brand name" : "品牌名称")}</strong>
        {ad.description && <p>{ad.description}</p>}
        {ad.body && <small>{ad.body}</small>}
        {position === "sponsor" && (
          <span className="partner-visit">
            {english ? "Visit website" : "访问站点"} <span aria-hidden>↗</span>
          </span>
        )}
      </div>}
    </>
  );
  return (
    <article
      className={`partner-card partner-${position}${mobile ? " partner-mobile" : ""}${imageOnly ? " partner-image-only" : ""}`}
      data-partner-id={preview ? undefined : ad.id}
      data-partner-position={preview ? undefined : position}
    >
      {close && (
        <button
          className="partner-close"
          onClick={close}
          type="button"
          aria-label={english ? "Close advertisement" : "关闭广告"}
        >
          ×
        </button>
      )}
      {preview ? (
        <div className="partner-link" aria-label="广告预览">
          {content}
        </div>
      ) : (
        <a
          className="partner-link"
          href={href}
          target="_blank"
          rel="sponsored nofollow noopener noreferrer"
        >
          {content}
        </a>
      )}
      {preview && broken && (
        <span className="partner-media-error" role="status">
          图片加载失败，已显示品牌占位
        </span>
      )}
    </article>
  );
}
