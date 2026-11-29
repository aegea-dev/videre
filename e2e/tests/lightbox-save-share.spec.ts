import type { Page } from "@playwright/test";
import { expect, test } from "../support/gallery";

// The search library: çiçek.jpg (tiny.jpg, 2,999 bytes), bahçe.jpg and
// deniz.jpg, with stored vectors, so Similar shows in the lightbox too and
// every control a photo can have is on screen at once.

async function openNamed(page: Page, name: string): Promise<void> {
  const items = page.locator("#gallery [data-lb-meta]");
  await expect(items).toHaveCount(3);
  const index = await items.evaluateAll(
    (els, n) => els.findIndex((e) => JSON.parse(e.getAttribute("data-lb-meta")!).name === n),
    name
  );
  await items.nth(index).click();
  await expect(page.locator("#lb")).toHaveClass(/on/);
}

/** Make the browser report that it can, or cannot, share files. */
async function shareSupport(page: Page, supported: boolean): Promise<void> {
  await page.addInitScript((on) => {
    (window as unknown as { __shared: unknown }).__shared = null;
    if (!on) {
      Object.defineProperty(Navigator.prototype, "canShare", { value: undefined, configurable: true });
      Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true });
      return;
    }
    Object.defineProperty(Navigator.prototype, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(Navigator.prototype, "share", {
      configurable: true,
      value: async (data: { files: File[] }) => {
        const f = data.files[0];
        (window as unknown as { __shared: unknown }).__shared = { name: f.name, size: f.size, type: f.type };
      }
    });
  }, supported);
}

test("Save downloads the original under its own name", async ({ page, searchGallery }) => {
  await page.goto(searchGallery.baseURL);
  await openNamed(page, "çiçek.jpg");
  const save = page.locator("#lb-save");
  await expect(save).toBeVisible();
  await expect(save).toHaveAttribute("download", "çiçek.jpg");
  const href = await save.getAttribute("href");
  expect(href).toMatch(/\/api\/files\/[0-9a-f]+\/raw\?original=1$/);
  const response = await page.request.get(searchGallery.baseURL + href);
  expect(response.status()).toBe(200);
  expect((await response.body()).length).toBe(2999);
});

test("Share is hidden where the browser cannot share files", async ({ page, searchGallery }) => {
  await shareSupport(page, false);
  await page.goto(searchGallery.baseURL);
  await openNamed(page, "çiçek.jpg");
  await expect(page.locator("#lb-save")).toBeVisible();
  await expect(page.locator("#lb-share")).toBeHidden();
});

test("Share hands the original file to the share sheet", async ({ page, searchGallery }) => {
  await shareSupport(page, true);
  await page.goto(searchGallery.baseURL);
  await openNamed(page, "çiçek.jpg");
  await page.locator("#lb-share").click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared: unknown }).__shared))
    .toEqual({ name: "çiçek.jpg", size: 2999, type: "image/jpeg" });
});

// Every control visible at once, on a narrow window: none may leave the stage
// or sit on another, and each keeps an outline and a shadow so it shows on a
// photo of its own colour.
test("the lightbox controls stay inside the stage and stay visible", async ({ page, searchGallery }) => {
  await page.setViewportSize({ width: 380, height: 760 });
  await shareSupport(page, true);
  await page.goto(searchGallery.baseURL);
  await openNamed(page, "çiçek.jpg");
  await expect(page.locator("#lb-share")).toBeVisible();
  await expect(page.locator("#lb-similar")).toBeVisible();

  const stage = (await page.locator(".lb-stage").boundingBox())!;
  const boxes = await page.locator(".lb-controls > .lb-btn:visible").evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return { id: e.id, l: r.left, r: r.right, t: r.top, b: r.bottom, border: s.borderTopWidth, shadow: s.boxShadow };
    })
  );
  expect(boxes.map((b) => b.id)).toEqual([
    "lb-similar",
    "lb-rotate-ccw",
    "lb-rotate",
    "lb-save",
    "lb-share",
    "lb-fs",
    "lb-close"
  ]);
  for (const b of boxes) {
    expect(b.l, `${b.id} left of the stage`).toBeGreaterThanOrEqual(stage.x);
    expect(b.r, `${b.id} right of the stage`).toBeLessThanOrEqual(stage.x + stage.width);
    expect(b.border, `${b.id} has no outline`).not.toBe("0px");
    expect(b.shadow, `${b.id} has no shadow`).not.toBe("none");
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const c = boxes[j];
      const overlap = a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;
      expect(overlap, `${a.id} overlaps ${c.id}`).toBe(false);
    }
  }
});
