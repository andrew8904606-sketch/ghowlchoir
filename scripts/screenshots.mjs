import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
await mkdir(".qa/screenshots", { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });
await page.screenshot({
  path: ".qa/screenshots/home-desktop.png",
  fullPage: true,
});
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({
  path: ".qa/screenshots/home-mobile.png",
  fullPage: true,
});
await page.goto("http://127.0.0.1:4174/login", { waitUntil: "networkidle" });
await page.screenshot({
  path: ".qa/screenshots/login-mobile.png",
  fullPage: true,
});
console.log(JSON.stringify({ title: await page.title(), errors }));
await browser.close();
