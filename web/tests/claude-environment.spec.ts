import { expect, test, type Page } from "@playwright/test";

const path = "/tools/claude-environment-check/";
async function setup(page: Page, unavailable = false) {
  const errors: string[] = [],
    requests: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    (window as any).__copies = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as any).__copies.push(text);
        },
      },
    });
    Object.defineProperty(window, "RTCPeerConnection", {
      configurable: true,
      value: class {
        iceGatheringState = "complete";
        onicecandidate:
          | ((e: { candidate: { address: string } | null }) => void)
          | null = null;
        createDataChannel() {}
        async createOffer() {
          return {};
        }
        async setLocalDescription() {
          setTimeout(() => {
            this.onicecandidate?.({ candidate: { address: "8.8.4.4" } });
            this.onicecandidate?.({ candidate: null });
          }, 20);
        }
        close() {
          (window as any).__rtcClosed = ((window as any).__rtcClosed || 0) + 1;
        }
      },
    });
  });
  // Browser outcome fixture: no-cors status is deliberately unreadable. Real
  // network authenticity is audited separately without these test hooks.
  await page.addInitScript(
    ({ unavailable }) => {
      const nativeFetch = window.fetch.bind(window);
      (window as any).__endpointFailures = [];
      window.fetch = (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const hostname = new URL(url, location.href).hostname;
        if (
          [
            "claude.ai",
            "api.anthropic.com",
            "platform.claude.com",
            "www.baidu.com",
          ].includes(hostname)
        ) {
          if (
            unavailable ||
            (window as any).__endpointFailures.includes(hostname)
          )
            return Promise.reject(
              new TypeError("Controlled network failure fixture"),
            );
          if (init?.signal?.aborted)
            return Promise.reject(new DOMException("Aborted", "AbortError"));
          return Promise.resolve({
            type: "opaque",
            ok: false,
            status: 0,
          } as Response);
        }
        return nativeFetch(input, init);
      };
    },
    { unavailable },
  );
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/network/")) {
      requests.push(url.pathname);
      if (url.pathname.endsWith("/ping/"))
        return route.fulfill({ json: { status: "ok" } });
      if (unavailable)
        return route.fulfill({ json: { status: "unknown", ip: null } });
      const ip = url.searchParams.get("ip") || "8.8.4.4";
      return route.fulfill({
        json: {
          ip,
          status: "ok",
          country: "United States",
          countryCode: "US",
          timezone: "America/Los_Angeles",
          organization: "Fixture ISP",
          asn: 1234,
          networkType: "isp",
          supportedRegion: true,
          sources: [{ name: "fixture", status: "ok" }],
          cached: true,
          observedAt: "2026-12-04T08:00:00Z",
          flags: {
            datacenter: false,
            proxy: false,
            vpn: false,
            tor: false,
            abuser: false,
          },
        },
      });
    }
    if (url.pathname === "/api/v1/public/announcement/")
      return route.fulfill({ json: { announcement: null } });
    if (url.pathname === "/api/v1/public/advertising/")
      return route.fulfill({
        json: { rankTop: [], sponsor: [], listTop: [], footer: [] },
      });
    if (url.pathname === "/api/v1/auth/session/")
      return route.fulfill({ json: { user: null, csrf: "fixture" } });
    if (url.pathname.includes("/track/"))
      return route.fulfill({ json: { ok: true } });
    return route.continue();
  });
  await page.route(
    /^https:\/\/(?:myip\.ipip\.net|edns\.ip-api\.com|api[46]\.ipify\.org|claude\.ai|api\.anthropic\.com|platform\.claude\.com|www\.baidu\.com)\//,
    async (route) => {
      const url = new URL(route.request().url());
      requests.push(url.hostname);
      if (unavailable) return route.abort();
      if (url.hostname === "myip.ipip.net")
        return route.fulfill({
          json: { data: { ip: "8.8.4.4" } },
          headers: { "access-control-allow-origin": "*" },
        });
      if (url.hostname === "edns.ip-api.com")
        return route.fulfill({
          json: { dns: { ip: "8.8.4.4" } },
          headers: { "access-control-allow-origin": "*" },
        });
      if (url.hostname.includes("ipify"))
        return route.fulfill({
          json: {
            ip: url.hostname.startsWith("api6")
              ? "2001:4860:4860::8888"
              : "8.8.4.4",
          },
          headers: { "access-control-allow-origin": "*" },
        });
      return route.fulfill({
        status: url.hostname === "api.anthropic.com" ? 403 : 200,
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBqkAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    },
  );
  return { errors, requests };
}

test("no automatic probes; real flow, masked storage/share and poster", async ({
  page,
}) => {
  const { errors, requests } = await setup(page);
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Claude 环境检测", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".ce-page")).toBeVisible();
  expect(requests).toEqual([]);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    "https://www.kugni.com" + path,
  );
  await page.getByRole("button", { name: "开始检测", exact: true }).click();
  await expect(page.locator(".ce-report")).toBeVisible();
  await expect(page.locator(".ce-score-ring strong")).not.toHaveText("—");
  await expect(page.locator(".ce-probe-evidence")).toContainText("不透明响应");
  await expect(page.locator(".ce-probe-evidence")).toContainText("不可读");
  await expect(page.locator(".ce-probe-evidence")).not.toContainText("8.8.4.4");
  await expect(page.locator(".ce-page")).toContainText("使用缓存");
  await expect(page.locator(".ce-result-conclusion h3")).not.toBeEmpty();
  await expect(page.locator(".ce-category-row > div")).toHaveCount(5);
  const sum = await page.locator(".ce-category-row strong").allTextContents();
  expect(
    sum.map((v) => Number(v.trim().split(/\s/)[0])).reduce((a, b) => a + b, 0),
  ).toBe(Number(await page.locator(".ce-score-ring strong").innerText()));
  await expect(page.locator(".ce-page")).not.toContainText("8.8.4.4");
  expect(await page.evaluate(() => (window as any).__rtcClosed)).toBe(1);
  await page.getByRole("button", { name: "显示 IP", exact: true }).click();
  await expect(page.locator(".ce-facts-strip")).toContainText("8.8.4.4");
  const history = await page.evaluate(() =>
    localStorage.getItem("kugni-claude-network-history-v1"),
  );
  expect(history).not.toContain("8.8.4.4");
  expect(history).not.toContain("2001:4860:4860::8888");
  await page.getByRole("button", { name: "复制修复 Prompt" }).click();
  expect(
    (await page.evaluate(() => (window as any).__copies)).join("\n"),
  ).not.toContain("8.8.4.4");
  await page.getByRole("button", { name: "分享报告", exact: true }).click();
  await page.getByRole("button", { name: "复制分享链接", exact: true }).click();
  const link = await page.evaluate(() => (window as any).__copies.at(-1));
  expect(decodeURIComponent(link)).not.toContain("8.8.4.4");
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载分享海报", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe(
    "kugni-claude-environment.png",
  );
  await page.getByRole("button", { name: "关闭分享", exact: true }).click();
  await page.getByRole("button", { name: "隐藏 IP", exact: true }).click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: "../verification/claude-environment-desktop.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
    document.querySelector(".public-site")?.setAttribute("data-theme", "dark");
  });
  await page.screenshot({
    path: "../verification/claude-environment-dark.png",
    fullPage: true,
  });
  await page.goto(link);
  await expect(page.locator(".ce-snapshot")).toContainText("脱敏摘要");
  await expect(page).not.toHaveURL(/#report=/);
  expect(errors).toEqual([]);
});

