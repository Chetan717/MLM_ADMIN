import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  emptyGraphicsLink,
  isRankPromotionType,
  MLM_SELECT_TYPES,
  RANK_PROMOTION_TYPES,
} from "../src/Pages/Templates/Constant.js";

const addTemplateSource = readFileSync(
  new URL("../src/Pages/Templates/Forms/AddTemplate.jsx", import.meta.url),
  "utf8",
);
const editTemplateSource = readFileSync(
  new URL("../src/Pages/Templates/Forms/EditTemplate.jsx", import.meta.url),
  "utf8",
);
const graphicsRowsSource = readFileSync(
  new URL("../src/Pages/Templates/GraphicsLinkRow.jsx", import.meta.url),
  "utf8",
);

test("Rank Promotion B and C use the same Add/Edit graphics configuration as Rank Promotion", () => {
  assert.deepEqual(RANK_PROMOTION_TYPES, [
    "Rank_Promotion",
    "Rank_Promotion_B",
    "Rank_Promotion_C",
  ]);
  assert.equal(isRankPromotionType("Rank_Promotion"), true);
  assert.equal(isRankPromotionType("Rank_Promotion_B"), true);
  assert.equal(isRankPromotionType("Rank_Promotion_C"), true);
  assert.equal(isRankPromotionType("Achievements"), false);
  assert.ok(
    MLM_SELECT_TYPES.some(
      ({ name, value }) =>
        name === "Rank Promotion C" && value === "Rank_Promotion_C",
    ),
  );
  assert.match(addTemplateSource, /<GraphicsLinksField/);
  assert.match(editTemplateSource, /<GraphicsLinksField/);
  assert.match(
    graphicsRowsSource,
    /canShowRankNameImage = isRankPromotionType\(selType\)/,
  );
});

