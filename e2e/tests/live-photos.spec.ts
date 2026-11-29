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

async function clipHashOf(page: Page, name: string): Promise<string> {
  return page
    .locator("#gallery [data-lb-meta]")
    .evaluateAll(
      (els, n) => els.map((e) => JSON.parse(e.getAttribute("data-lb-meta")!)).find((m) => m.name === n)!.live_clip,
      name
    );
}

test("hovering a Live Photo's badge shows its clip over the still, leaving hides it", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await expect(page.locator("#gallery [data-lb-meta]")).toHaveCount(4);
  const clip = await clipHashOf(page, "IMG_4453.JPG");
  expect(clip).toBeTruthy();
  // Never answered: the clip neither plays nor fails while the test looks.
  await page.route(`**/api/files/${clip}/raw`, () => {});
  await openNamed(page, "IMG_4453.JPG");
  const badge = page.locator("#lb-live");
  await expect(badge).toBeVisible();
  // The stage resizes to the still once it loads, moving the badge; hover after.
  await page.waitForFunction(() => {
    const i = document.getElementById("lb-img") as HTMLImageElement;
    return i.complete && i.naturalWidth > 0;
  });
  await badge.hover();
  const vid = page.locator("#lb-live-vid");
  await expect(vid).toBeVisible();
  await expect(vid).toHaveAttribute("src", `/api/files/${clip}/raw`);
  expect(await vid.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await page.mouse.move(1, 1);
  await expect(vid).toBeHidden();
  await expect(page.locator("#lb-img")).toBeVisible();
});

test("a clip the browser cannot play strikes the badge and keeps the still", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await expect(page.locator("#gallery [data-lb-meta]")).toHaveCount(4);
  const clip = await clipHashOf(page, "IMG_4453.JPG");
  await page.route(`**/api/files/${clip}/raw`, (route) =>
    route.fulfill({ status: 200, contentType: "video/quicktime", body: Buffer.from("not a video at all") })
  );
  await openNamed(page, "IMG_4453.JPG");
  await expect(page.locator("#lb-live")).toBeVisible();
  // The stage resizes to the still once it loads, moving the badge; hover after.
  await page.waitForFunction(() => {
    const i = document.getElementById("lb-img") as HTMLImageElement;
    return i.complete && i.naturalWidth > 0;
  });
  await page.locator("#lb-live").hover();
  await expect(page.locator("#lb-live")).toHaveClass(/broken/);
  await expect(page.locator("#lb-live")).toHaveAttribute("title", "Motion cannot be played in this browser");
  await expect(page.locator("#lb-live-vid")).toBeHidden();
  await expect(page.locator("#lb-img")).toBeVisible();
});

test("a still with no clip, and a clip, show no LIVE badge", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await openNamed(page, "deniz.jpg");
  await expect(page.locator("#lb-live")).toBeHidden();
  await page.keyboard.press("Escape");
  await openNamed(page, "IMG_4453.MP4");
  await expect(page.locator("#lb-live")).toBeHidden();
});

test("the Filter panel offers Live Photo clips under Type", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await page.locator("#qbox-caret").click();
  const column = (title: string) =>
    page.locator("#qbox-options .qopt-col", { has: page.locator("h3", { hasText: title }) });
  await expect(column("Type").locator(".qopt-group[data-key=is] .qopt-val")).toHaveText(["live"]);
  await expect(column("Rating and marks").locator(".qopt-group[data-key=is] .qopt-val")).toHaveText([
    "creation",
    "liked"
  ]);
});

test("is: values picked from two Filter panel columns combine with AND", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  await page.locator("#qbox-caret").click();
  const column = (title: string) =>
    page.locator("#qbox-options .qopt-col", { has: page.locator("h3", { hasText: title }) });
  const live = column("Type").locator(".qopt-group[data-key=is] .qopt-val", { hasText: "live" });
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await column("Rating and marks").locator(".qopt-group[data-key=is] .qopt-val", { hasText: "liked" }).click();
  await page.locator(".qopt-apply").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toContain("is:live");
  const q = new URL(page.url()).searchParams.get("q")!;
  expect(q).toContain("is:liked");
  expect(q).not.toContain(" OR ");
});

test("trashing a Live Photo's clip takes the LIVE badge off its still", async ({ page, liveGallery }) => {
  await page.goto(liveGallery.baseURL);
  const items = page.locator("#gallery [data-lb-meta]");
  await expect(items).toHaveCount(4);
  const clip = await clipHashOf(page, "IMG_4453.JPG");
  // The library is shared with the other tests, so nothing is really moved:
  // the server answers as if the clip went to the Trash.
  await page.route("**/api/files/delete", (route) => {
    const dry = JSON.parse(route.request().postData()!).dry_run;
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        dry ? { items: 1, files: 1, photos: 0, videos: 1, extra_copies: 0 } : { trashed: [clip], failed: [] }
      )
    });
  });
  await page.locator(".gallery-toolbar .select-toggle").first().click();
  const index = await items.evaluateAll(
    (els) => els.findIndex((e) => JSON.parse(e.getAttribute("data-lb-meta")!).name === "IMG_4453.MP4")
  );
  await items.nth(index).click();
  await page.locator('#file-sel-bar [data-sel-act="delete"]').click();
  await page.locator("dialog.sel-confirm [data-yes]").click();
  await expect(items).toHaveCount(3);
  expect(await clipHashOf(page, "IMG_4453.JPG")).toBeNull();
  await page.locator(".gallery-toolbar .select-toggle").first().click();
  const still = await items.evaluateAll(
    (els) => els.findIndex((e) => JSON.parse(e.getAttribute("data-lb-meta")!).name === "IMG_4453.JPG")
  );
  await items.nth(still).click();
  await expect(page.locator("#lb")).toHaveClass(/on/);
  await expect(page.locator("#lb-live")).toBeHidden();
});
