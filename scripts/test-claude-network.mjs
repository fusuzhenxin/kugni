import assert from "node:assert/strict";
import {
  assessNetwork,
  redactReport,
  parseSharedReport,
  repairPrompt,
} from "../web/src/lib/claude-network.ts";
const report = {
  version: 1,
  at: "2026-12-03T12:00:00Z",
  exit: {
    ip: "8.8.4.4",
    countryCode: "US",
    networkType: "isp",
    supportedRegion: true,
    timezone: "America/Los_Angeles",
    flags: {
      vpn: false,
      proxy: false,
      datacenter: false,
      tor: false,
      abuser: false,
    },
  },
  ipv4: "8.8.4.4",
  ipv6: null,
  ipv6Evidence: { countryCode: "US" },
  domestic: { ip: "8.8.4.4", text: "United States" },
  dns: { ip: "1.1.1.1", evidence: { countryCode: "US" } },
  webrtc: { state: "complete", ips: ["8.8.4.4"] },
  environment: {
    timezone: "America/Los_Angeles",
    language: "en-US",
    languages: ["en-US"],
    chineseFontCount: 0,
    timezoneOffsetMin: 480,
    webdriver: false,
    secure: false,
    online: true,
  },
  endpoints: ["Claude Web", "Anthropic API", "Console / OAuth"].map((name) => ({
    name,
    reachable: true,
    opaque: true,
    ms: 123,
    url: "https://example.com",
  })),
  routing: [],
};
const good = assessNetwork(report);
assert.equal(good.score, 100);
assert.equal(good.coverage, 100);
assert.equal(good.grade, "S");
const languageSignal = assessNetwork({
  ...report,
  environment: {
    ...report.environment,
    language: "zh-CN",
    languages: ["zh-CN"],
  },
});
assert.equal(
  languageSignal.categories.find((c) => c.id === "environment").score,
  10,
);
const comparison = {
  ...report,
  exit: {
    ...report.exit,
    ip: "23.172.8.4",
    flags: { ...report.exit.flags, datacenter: true, abuser: null },
  },
  ipv4: "23.172.8.4",
  ipv6: "2602:f988:93::1",
  domestic: { ip: "183.23.1.2", text: "中国 广东 电信" },
  dns: null,
  webrtc: { state: "complete", ips: ["183.23.1.2"] },
  environment: {
    ...report.environment,
    timezone: "Asia/Shanghai",
    timezoneOffsetMin: -480,
    language: "zh-CN",
    languages: ["zh-CN"],
    chineseFontCount: 1,
  },
};
const screenshotCase = assessNetwork(comparison);
assert.deepEqual(
  screenshotCase.categories.map((c) => c.score),
  [25, 20, 1, 0, 6],
);
assert.equal(screenshotCase.score, 52);
assert.equal(screenshotCase.grade, "C");
assert.equal(screenshotCase.tone, "danger");
assert.equal(screenshotCase.issues.length, 6);
assert.equal(
  assessNetwork({
    ...comparison,
    dns: { ip: "219.128.1.1", evidence: { countryCode: "CN" } },
  }).score,
  51,
  "Known DNS mismatch differs from missing DNS; never force screenshot score",
);
assert.equal(
  screenshotCase.categories.reduce((sum, c) => sum + c.score, 0),
  screenshotCase.score,
);
const unknown = assessNetwork({
  ...report,
  exit: {},
  dns: null,
  ipv6Evidence: undefined,
  webrtc: { state: "unavailable", ips: [] },
  endpoints: [],
});
assert.equal(unknown.score, null);
assert.ok(unknown.coverage < 50);
assert.equal(unknown.grade, "—");
assert.ok(
  unknown.categories
    .filter((c) => ["region", "quality"].includes(c.id))
    .every((c) => c.coverage === 0),
);
const missing = assessNetwork({
  ...report,
  exit: { ...report.exit, flags: undefined },
});
assert.equal(missing.coverage, 65);
assert.equal(
  missing.grade,
  "—",
  "Partial evidence never produces a perfect grade",
);
const flagged = assessNetwork({
  ...report,
  exit: { ...report.exit, flags: { ...report.exit.flags, vpn: true } },
});
assert.ok(flagged.score < good.score);
const incompleteClaude = assessNetwork({
  ...report,
  endpoints: report.endpoints.map((target) => ({
    ...target,
    reachable: target.name === "Console / OAuth" ? true : null,
  })),
});
assert.equal(
  incompleteClaude.score,
  good.score,
  "Endpoint uncertainty must not erase measured environment scores",
);
assert.equal(incompleteClaude.grade, good.grade);
assert.equal(
  incompleteClaude.categories.find((c) => c.id === "routing").score,
  10,
  "Routing category measures split routing; endpoint status is reported separately",
);
assert.equal(incompleteClaude.connectionEvidenceComplete, false);
const hkScreenshot = assessNetwork({
  ...comparison,
  exit: {
    ...comparison.exit,
    countryCode: "HK",
    supportedRegion: false,
    timezone: "Asia/Hong_Kong",
  },
  dns: { ip: "219.128.1.1", evidence: { countryCode: "CN" } },
  endpoints: incompleteClaude.findings
    .filter((f) => f.category === "endpoints")
    .map((f) => ({
      name: f.title,
      reachable: null,
      ms: null,
      url: "https://example.com",
    })),
});
assert.equal(hkScreenshot.coverage, 93);
assert.equal(hkScreenshot.score, 24);
assert.equal(hkScreenshot.grade, "F");
assert.equal(hkScreenshot.regionCapApplied, true);
assert.deepEqual(
  hkScreenshot.categories.map((c) => c.score),
  [0, 20, 0, 15, 6],
);

for (const text of [
  JSON.stringify(redactReport(report)),
  repairPrompt(report),
  repairPrompt(report, true),
]) {
  assert.ok(!text.includes("8.8.4.4"), "No raw IP in summaries/prompts");
}
const shared = redactReport(report);
assert.deepEqual(
  parseSharedReport({ ...shared, secret: "untrusted-extra" }),
  shared,
);
assert.equal(parseSharedReport({ ...shared, exit: "8.8.4.4" }), null);
assert.equal(parseSharedReport({ ...shared, score: 101 }), null);
assert.equal(parseSharedReport({ ...shared, exit: "<script>" }), null);
console.log(
  "Claude network: reference deductions, severity, missing evidence, masking and untrusted share validation passed.",
);