test("rank promotion graphics links use the main income badge and keep the trip and footer controls", () => {
  const graphicsLink = emptyGraphicsLink();
  assert.equal(graphicsLink.mute_footer, "");
  assert.equal(graphicsLink.bannerId, "");
  assert.equal(graphicsLink.trip_batch_image, "");
  assert.equal(graphicsLink.trip_detail_image, "");

  assert.match(
    graphicsRowsSource,
    /canShowProfileMuteImages = isRankPromotionType\(selType\)/,
  );
  assert.match(graphicsRowsSource, /\{canShowProfileMuteImages && \(/);
  assert.match(graphicsRowsSource, /Profile Mute Footer Image/);
  assert.match(graphicsRowsSource, /update\("mute_footer", v\)/);
  assert.match(graphicsRowsSource, /templates\/profile-mute-footer/);
  assert.doesNotMatch(graphicsRowsSource, /Profile Mute This Week Income Image|update\("mute_income"/);
  assert.match(graphicsRowsSource, /This Week Income Badge Image/);
  assert.match(graphicsRowsSource, /update\("bannerId", v\)/);
  assert.match(graphicsRowsSource, /Trip Badge Image \(optional\)/);
  assert.match(graphicsRowsSource, /update\("trip_batch_image", v\)/);
  assert.match(graphicsRowsSource, /Trip Detail Image \(with badge\)/);
  assert.match(graphicsRowsSource, /update\("trip_detail_image", v\)/);
  assert.match(graphicsRowsSource, /!canShowRankNameImage && <GraphicShowcase/);
  assert.doesNotMatch(graphicsRowsSource, /Reel Showcase Image/);
  assert.match(graphicsRowsSource, /update\("reelBackgroundUrl", v\)/);
  assert.match(graphicsRowsSource, /update\("reelBackgroundVideoUrl", v\)/);
});

import { available, buildFields, indexEntries, planBatch } from "../src/Pages/Templates/Bulk/plan.js";

for (const SelectType of ["Rank_Promotion", "Rank_Promotion_B"]) {
  const scope = { MainType: "MLM", Company: "demo", SelectType, templateAccess: "free" };
  const sides = (...names) => ["Left", "Right"].flatMap(side =>
    names.map(name => "Diamond/D1/" + side + "/" + name));
  const images = ["Diamond/Showcase.webp", ...sides("Background.webp", "ReelBackground.webp",
    "RankName.webp", "IncomeBadge.webp", "TripBadge.webp", "TripDetail.webp", "ProfileMuteFooter.webp")];
  const videos = sides("Background.mp4", "ReelBackground.mp4");
  const prepare = (files, docs = [], mode = "combined") =>
    planBatch(indexEntries(files.map(path => ({ path, size: 42 })), scope, mode), scope, docs)[0];
  const save = p => {
    assert.deepEqual(p.issues, []);
    const urls = new Map(p.uploads.map(a => [a, "https://cdn.test/" + a.entry.path]));
    return { ...p.before, ...buildFields(p, scope, urls), id: "doc1" };
  };
  test(SelectType + " maps each size and each side, preserving the original image on video import", () => {
    const names = available(SelectType).map(s => s[0]);
    assert.ok(!names.includes("Suggestion") && !names.includes("Badge"));
    const all = [...images, ...videos];
    const first = save(prepare(images, [], "images"));
    const second = save(prepare(videos, [first], "videos"));
    for (const doc of [second, save(prepare(all))]) {
      assert.equal(doc.GraphicsLink.length, 4);
      assert.equal(prepare(all, [doc]).uploads.length, 0);
      assert.equal(doc.Showcase_url, "https://cdn.test/Diamond/Showcase.webp");
      for (const side of ["Left", "Right"]) {
        const prefix = "https://cdn.test/Diamond/D1/" + side + "/";
        const rows = doc.GraphicsLink.filter(r => r.position === side.toLowerCase());
        assert.equal(rows.length, 2);
        assert.equal(rows.filter(r => !r.backgroundVideoUrl).length, 1);
        for (const row of rows) {
          assert.equal(row.url, prefix + "Background.webp");
          assert.equal(row.reelBackgroundUrl, prefix + "ReelBackground.webp");
          assert.equal(row.bannerId, prefix + "IncomeBadge.webp");
          assert.equal(row.trip_batch_image, prefix + "TripBadge.webp");
          assert.equal(row.trip_detail_image, prefix + "TripDetail.webp");
          assert.equal(row.mute_footer, prefix + "ProfileMuteFooter.webp");
          assert.equal(row.rankNameImageUrl, prefix + "RankName.webp");
          assert.ok(!row.mute_income && !row.reelShowcaseUrl);
          if (row.backgroundVideoUrl) {
            assert.equal(row.backgroundVideoUrl, prefix + "Background.mp4");
            assert.equal(row.reelBackgroundVideoUrl, prefix + "ReelBackground.mp4");
          }
        }
      }
    }
  });
  test(SelectType + " accepts Reel additions later without overwriting other layers", () => {
    const square = save(prepare([...images, ...videos].filter(path => !path.includes("Reel"))));
    const original = structuredClone(square);
    const update = save(prepare(sides("ReelBackground.webp", "ReelBackground.mp4"), [square]));
    assert.deepEqual(square, original);
    assert.equal(update.GraphicsLink.length, 4);
    update.GraphicsLink.forEach((r, i) => {
      assert.equal(r.id, square.GraphicsLink[i].id);
      assert.equal(r.bannerId, square.GraphicsLink[i].bannerId);
      assert.ok(r.reelBackgroundUrl);
      assert.equal(!!r.reelBackgroundVideoUrl, !!r.backgroundVideoUrl);
    });
    const old = prepare([...images, ...sides("Suggestion.webp", "ReelShowcase.webp")]);
    assert.equal(old.uploads.length, images.length);
    assert.deepEqual(old.issues, []);
    assert.match(prepare([...images, ...sides("Badge.png")]).issues.join(" "), /duplicate/i);
    assert.match(prepare(videos, [], "videos").issues.join(" "), /Unmatched video/);
  });
}
