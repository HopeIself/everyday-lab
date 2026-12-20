import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkdown, toMarkdown, normalize } from "../foundry/data.mjs";

test("range estimates use the upper bound and preserve zero", () => {
  const sample = parseMarkdown(
    "# Tide\n> 制作摘要｜MVP：3–6 周｜现金：¥0–1,600｜综合：8.1/10\n> 主类型｜策略\n> 空间维度｜2D｜桥梁\n",
    "demo.md",
  );
  assert.equal(sample.weeks, 6);
  assert.equal(sample.cost, 1600);
  assert.equal(sample.rating, 8.1);
  assert.equal(sample.space, "2D");
  assert.equal(parseMarkdown(toMarkdown({ ...sample, cost: 0 }), "draft.md").cost, 0);
  assert.throws(() => normalize({ ...sample, rating: 11 }));
});
test("plain Markdown import does not invent scope estimates", () => {
  const row = parseMarkdown("One paragraph.", "example.md");
  assert.equal(row.title, "example");
  assert.equal(row.weeks, null);
  assert.equal(row.cost, null);
});
