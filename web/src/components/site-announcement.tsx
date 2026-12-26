"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client-api";
import { localePath } from "@/presentation/localization.mjs";
import { AnnouncementCard, type Announcement } from "./announcement-card";

const memory = new Map<string, number>();
function storage(value: Announcement) {
  return value.repeatMode === "每次浏览会话" ? sessionStorage : localStorage;
}
function seen(value: Announcement) {
  const key = `kugni:announcement:${value.version}`;
  try {
    return Number(storage(value).getItem(key) || memory.get(key) || 0);
  } catch {
    return memory.get(key) || 0;
  }
}
function remember(value: Announcement) {
  const key = `kugni:announcement:${value.version}`,
    time = Date.now();
  memory.set(key, time);
  try {
    storage(value).setItem(key, String(time));
  } catch {
    /* The in-memory marker still works for this visit. */
  }
}
function eligible(value: Announcement, path: string) {
  if (value.scope === "仅首页") return path === "/";
  if (value.scope === "首页和积分中心")
    return ["/", "/account/points"].includes(path);
  return true;
}

export function SiteAnnouncement({
  path,
  locale,
  translate,
}: {
  path: string;
  locale: string;
  translate: (s: string) => string;
}) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null),
    [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const allowed =
    !/^\/(auth|account)(\/|$)/.test(path) || path === "/account/points";
  const excluded =
    /^\/tools\/(?:history|api-check\/(?:reports|executions))(\/|$)/.test(path);
  useEffect(() => {
    setOpen(false);
    setAnnouncement(null);
    if (!allowed || excluded) return;
    const abort = new AbortController();
    api<{ announcement: Announcement | null }>("/public/announcement/", {
      cache: "no-store",
      signal: abort.signal,
    })
      .then((result) => {
        if (
          !abort.signal.aborted &&
          result.announcement &&
          eligible(result.announcement, path)
        )
          setAnnouncement(result.announcement);
      })
      .catch(() => {
        /* An unavailable announcement must never block the page. */
      });
    return () => abort.abort();
  }, [path, allowed, excluded]);
  useEffect(() => {
    if (!announcement) return;
    const last = seen(announcement),
      mode = announcement.repeatMode || "同一版本仅一次";
    if (
      mode !== "每次进入页面" &&
      last &&
      (mode !== "每隔一段时间" ||
        Date.now() - last < Number(announcement.repeatHours || 24) * 3600000)
    )
      return;
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      if (document.hidden || document.querySelector("dialog[open]")) {
        timer = setTimeout(show, 400);
        return;
      }
      if (!dialog.current?.isConnected) return;
      dialog.current.showModal();
      setOpen(true);
      if (mode === "每隔一段时间") remember(announcement);
    };
    timer = setTimeout(
      show,
      Math.max(0, Number(announcement.delaySeconds || 0)) * 1000,
    );
    return () => {
      clearTimeout(timer);
      dialog.current?.close();
    };
  }, [announcement]);
  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open]);
  if (!announcement) return null;
  const dismiss = () => {
    remember(announcement);
    dialog.current?.close();
    setOpen(false);
  };
  return (
    <dialog
      ref={dialog}
      className="site-announcement-dialog"
      aria-labelledby="site-announcement-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss();
      }}
    >
      <AnnouncementCard
        value={announcement}
        onDismiss={dismiss}
        translate={translate}
        link={(url) => localePath(url, locale)}
      />
    </dialog>
  );
}
