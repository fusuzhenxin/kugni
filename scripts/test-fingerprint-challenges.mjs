import assert from "node:assert/strict";
import { test } from "node:test";
import { generateChallenges } from "../web/src/presentation/vendor/modeltrace/challenges.mjs";

test("fingerprint question changes work on HTTP previews without crypto.randomUUID", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const getRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues } });
    const questions = generateChallenges(3);
    assert.equal(questions.length, 3);
    assert.equal(new Set(questions.map((q) => q.id)).size, 3);
    assert.equal(new Set(questions.map((q) => q.expected_count)).size, 3);
    for (const question of questions) {
      assert.match(question.id, /^probe-[123]-[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/);
      assert.ok(question.expected_count >= 292 && question.expected_count <= 332);
      assert.ok(question.prompt.includes(String(question.expected_count)));
    }
  } finally {
    Object.defineProperty(globalThis, "crypto", original);
  }
});
