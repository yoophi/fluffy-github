import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyImages } from "./images.ts";

test("an uploaded image and a copied one are found by the address in the text", () => {
  const upload = "https://private-user-images.githubusercontent.com/1/2-00000000-0000-0000-0000-000000000000.png?jwt=a.b&amp;x=1";
  const copy = "https://camo.githubusercontent.com/1f23/6874";
  assert.deepEqual(bodyImages(`<img src="${upload}" width="420" style="max-width: 100%;">
    <img alt="Proof" src="${copy}" data-canonical-src="https://example.com/a.png?x=1&amp;y=2">
    <img src="https://example.com/direct.png">`), {
    "https://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000000": { src: upload.replace("&amp;", "&"), width: "420" },
    "https://example.com/a.png?x=1&y=2": { src: copy, width: undefined },
  });
});