test("unknown evidence stays unknown; mobile and history", async ({ page }) => {
  const { errors } = await setup(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(path);
  await page.screenshot({
    path: "../verification/claude-environment-mobile-empty.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "开始检测", exact: true }).click();
  await expect(page.locator(".ce-report")).toBeVisible();
  await expect(page.locator(".ce-score-ring strong")).toHaveText("—");
  await expect(page.locator(".ce-grade")).toHaveText("证据待补齐");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/claude-environment-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /本机历史/ }).click();
  await expect(page.locator(".ce-history-rows button")).toHaveCount(1);
  await page.getByRole("button", { name: "清空历史", exact: true }).click();
  await expect(page.locator(".ce-history-rows button")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("unconfirmed endpoints retain measured environment scores and separate connection status", async ({
  page,
}) => {
  await setup(page);
  await page.goto(path);
  await page.evaluate(() => {
    (window as any).__endpointFailures = ["claude.ai", "api.anthropic.com"];
  });
  await page.getByRole("button", { name: "开始检测", exact: true }).click();
  await expect(page.locator(".ce-report")).toBeVisible();
  await expect(page.locator(".ce-score-ring strong")).not.toHaveText("—");
  await expect(page.locator(".ce-grade-scale .active")).toHaveCount(1);
  await expect(page.locator(".ce-connectivity-note")).toContainText(
    "不影响环境分计算",
  );
  await expect(page.locator(".ce-category-scores > div").last()).toContainText(
    "10",
  );
  await expect(page.locator(".ce-probe-evidence")).toContainText("读取失败");
  await expect(page.locator(".ce-facts-strip")).toContainText("本站 HTTP 出口");
});

test("reference deductions drive conclusion, color and repair tags on desktop and mobile", async ({
  page,
}) => {
  await setup(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", {
      configurable: true,
      value: false,
    });
    Object.defineProperty(navigator, "language", {
      configurable: true,
      value: "zh-CN",
    });
    Object.defineProperty(navigator, "languages", {
      configurable: true,
      value: ["zh-CN"],
    });
    Date.prototype.getTimezoneOffset = () => -480;
    const original = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      return { ...original.call(this), timeZone: "Asia/Shanghai" };
    };
    const measure = CanvasRenderingContext2D.prototype.measureText;
    CanvasRenderingContext2D.prototype.measureText = function (text) {
      const actual = measure.call(this, text);
      return /PingFang|YaHei|SimHei|Hiragino|STHeiti|Noto Sans CJK|Source Han/.test(
        this.font,
      )
        ? ({ ...actual, width: actual.width + 1 } as TextMetrics)
        : actual;
    };
  });
  await page.route("**/api/v1/network/inspect/", (route) =>
    route.fulfill({
      json: {
        ip: "23.172.8.4",
        countryCode: "US",
        country: "United States",
        supportedRegion: true,
        timezone: "America/Los_Angeles",
        organization: "Fixture cloud",
        networkType: "datacenter",
        asn: 63150,
        flags: {
          datacenter: true,
          proxy: false,
          vpn: false,
          tor: false,
          abuser: null,
        },
      },
    }),
  );
  await page.route("https://edns.ip-api.com/json", (route) => route.abort());
  await page.goto(path);
  await page.getByRole("button", { name: "开始检测", exact: true }).click();
  await expect(page.locator(".ce-score-ring strong")).toHaveText("52");
  await expect(page.locator(".ce-reference-overview")).toHaveAttribute(
    "data-tone",
    "danger",
  );
  await expect(page.locator(".ce-result-conclusion h3")).toContainText(
    "高风险信号",
  );
  await expect(page.locator(".ce-rating-caption")).toContainText("机房 / VPS");
  await expect(page.locator(".ce-grade-scale .active")).toHaveText("C");
  await expect(page.locator(".ce-repair h3")).toContainText("6 项待处理");
  const colors = await page
    .locator(".ce-category-row > div")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-tone")),
    );
  expect(colors).toEqual(["pass", "warn", "danger", "danger", "warn"]);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: "../verification/claude-reference-style-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/claude-reference-style-mobile.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
    document.querySelector(".public-site")?.setAttribute("data-theme", "dark");
  });
  await page.screenshot({
    path: "../verification/claude-reference-style-dark.png",
    fullPage: true,
  });
  // The user's HK screenshot has 93% measured evidence. Endpoint failure must
  // not hide its environment score; show the separate regional cap as well.
  await page.route("**/api/v1/network/inspect/", (route) =>
    route.fulfill({
      json: {
        ip: "103.219.8.4",
        countryCode: "HK",
        country: "Hong Kong",
        supportedRegion: false,
        timezone: "Asia/Hong_Kong",
        networkType: "datacenter",
        flags: {
          datacenter: true,
          proxy: false,
          vpn: false,
          tor: false,
          abuser: null,
        },
      },
    }),
  );
  await page.route("https://edns.ip-api.com/json", (route) =>
    route.fulfill({
      json: { dns: { ip: "219.128.1.1" } },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.evaluate(() => {
    (window as any).__endpointFailures = ["claude.ai", "api.anthropic.com"];
  });
  await page.getByRole("button", { name: "重新检测", exact: true }).click();
  await expect(page.locator(".ce-score-ring strong")).toHaveText("24");
  await expect(page.locator(".ce-grade-scale .active")).toHaveText("F");
  await expect(page.locator(".ce-connectivity-note").first()).toContainText(
    "封顶 24",
  );
  await expect(page.locator(".ce-connectivity-note").last()).toContainText(
    "不影响环境分计算",
  );
});

test("English SSR copy, navigation and cancellation", async ({ page }) => {
  const { errors } = await setup(page);
  await page.route("**/api/v1/network/inspect/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ json: { status: "unknown" } }).catch(() => {});
  });
  const response = await page.goto("/en" + path);
  expect(await response?.text()).toContain("Claude Environment Check");
  await expect(
    page.getByRole("heading", {
      name: "Claude Environment Check",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".ce-page")).not.toContainText(/[\u3400-\u9fff]/);
  await page.getByRole("button", { name: "Start check", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".ce-message").first()).toContainText("cancelled");
  await expect(page.locator(".ce-report")).toHaveCount(0);
  await page.getByRole("button", { name: /Local history/ }).click();
  await expect(page.locator(".ce-history-rows button")).toHaveCount(0);
  expect(errors).toEqual([]);
});
