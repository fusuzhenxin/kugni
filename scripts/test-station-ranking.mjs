import assert from "node:assert/strict";
import { rankingFor, rankingComparator } from "../web/src/presentation/station-ranking.mjs";

const stations = [
  { id: "slow", created: "2026-01-01", sortOrder: 1, ranking: { composite: 67, testScore: 99, availability: 50, latencyMs: 9000, byFamily: { GPT: { testScore: 99, availability: 50, latencyMs: 9000 } }, byModel: { "gpt-a": { testScore: 99 } } } },
  { id: "fast", created: "2026-01-01", sortOrder: 2, ranking: { composite: 85, testScore: 90, availability: 100, latencyMs: 1000, byFamily: { GPT: { testScore: 80, availability: 100, latencyMs: 1000 } }, byModel: { "gpt-a-turbo": { testScore: 100 } } } },
  { id: "partial", created: "2026-01-01", sortOrder: 3, ranking: { composite: null, testScore: 100, availability: null, latencyMs: null } },
  { id: "pending", created: "2026-01-01", sortOrder: 4, ranking: { composite: null, testScore: null } },
];
const order = (sort, model) => [...stations].sort(rankingComparator(sort, model)).map((r) => r.id);
assert.deepEqual(order("recommended"), ["fast", "slow", "partial", "pending"]);
assert.deepEqual(order("recommended", "GPT"), ["slow", "fast", "partial", "pending"]);
assert.deepEqual(order("recommended", "gpt-a"), ["slow", "fast", "partial", "pending"]);
assert.equal(rankingFor(stations[1], "gpt-a").testScore, undefined);
assert.deepEqual(rankingFor(stations[1], "gpt-a-turb"), {});
assert.deepEqual(order("latency"), ["fast", "slow", "partial", "pending"]);
assert.deepEqual(order("score"), ["partial", "slow", "fast", "pending"]);
console.log("Station ranking: composite, model scope, partial/missing data and manual sort ties passed.");
