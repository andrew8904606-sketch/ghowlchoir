import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const checks = [];
await page.route('https://player.bilibili.com/**', r => r.fulfill({body:'<html>Bilibili player network stub</html>',contentType:'text/html'}));
await mkdir(".qa/screenshots", { recursive: true });
try {
  for (const route of [
    "/",
    "/about/",
    "/history/",
    "/performances/",
    "/join/",
    "/contact/",
    "/performances/meet-you-2026/",
  ]) {
    const r = await page.goto("http://127.0.0.1:4173" + route, {
      waitUntil: "networkidle",
    });
    assert.equal(r.status(), 200);
    assert.equal(await page.locator("h1").count(), 1);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `overflow ${route} at ${width}`,
      );
    }
    checks.push(`public ${route} + 360/768/1440 widths`);
  }
  await page.goto("http://127.0.0.1:4173/performances/");
  await page.locator("#search").fill("夏日");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  assert.equal(await page.locator("[data-performance]:visible").count(), 1);
  await page.locator("#search").fill("不存在的音乐会");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  assert(await page.locator("#empty").isVisible());
  await page.locator("#reset").click();
  assert.equal(await page.locator("[data-performance]:visible").count(), 11);
  checks.push("performance filters and reset");
  await page.goto("http://127.0.0.1:4173/performances/meet-you-2026/");
  assert.equal(await page.locator('iframe').count(), 0);
  await page.locator('.video-poster').click();
  await page.locator('iframe').waitFor();
  assert.match(await page.locator('iframe').getAttribute('src'), /bvid=BV18T7K6CEV7/);
  assert.equal(await page.locator('.track[aria-pressed="true"]').count(),1);
  assert.equal(await page.locator('.track').count(),23);
  const concerts=[['world-echo-2025',16],['star-journey-2026',19],['summer-record-2024',28],['distance-2023',3],['summer-2022',11],['zhongshan-love-2021',1],['friends-iii-2019',7]];
  for(const [slug,count] of concerts){
    await page.goto('http://127.0.0.1:4173/performances/'+slug+'/');
    const tracks=page.locator('.track');
    assert.equal(await tracks.count(),count);
    assert.equal(await tracks.first().getAttribute('aria-pressed'),'true');
    await page.locator('.video-poster').click();
    await page.locator('iframe').waitFor();
    assert.equal(await page.locator('#playing-title').textContent(),await tracks.first().locator('b').textContent());
    if(count>1){
      const target=tracks.nth(count-1);
      await target.click();
      const url=new URL(await page.locator('iframe').getAttribute('src'));
      assert.equal(url.searchParams.get('cid'),await target.getAttribute('data-cid'));
      assert.equal(url.searchParams.get('p'),await target.getAttribute('data-page'));
      assert.equal(new URL(await page.locator('#bili-link').getAttribute('href')).searchParams.get('p'),await target.getAttribute('data-page'));
      assert.equal(await page.locator('.track[aria-pressed="true"]').count(),1);
    }
    assert.equal(await page.locator('#nav a[aria-current="page"]').textContent(),'演出影像');
    await page.locator('#nav').getByRole('link',{name:'首页',exact:true}).click();
    assert.equal(new URL(page.url()).pathname,'/');
  }
  assert.equal(await page.getByRole('link',{name:'认识合声背后的我们 ↗'}).getAttribute('href'),'/about/');
  checks.push('8 concerts: default first segment, unique selection, CID and Bilibili P links; home navigation');
  await page.goto('http://127.0.0.1:4173/performances/');
  assert.equal(await page.locator('a[href="/performances/world-echo-2025/"] img').count(),0);
  await page.locator('#year').selectOption('2025');
  assert.equal(await page.locator('[data-performance]:visible').count(),2);
  await page.locator('#year').focus();
  const focus=await page.locator('#year').evaluate(e=>({shadow:getComputedStyle(e).boxShadow,font:getComputedStyle(e).fontSize,height:e.getBoundingClientRect().height}));
  assert.equal(focus.font,'16px');assert(focus.height>=44);assert(!focus.shadow.includes('7px'));
  await page.screenshot({path:'.qa/screenshots/performances-filter.png',fullPage:true});
  checks.push('year filter, neutral focus style, text concert cover');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:4173/");
  await page.getByRole("button", { name: "打开导航" }).click();
  assert.equal(
    await page.locator(".menu-button").getAttribute("aria-expanded"),
    "true",
  );
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator(".menu-button").getAttribute("aria-expanded"),
    "false",
  );
  checks.push("mobile menu open/escape");
  await page.screenshot({
    path: ".qa/screenshots/home-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: ".qa/screenshots/home-desktop.png",
    fullPage: true,
  });
  const base = "http://127.0.0.1:4174";
  for (const route of [
    "/api/resources",
    "/api/resources/demo-plan/preview",
    "/api/resources/demo-score/download",
  ]) {
    assert.equal((await context.request.get(base + route)).status(), 401);
    assert.equal((await context.request.head(base + route)).status(), 401);
  }
  checks.push("anonymous GET and HEAD denied");
  for(const route of ['/api/admin/uploads','/api/admin/storage']) {
    assert.equal((await context.request.post(base+route,{headers:{Origin:base}})).status(),401);
  }
  checks.push('anonymous cloud upload and connection probe denied');
  assert.equal(
    (
      await context.request.post(base + "/api/review", {
        headers: { Origin: "https://evil.test" },
      })
    ).status(),
    403,
  );
  checks.push("foreign origin review entry denied");
  await page.goto(base + "/login", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "以示例团干身份体验 ↗" }).click();
  await page.waitForURL(base + "/");
  await page.waitForLoadState("networkidle");
  assert(
    await page
      .getByText("本地审查模式 · 仅示例资料 · 不连接正式文件存储")
      .isVisible(),
  );
  await page.screenshot({
    path: ".qa/screenshots/workspace-desktop.png",
    fullPage: true,
  });
  checks.push("local officer review login");
  for(const route of ['/api/admin/uploads','/api/admin/storage']) {
    assert.equal((await context.request.post(base+route,{headers:{Origin:base}})).status(),403);
  }
  checks.push('sample officer can never upload to or probe real cloud storage');
  const cookies = await context.cookies();
  assert(cookies.find((c) => c.name === "choir-review")?.httpOnly);
  assert(cookies.find((c) => c.name === "choir-review")?.sameSite === "Strict");
  const list = await (
    await context.request.get(base + "/api/resources")
  ).json();
  assert.equal(list.items.length, 3);
  assert(!JSON.stringify(list).includes("storageKey"));
  assert.equal(
    (
      await context.request.get(base + "/api/resources/demo-score/preview")
    ).status(),
    403,
  );
  assert.equal(
    (
      await context.request.get(base + "/api/resources/unknown/download")
    ).status(),
    404,
  );
  checks.push(
    "metadata redaction, score preview denied, unknown resource denied",
  );
  const download = await context.request.get(
    base + "/api/resources/demo-score/download",
  );
  assert.equal(download.status(), 200);
  assert.match(download.headers()["content-disposition"], /^attachment/);
  assert.match(download.headers()["cache-control"], /no-store/);
  assert((await download.text()).includes("不是真实曲谱"));
  checks.push("score attachment download, no-store");
  assert.equal((await context.request.get(base + "/api/resources/demo-plan/preview")).status(), 403);
  await page.goto(base + "/library");
  await page.getByRole("button", { name: "查看详情 示例-音乐会筹备清单.pdf", exact: true }).click();
  await page.getByRole("button", { name: "新增检索关键词" }).click();
  await page.getByLabel("关键词", { exact: true }).fill("人工测试线索");
  await page.getByRole("button", { name: "确定", exact: true }).click();
  await page.getByRole("button", { name: "修改关键词 人工测试线索", exact: true }).waitFor();
  await page.getByLabel("搜索资料", { exact: true }).fill("人工测试线索");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  assert.equal(await page.locator(".library-row").count(), 1);
  assert.equal(await page.locator('a[href$="/preview"]').count(), 0);
  checks.push("all previews denied; inline keyword editing and keyword search");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: ".qa/screenshots/workspace-mobile.png", fullPage: true });
  await page.goto(base + "/admin/resources");
  await page.getByRole("heading", { name: "上传文件", exact: true }).waitFor();
  assert.equal(await page.getByLabel("选择文件", { exact: true }).count(), 1);
  assert.equal(await page.getByLabel("资料说明").count(), 0);
  checks.push("independent minimal upload page, unchanged workspace navigation");
  const oldCookie = cookies
    .filter((c) => c.name === "choir-review")
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  await page.getByRole("button", { name: "打开工作区导航" }).click();
  await page.getByRole("button", { name: "退出登录 ↗" }).click();
  await page.waitForURL(base + "/login");
  assert.equal(
    (
      await context.request.get(base + "/api/resources/demo-plan/preview", {
        headers: { Cookie: oldCookie },
      })
    ).status(),
    401,
  );
  checks.push("logout invalidates old captured cookie");
  assert.equal(errors.length, 0, JSON.stringify(errors));
  await writeFile(
    ".qa/browser-results.json",
    JSON.stringify(
      { checkedAt: new Date().toISOString(), checks, errors },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ passed: checks.length, checks, errors }, null, 2),
  );
} finally {
  await browser.close();
}
