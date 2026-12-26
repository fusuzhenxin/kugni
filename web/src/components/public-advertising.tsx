"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client-api";
import {
  adHref,
  adIdentity,
  emptyAds,
  showsListTopAds,
  type AdConfiguration,
} from "@/lib/advertising";
import { AdvertisingCard, HomeSponsorBanner } from "./advertising-card";

export function useAdvertising(path: string) {
  const [ads, setAds] = useState<AdConfiguration>(emptyAds);
  useEffect(() => {
    let disposed = false;
    let boundary: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      if (!document.hidden)
        api<AdConfiguration>("/public/advertising/")
          .then((d) => {
            if (disposed) return;
            setAds((previous) =>
              JSON.stringify(previous) === JSON.stringify(d) ? previous : d,
            );
            clearTimeout(boundary);
            if (d.nextChangeAt)
              boundary = setTimeout(
                load,
                Math.min(
                  2147483647,
                  Math.max(
                    100,
                    new Date(d.nextChangeAt).getTime() - Date.now() + 100,
                  ),
                ),
              );
          })
          .catch(() => {});
    };
    load();
    const timer = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => {
      disposed = true;
      clearTimeout(boundary);
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [path]);
  return ads;
}

export function PublicAdvertising({
  ads,
  path,
  revision,
  host,
  english,
}: {
  ads: AdConfiguration;
  path: string;
  revision: string;
  host: React.RefObject<HTMLDivElement | null>;
  english: boolean;
}) {
  const [slots, setSlots] = useState<HTMLElement[]>([]),
    [closed, setClosed] = useState<string[]>([]);
  const [listClosed, setListClosed] = useState(false);
  const [identity, setIdentity] = useState({ visitor: "", visit: "", path });
  const seen = useRef(new Set<string>());
  useEffect(() => {
    setClosed([]);
    setListClosed(false);
    seen.current.clear();
    try {
      setIdentity({
        visitor: adIdentity(),
        visit: crypto.randomUUID(),
        path: location.pathname,
      });
    } catch {
      setIdentity({ visitor: "", visit: "", path: location.pathname });
    }
  }, [path, english]);
  useEffect(() => {
    // The host ref belongs to our parent. Resolve slots after the complete
    // commit; child layout effects can run before that parent ref is attached.
    setSlots(
      Array.from(
        host.current?.querySelectorAll<HTMLElement>("[data-partner-slot]") ||
          [],
      ),
    );
  }, [revision, host]);
  const stationDetail = /^\/stations\/(?!categories(?:\/|$))[^/]+\/?$/.test(
    path,
  );
  const stationPath = /^\/stations\/?$/.test(path) || stationDetail,
    privatePath = /^\/(?:auth|account)(\/|$)/.test(path);
  const showSponsor = !stationPath && !privatePath;
  const listPage = showsListTopAds(path);
  const hasAds =
    !privatePath &&
    [...(ads.homeSponsor || []), ...ads.rankTop, ...ads.sponsor, ...(ads.listHeader || []), ...ads.listTop, ...ads.footer].length > 0;
  useEffect(() => {
    const root = host.current;
    if (!root || !hasAds || !identity.visit) return;
    const timers = new Map<Element, ReturnType<typeof setTimeout>>();
    const visible = new Set<Element>();
    const key = (node: HTMLElement) =>
      `${node.dataset.partnerId}:${node.dataset.partnerPosition}`;
    const send = (node: HTMLElement) => {
      if (
        document.hidden ||
        !node.isConnected ||
        !visible.has(node) ||
        seen.current.has(key(node))
      )
        return;
      seen.current.add(key(node));
      void api("/public/advertising/events/", {
        method: "POST",
        body: JSON.stringify({
          campaignId: node.dataset.partnerId,
          position: node.dataset.partnerPosition,
          kind: "impression",
          ...identity,
        }),
        keepalive: true,
      }).catch(() => {});
    };
    const begin = (node: HTMLElement) => {
      if (!document.hidden && !timers.has(node) && !seen.current.has(key(node)))
        timers.set(
          node,
          setTimeout(() => {
            timers.delete(node);
            send(node);
          }, 1000),
        );
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const node = entry.target as HTMLElement;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            visible.add(node);
            begin(node);
          } else {
            visible.delete(node);
            clearTimeout(timers.get(node));
            timers.delete(node);
          }
        }
      },
      { threshold: [0.5] },
    );
    root.querySelectorAll<HTMLElement>("[data-partner-id]").forEach((node) => {
      observer.observe(node);
      // Rank rows share the actual directory template; hydrate their redirect
      // context here instead of rendering an alternate simplified row.
      node
        .querySelectorAll<HTMLAnchorElement>("a[data-partner-go]")
        .forEach((link) => {
          const ad = ads.rankTop.find(
            (item) => item.id === node.dataset.partnerId,
          );
          if (ad)
            link.href = adHref(
              ad,
              "rank_top",
              location.pathname,
              identity.visit,
              identity.visitor,
            );
        });
    });
    const visibility = () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      if (!document.hidden)
        visible.forEach((node) => begin(node as HTMLElement));
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [ads, slots, closed, identity, revision, host, hasAds]);
  useEffect(() => {
    const root = host.current;
    if (!root || !identity.visit) return;
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest<HTMLAnchorElement>(
        "a[href]",
      );
      if (!anchor || anchor.closest("[data-partner-id]")) return;
      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return;
      }
      let station = anchor.dataset.stationId;
      const detail =
        url.origin === location.origin
          ? /^\/(?:en\/)?stations\/([^/]+)\/?$/.exec(url.pathname)
          : null;
      station ||= detail?.[1];
      if (!station) return;
      const entry = `${detail ? "detail" : "outbound"}:${station}`;
      if (seen.current.has(entry)) return;
      seen.current.add(entry);
      void api("/public/advertising/events/", {
        method: "POST",
        body: JSON.stringify({
          stationId: station,
          kind: detail ? "detail" : "outbound",
          position: "directory",
          ...identity,
        }),
        keepalive: true,
      }).catch(() => {});
    };
    root.addEventListener("click", click);
    return () => root.removeEventListener("click", click);
  }, [host, identity]);
  if (privatePath) return null;
  const cards = (position: "list_header" | "list_top" | "footer") =>
    (position === "list_header"
      ? ads.listHeader || []
      : position === "list_top"
        ? ads.listTop
        : ads.footer
    ).map((ad) => (
      <AdvertisingCard
        key={ad.id}
        ad={ad}
        position={position}
        english={english}
        href={adHref(
          ad,
          position,
          identity.path,
          identity.visit,
          identity.visitor,
        )}
      />
    ));
  const heroSlot = slots.find((slot) => slot.dataset.partnerSlot === "home_sponsor");
  const heroAd = path === "/" ? ads.homeSponsor?.[0] : undefined;
  const sponsors = showSponsor && (
    <aside
      className="partner-corners"
      aria-label={english ? "Sponsors" : "赞助商"}
    >
      {ads.sponsor
        .filter((ad) => !closed.includes(ad.id))
        .map((ad, i) => (
          <div key={ad.id} className={`partner-corner partner-corner-${i}`}>
            <AdvertisingCard
              ad={ad}
              position="sponsor"
              english={english}
              href={adHref(
                ad,
                "sponsor",
                identity.path,
                identity.visit,
                identity.visitor,
              )}
              close={() => setClosed((ids) => [...ids, ad.id])}
            />
          </div>
        ))}
    </aside>
  );
  return (
    <>
      {heroSlot && heroAd && createPortal(
        <HomeSponsorBanner
          ad={heroAd}
          english={english}
          href={adHref(heroAd, "home_sponsor", identity.path, identity.visit, identity.visitor)}
        />,
        heroSlot,
      )}
      {slots
        .filter((slot) => slot.dataset.partnerSlot === "sponsor")
        .map((slot) => createPortal(sponsors, slot))}
      {slots.map((slot) =>
        slot.dataset.partnerSlot === "list_header" &&
        listPage &&
        (ads.listHeader || []).length
          ? createPortal(
              <div className="partner-list-header" aria-label={english ? "Sponsored" : "赞助广告"}>
                {(ads.listHeader || []).map((ad) => (
                  <AdvertisingCard
                    key={ad.id}
                    ad={ad}
                    position="list_header"
                    imageOnly
                    english={english}
                    href={adHref(
                      ad,
                      "list_header",
                      identity.path,
                      identity.visit,
                      identity.visitor,
                    )}
                  />
                ))}
              </div>,
              slot,
            )
          : null,
      )}
      {slots.map((slot) =>
        slot.dataset.partnerSlot === "list_top" &&
        listPage &&
        !listClosed &&
        ads.listTop.length
          ? createPortal(
              <section
                className={
                  "partner-section" +
                  (slot.closest(".container") ? "" : " container")
                }
                aria-label={english ? "Sponsored" : "赞助推荐"}
              >
                <div className="partner-panel">
                  <div className="partner-section-title">
                    <strong>{english ? "Sponsors" : "赞助商"}</strong>
                    <a href={english ? "/en/business/" : "/business/"}>
                      {english ? "Become a sponsor" : "成为赞助商"}
                    </a>
                    <button
                      type="button"
                      className="partner-section-close"
                      aria-label={
                        english ? "Close sponsored section" : "关闭赞助区"
                      }
                      onClick={() => setListClosed(true)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="advert-grid">{cards("list_top")}</div>
                </div>
              </section>,
              slot,
            )
          : null,
      )}
      {ads.footer.length > 0 && (
        <section
          className="partner-section partner-footer container"
          aria-label={english ? "Sponsors" : "赞助商"}
        >
          <div className="partner-section-title">
            {english ? "Sponsors" : "合作伙伴 · 赞助展示"}
          </div>
          <div className="advert-grid">{cards("footer")}</div>
        </section>
      )}
    </>
  );
}
