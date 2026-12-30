// Renders the PNG icons from public/icon.svg. Run: node scripts/icons.mjs
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const svg = await readFile("public/icon.svg", "utf8");
const browser = await chromium.launch();
const render = async (size, file, markup, transparent = false) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
  await page.screenshot({ path: file, omitBackground: transparent });
  await page.close();
};
for (const size of [180, 192, 512]) await render(size, `public/icon-${size}.png`, svg);
await render(96, "public/badge.png", svg.replace(/<rect[^>]*>/, ""), true);
await browser.close();
