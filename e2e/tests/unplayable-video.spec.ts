import type { Page } from "@playwright/test";
import { expect, test } from "../support/gallery";

// A browser decodes few video formats, and which ones differs by browser and
// platform. Measured on Linux: Chromium plays HEVC as sound with no picture,
// and neither Chromium nor Firefox decodes Motion JPEG. The lightbox must not
// leave a black frame or a dead player: it keeps the poster, says which
// format, and offers Save and Open in video player.

async function openClip(page: Page, name: string): Promise<void> {
  const tile = page.locator(`#gallery [data-lb-type="video"][data-lb-meta*="${name}"]`);
  await expect(tile).toHaveCount(1);
  await tile.click();
  await expect(page.locator("#lb")).toHaveClass(/on/);
}

const notice = (page: Page) => page.locator("#lb-unplayable");

test("an HEVC clip Chromium cannot show keeps its poster and names the format", async ({
  page,
  browserName,
  codecGallery
}) => {
  test.skip(
    browserName !== "chromium" || process.platform !== "linux",
    "measured in Chromium on Linux; Chromium on macOS can decode HEVC"
  );
  await page.goto(codecGallery.baseURL);
  await openClip(page, "gece.mov");

  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText("This browser can't play HEVC video.");
  await expect(notice(page)).toContainText("Firefox and your video player can.");
  await expect(page.locator("#lb-vid")).toBeHidden();
  const poster = page.locator("#lb-img");
  await expect(poster).toBeVisible();
  await expect(poster).toHaveAttribute("src", /\/raw\?size=480/);
  // A click zooms a photo; the poster of a clip must not, or zoom would load
  // the clip itself as an image.
  await poster.click();
  await expect(poster).not.toHaveAttribute("style", /scale/);
  await expect(notice(page).locator(".lb-unplayable-save")).toHaveAttribute("href", /\/raw\?original=1$/);
  await expect(notice(page).locator(".lb-unplayable-save")).toHaveAttribute("download", "gece.mov");
  await expect(notice(page).locator(".lb-unplayable-open")).toBeVisible();
});

test("a Motion JPEG clip with sound says so and plays no sound", async ({ page, codecGallery }) => {
  await page.goto(codecGallery.baseURL);
  await openClip(page, "eski kamera.mov");

  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText("This browser can't play Motion JPEG video.");
  await expect(notice(page)).not.toContainText("Firefox");
  await expect(page.locator("#lb-vid")).toBeHidden();
  expect(await page.locator("#lb-vid").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await expect(notice(page).locator(".lb-unplayable-save")).toHaveAttribute("download", "eski kamera.mov");
});

test("Open in video player asks the gallery to open the file", async ({ page, codecGallery }) => {
  // The server side has its own tests; a CI runner must not start a player.
  let posted: { url: string; type: string | null } | null = null;
  await page.route("**/api/files/*/open", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    posted = { url: route.request().url(), type: route.request().headers()["content-type"] ?? null };
    await route.fulfill({ status: 204 });
  });
  await page.goto(codecGallery.baseURL);
  await openClip(page, "eski kamera.mov");
  await notice(page).locator(".lb-unplayable-open").click();
  await expect.poll(() => posted).not.toBeNull();
  expect(posted!.url).toMatch(/\/api\/files\/[0-9a-f]{64}\/open$/);
  expect(posted!.type).toBe("application/json");
});

test("a clip the browser plays shows no notice, and stepping on clears one", async ({ page, codecGallery }) => {
  await page.goto(codecGallery.baseURL);
  await openClip(page, "eski kamera.mov");
  await expect(notice(page)).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#lbMeta .lb-fname span")).toHaveText("kısa.mp4");
  await expect(notice(page)).toBeHidden();
  await expect(page.locator("#lb-vid")).toBeVisible();
  await expect
    .poll(() => page.locator("#lb-vid").evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBeGreaterThan(0);
});
