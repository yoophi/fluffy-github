import assert from "node:assert/strict";
import { test } from "node:test";
import { gherkinBlocks } from "./gherkin-blocks.ts";

test("a feature becomes titles, steps and tables", () => {
  assert.deepEqual(gherkinBlocks(`# note
@slow
Feature: 마감

  Scenario Outline: 닫는다
    Given 설정이 "<auto>"이다
    Then 닫는다

    Examples:
      | auto | 값   |
      | true |      |`), [
    { kind: "comment", text: "# note" }, { kind: "tags", text: "@slow" },
    { kind: "title", level: "feature", keyword: "Feature", text: "마감" },
    { kind: "title", level: "scenario", keyword: "Scenario Outline", text: "닫는다" },
    { kind: "step", keyword: "Given", text: '설정이 "<auto>"이다' }, { kind: "step", keyword: "Then", text: "닫는다" },
    { kind: "title", level: "examples", keyword: "Examples", text: "" },
    { kind: "table", rows: [["auto", "값"], ["true", ""]] },
  ]);
});

test("Korean keywords count, but not a word that starts with one", () => {
  assert.deepEqual(gherkinBlocks("시나리오: 결제\n만약 누르면\n단말이 꺼진다").map(block => block.kind), ["title", "step", "text"]);
});

test("escaped pipes stay in their cell and a doc string keeps its lines", () => {
  assert.deepEqual(gherkinBlocks('| a\\|b | c\\\\ |\n  """\n  | x |\n    Given y\n  """\nThen z'), [
    { kind: "table", rows: [["a|b", "c\\"]] }, { kind: "doc", text: "| x |\n  Given y" }, { kind: "step", keyword: "Then", text: "z" },
  ]);
});

test("a table row still being written does not break", () => {
  assert.deepEqual(gherkinBlocks("| a | b |\n| 1"), [{ kind: "table", rows: [["a", "b"], ["1"]] }]);
});
