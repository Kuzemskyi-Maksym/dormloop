// Takes the screenshots in docs/screenshots. Run: BASE_URL=https://… node scripts/shots.mjs [out-dir] [lang]
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, devices } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3100";
const [out = "docs/screenshots", lang = "en"] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["Pixel 7"], locale: "en-GB", timezoneId: "Europe/Kyiv" });
await context.addCookies([{ name: "lang", value: lang, url: base }]);
const page = await context.newPage();
const shot = (name, fullPage = true) => page.screenshot({ path: `${out}/${name}.png`, fullPage });

await page.goto(base);
await page.waitForTimeout(700);
await shot("1-home");

await page.goto(`${base}/l/demo`);
await page.getByTestId("machine-1").waitFor();
await page.waitForTimeout(700);
await shot("2-laundry");
const take = page.getByTestId("machine-1").getByRole("button").first();
if (await take.isVisible()) {
  await take.click();
  await page.locator("[name=room]").fill("412");
  await page.waitForTimeout(300);
  await shot("3-take-a-machine", false);
}
await page.goto(`${base}/l/demo/things`);
await page.getByTestId("items-offer").waitFor();
await shot("4-things-board");

await page.goto(`${base}/admin/00000000-0000-4000-8000-000000000001#demo`);
await page.getByTestId("stats").waitFor();
await shot("5-admin");
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /PDF/ }).click()]);
const pdf = path.join(tmpdir(), "dormloop-poster.pdf");
await download.saveAs(pdf);
// Needs Python with PyMuPDF (pip install pymupdf).
execFileSync("python", ["-c", "import sys, pymupdf; pymupdf.open(sys.argv[1])[0].get_pixmap(dpi=110).save(sys.argv[2])", pdf, `${out}/6-poster.png`]);
await browser.close();
