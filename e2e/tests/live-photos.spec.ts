import type { Page } from "@playwright/test";
import { expect, test } from "../support/gallery";

// liveGallery: IMG_4453.MP4 and IMG_4453.JPG are one Live Photo, kısa.mp4 a
// real short clip, deniz.jpg a still with no clip.

export async function openNamed(page: Page, name: string): Promise<void> {
  const items = page.locator("#gallery [data-lb-meta]");
  await expect(items).toHaveCount(4);
  const index = await items.evaluateAll(
    (els, n) => els.findIndex((e) => JSON.parse(e.getAttribute("data-lb-meta")!).name === n),
    name
  );
  await items.nth(index).click();
  await expect(page.locator("#lb")).toHaveClass(/on/);
}

test("a Live Photo clip has its own badge, a real clip the play badge", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  const live = page.locator('#gallery .vthumb[title="Live Photo clip"]');
  await expect(live).toHaveCount(1);
  await expect(live.locator(".lbadge")).toHaveCount(1);
  await expect(live.locator(".vbadge")).toHaveCount(0);
  await expect(page.locator("#gallery .vbadge")).toHaveCount(1);
});

test("a Live Photo clip's lightbox says what it is", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await openNamed(page, "IMG_4453.MP4");
  await expect(page.locator("#lbMeta .lb-live-row")).toHaveText("Live Photo clip");
  await page.keyboard.press("Escape");
  await openNamed(page, "kısa.mp4");
  await expect(page.locator("#lbMeta .lb-live-row")).toHaveCount(0);
});
