"use client";
import { useEffect, useMemo, useState } from "react";
import { AdvertisingCard, HomeSponsorBanner } from "./advertising-card";
import {
  adLabels,
  adPositions,
  type Advertisement,
  type AdPosition,
} from "@/lib/advertising";
import { api } from "@/lib/client-api";
import { createPresentation } from "@/presentation/render.mjs";
import type { Catalog, Station } from "@/lib/types";
import "@/presentation/approved.css";

export function AdvertisingPreview({
  ad,
  station,
}: {
  ad: Advertisement;
  station?: Station | null;
}) {
  const [mobile, setMobile] = useState(false),
    [selected, select] = useState<AdPosition>("list_top"),
    [catalog, setCatalog] = useState<Catalog | null>(null);
  const positions = adPositions(ad.placement),
    position = positions.includes(selected) ? selected : positions[0];
  useEffect(() => {
    if (position === "rank_top")
      api<Catalog>("/public/catalog/")
        .then(setCatalog)
        .catch(() => {});
  }, [position]);
  const rank = useMemo(() => {
    if (!station || !catalog || position !== "rank_top") return "";
    const presentation = createPresentation(
      {
        path: "/",
        query: "",
        catalog,
        stations: [station],
        pricing: { items: [], source: [] },
        reports: [],
        plans: [],
        content: { page: null, seo: null, article: null },
      },
      {},
    );
    const site = {
      ...presentation.window.KUGNI_SOURCE.sites[0],
      promotion: ad,
    };
    return presentation.finalize(presentation.templates.siteTable([site]));
  }, [station, catalog, position, ad]);
  return (
    <section className="advert-preview" aria-label="广告实时预览">
      <div className="advert-preview-controls">
        <button
          type="button"
          aria-pressed={!mobile}
          onClick={() => setMobile(false)}
        >
          电脑
        </button>
        <button
          type="button"
          aria-pressed={mobile}
          onClick={() => setMobile(true)}
        >
          手机
        </button>
        {positions.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={position === p}
            onClick={() => select(p)}
          >
            {adLabels[p]}
          </button>
        ))}
      </div>
      <div
        className={`advert-preview-scene${mobile ? " is-phone" : ""}`}
        onClick={(e) => {
          if ((e.target as Element).closest("a")) e.preventDefault();
        }}
      >
        {position === "home_sponsor" ? (
          <>
            <div className="advert-preview-nav">
              <b>KUGNI</b>
              <span>发现 · 模型 · 检测</span>
            </div>
            <div className="public-site advert-home-preview" data-theme="light">
              <strong>API 中转站检测与排名</strong>
              <div className="home-hero-sponsor">
                <HomeSponsorBanner ad={ad} />
              </div>
            </div>
          </>
        ) : position === "rank_top" ? (
          rank ? (
            <div
              className="public-site advert-rank-preview"
              data-theme="light"
              dangerouslySetInnerHTML={{ __html: rank }}
            />
          ) : (
            <div className="advert-preview-background">
              填写已收录站点的跳转地址后，显示真实榜单行
            </div>
          )
        ) : position === "sponsor" ? (
          <>
            <div className="advert-preview-nav">
              <b>KUGNI</b>
              <span>发现 · 模型 · 检测</span>
            </div>
            {mobile && (
              <AdvertisingCard ad={ad} position={position} preview mobile />
            )}
            <div className="advert-preview-background">网站正文区域</div>
            {!mobile && (
              <div className="advert-preview-corner">
                <AdvertisingCard ad={ad} position={position} preview />
              </div>
            )}
          </>
        ) : position === "list_header" ? (
          <>
            <div className="catalog-list-heading advert-list-heading-preview">
              <div>
                <strong>API 中转站列表</strong>
                <p>按模型、报价和渠道状态查看服务商。</p>
              </div>
              <div className="partner-list-header">
                <AdvertisingCard ad={ad} position={position} preview imageOnly />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="partner-section-title">
              {position === "footer"
                ? "正文结束 · 页脚导航之前"
                : "列表顶部 · 赞助推荐"}
            </div>
            <div
              className={"partner-card-preview" + (mobile ? " is-mobile" : "")}
            >
              <AdvertisingCard
                ad={ad}
                position={position}
                preview
                mobile={false}
              />
            </div>
          </>
        )}
      </div>
      <div className="advert-preview-caption">
        <div>
          {ad.start || "开始日期"} 00:00 → {ad.end || "到期日期"}{" "}
          00:00（北京时间，不包含到期当天）
        </div>
        <div>跳转：{ad.target || "尚未填写"}</div>
        <div>仅预览，不保存、不跳转、不计曝光或点击。</div>
      </div>
    </section>
  );
}
