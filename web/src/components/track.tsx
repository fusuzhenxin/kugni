"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { acquisition } from '@/lib/acquisition';

function visitor() {
  let id = localStorage.getItem("kugni.visitor");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("kugni.visitor", id);
  }
  return id;
}
function session() {
  const previous = JSON.parse(
    sessionStorage.getItem("kugni.visit-session") || "null",
  );
  const id =
    previous && Date.now() - previous.at < 30 * 60 * 1000
      ? previous.id
      : crypto.randomUUID();
  sessionStorage.setItem(
    "kugni.visit-session",
    JSON.stringify({ id, at: Date.now() }),
  );
  return id as string;
}
export function track(kind: string, campaignId?: string) {
  try {
    const sessionId=session();
    fetch("/api/v1/track/events/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        visitor: visitor(),
        session: sessionId,
        ...acquisition(sessionId),
        kind,
        path: location.pathname,
        referrer: document.referrer,
        campaignId,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* Storage unavailable: skip anonymous analytics. */
  }
}
export function trackTest(kind: 'test_start' | 'test_complete', executionId: string) {
  try {
    const key='kugni.test-events';
    const recent: string[]=JSON.parse(sessionStorage.getItem(key)||'[]');
    const identity=kind+':'+executionId;
    if (recent.includes(identity)) return;
    sessionStorage.setItem(key,JSON.stringify([...recent,identity].slice(-100)));
    track(kind);
  } catch { /* Analytics never prevents a real test. */ }
}
export function PageTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (/^\/(?:en\/)?(admin|publisher|account|auth)(\/|$)/.test(pathname))
      return;
    let id: string, visitorId: string, sessionId: string;
    try {
      id = crypto.randomUUID();
      visitorId = visitor();
      sessionId = session();
    } catch {
      return;
    }
    const start = Date.now();
    const data = {
      ...acquisition(sessionId),
      id,
      visitor: visitorId,
      session: sessionId,
      kind: "pageview",
      path: pathname,
      referrer: document.referrer,
    };
    fetch("/api/v1/track/events/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      keepalive: true,
    }).catch(() => {});
    const finish = () => {
      fetch("/api/v1/track/events/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          kind: "duration",
          duration: Math.min(3600, Math.round((Date.now() - start) / 1000)),
        }),
        keepalive: true,
      }).catch(() => {});
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") finish();
      else track("heartbeat");
    };
    const heartbeat = setInterval(() => {
      if (document.visibilityState === "visible") track("heartbeat");
    }, 30000);
    const officialClick=(event:MouseEvent)=>{
      const anchor=(event.target as HTMLElement)?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor) return;
      const link=new URL(anchor.href,location.href);
      if (link.origin===location.origin && /^\/api\/v1\/public\/stations\/[^/]+\/visit\/$/.test(link.pathname)) track('outbound');
    };
    document.addEventListener('click',officialClick,true);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", finish);
    return () => {
      finish();
      clearInterval(heartbeat);
      document.removeEventListener('click',officialClick,true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", finish);
    };
  }, [pathname]);
  return null;
}
export function OutboundLink({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="nofollow noopener noreferrer"
      className={className}
      onClick={() => track("outbound")}
    >
      {children}
    </a>
  );
}
