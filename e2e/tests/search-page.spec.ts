import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, openLibraryDb, preferListView, test, type GallerySession } from "../support/gallery";

// The search library stores vectors for çiçek (the example), bahçe (close to
// it) and deniz (far), so Similar ranks for real without a model. A text
// query needs SigLIP, so that test answers /api/search?q= itself.

async function hashOf(page: Page, gallery: GallerySession, name: string): Promise<string> {
  const body = await (await page.request.get(`${gallery.baseURL}/api/files?limit=50`)).json();
  const file = (body.files as { path: string; hash: string }[]).find((f) => f.path.endsWith(`/${name}`));
  if (!file) throw new Error(`${name} is not in the library`);
  return file.hash;
}

function rankedNames(page: Page) {
  return page.locator("#gallery .card .card-meta[title]");
}

test("Similar opens as a page that a bookmark reopens", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  await page.goto(searchGallery.baseURL);
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  await page.locator("#gallery .card", { hasText: "çiçek.jpg" }).locator(".similar-btn").click();
  await expect(page).toHaveURL(`${searchGallery.baseURL}/search?like=${hash}&from=%2F`);
  await expect(page.locator("#search-head")).toContainText("Similar to çiçek.jpg");
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg", "deniz.jpg"]);
  await expect(page.locator("#gallery .card .score").first()).toBeVisible();

  await page.reload();
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg", "deniz.jpg"]);
});

test("a search page shows more of its ranking, a page at a time", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const path = join(searchGallery.libraryRoot, ".videre", "gallery.json");
  const stored = JSON.parse(await readFile(path, "utf8"));
  stored.routes.search = { pageSize: 1 };
  await writeFile(path, JSON.stringify(stored));
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  const more = page.locator("#gallery-more");

  await page.goto(`${searchGallery.baseURL}/search?like=${hash}`);
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg"]);
  await expect(more).toHaveText("Show more");
  await more.click();
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg", "deniz.jpg"]);
  await expect(more).toBeHidden();
  await expect(page.locator("#search-head .results-count")).toHaveText("2 similar");
});

// The toolbar's Sort orders the similar set itself: it never swaps the
// ranking for the whole library.
test("Sort on a Similar page orders the similar set, not the library", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}`);
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg", "deniz.jpg"]);

  await page.locator(".sort-select").selectOption("name");
  const desc = (await page.locator(".sort-dir-btn").getAttribute("aria-pressed")) === "true";
  await expect(rankedNames(page)).toHaveText(desc ? ["deniz.jpg", "bahçe.jpg"] : ["bahçe.jpg", "deniz.jpg"]);
  await page.locator(".sort-dir-btn").click();
  await expect(rankedNames(page)).toHaveText(desc ? ["bahçe.jpg", "deniz.jpg"] : ["deniz.jpg", "bahçe.jpg"]);
  await expect(page.locator("#search-head")).toContainText("Similar to çiçek.jpg");
  await expect(page.locator("#gallery .card .score")).toHaveCount(2);
});

test("Similarity restores the ranking, and a sorted set still shows more", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const path = join(searchGallery.libraryRoot, ".videre", "gallery.json");
  const stored = JSON.parse(await readFile(path, "utf8"));
  stored.routes.search = { pageSize: 1 };
  await writeFile(path, JSON.stringify(stored));
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}`);
  await expect(page.locator(".sort-select")).toHaveValue("similarity");
  await page.locator(".sort-select").selectOption("name");
  await expect(rankedNames(page)).toHaveCount(1);
  await page.locator("#gallery-more").click();
  await expect(rankedNames(page)).toHaveCount(2);
  await page.locator(".sort-select").selectOption("similarity");
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg"]);
});

test("a Similar page names its floor", async ({ page, searchGallery }) => {
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}`);
  await expect(page.locator("#search-head")).toContainText("2 similar");
  await expect(page.locator("#search-head .results-floor")).toHaveText("score ≥ 0.65");
  await expect(page.locator("#search-head .results-floor")).toHaveAttribute("href", "/settings/config");
});

test("a search page ranks within its query's filters", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  const deniz = await hashOf(page, searchGallery, "deniz.jpg");
  const db = openLibraryDb(searchGallery.libraryRoot);
  db.exec(`CREATE TABLE IF NOT EXISTS photo_tags (hash TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (hash, tag));
           DELETE FROM photo_tags; INSERT INTO photo_tags VALUES ('${deniz}', 'deniz');`);
  db.close();
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}&q=${encodeURIComponent("tag:deniz")}`);
  await expect(rankedNames(page)).toHaveText(["deniz.jpg"]);
  await expect(page.locator(".qbox .qchip")).toContainText("deniz");
});

test("a text search has its own page too", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const bahce = await hashOf(page, searchGallery, "bahçe.jpg");
  await page.route((url) => url.pathname === "/api/search", (route) =>
    route.fulfill({ json: { total: 1, results: [{ hash: bahce, score: 0.42 }] } }));
  await page.goto(`${searchGallery.baseURL}/search?q=${encodeURIComponent("kırmızı çiçek")}`);
  await expect(page.locator("#search-head")).toContainText("Results for “kırmızı çiçek”");
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg"]);
  await expect(page.locator("#gallery .card .score")).toHaveText("0.420");
});

// Words rank, and a search ranks by words or by an example, never both: words
// typed on a Similar page start a word search, while a filter narrows the
// example's ranking.
test("words typed on a Similar page search by those words", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  const bahce = await hashOf(page, searchGallery, "bahçe.jpg");
  await page.route((url) => url.pathname === "/api/search" && !url.searchParams.has("like"), (route) =>
    route.fulfill({ json: { total: 1, results: [{ hash: bahce, score: 0.42 }] } }));
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}&from=%2F`);
  await expect(page.locator("#search-head")).toContainText("Similar to çiçek.jpg");

  const input = page.locator("#nav-search");
  await input.fill("kırmızı");
  await input.press("Enter");
  await expect(page.locator("#search-head")).toContainText("Results for “kırmızı”");
  expect(new URL(page.url()).searchParams.has("like")).toBe(false);
  await expect(rankedNames(page)).toHaveText(["bahçe.jpg"]);
  await expect(page.locator(".query-status.query-error")).toHaveCount(0);
});

test("a filter typed on a Similar page keeps its example", async ({ page, searchGallery }) => {
  await preferListView(searchGallery);
  const hash = await hashOf(page, searchGallery, "çiçek.jpg");
  await page.goto(`${searchGallery.baseURL}/search?like=${hash}`);
  await expect(page.locator("#search-head")).toContainText("Similar to çiçek.jpg");

  const input = page.locator("#nav-search");
  await input.fill("type:image");
  await input.press("Enter");
  await expect(page).toHaveURL(`${searchGallery.baseURL}/search?like=${hash}&q=type%3Aimage`);
  await expect(page.locator("#search-head")).toContainText("Similar to çiçek.jpg");
});
