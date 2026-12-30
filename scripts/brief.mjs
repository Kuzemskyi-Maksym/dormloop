// docs/business-brief.md → docs/business-brief.pdf. Fails unless it fits exactly one A4 page.
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { marked } from "marked";

const html = await marked.parse(await readFile("docs/business-brief.md", "utf8"));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<!doctype html><html lang="en"><title>DormLoop business brief</title><style>
@page{size:A4;margin:11mm 15mm}
body{margin:0;font:11.6pt/1.38 "Segoe UI",Arial,sans-serif;color:#10233a}
h1{font-size:20pt;margin:0 0 1mm;color:#1546d8}h1+p{margin:0;color:#4a5f75}
h2{font-size:13pt;margin:2.6mm 0 .4mm}p,ul{margin:0}ul{padding-left:5mm}
small{display:block;margin-top:2.5mm;padding-top:1.5mm;border-top:1px solid #c5d3dd;font-size:9pt;line-height:1.3;color:#4a5f75}
</style>${html}</html>`);
const pdf = await page.pdf({ path: "docs/business-brief.pdf", preferCSSPageSize: true, tagged: true });
await browser.close();
const pages = pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0;
console.log(`docs/business-brief.pdf: ${pages} page(s)`);
if (pages !== 1) process.exitCode = 1;
