import { createServer } from "node:http";
import { mkdir, writeFile, cp, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const root = process.cwd(),
  base = "http://127.0.0.1:4183",
  out = path.join(root, ".qa/screenshots/public-redesign");
await mkdir(out, { recursive: true });
const snapshot = await mkdtemp(path.join(root, ".qa/public-redesign-build-"));
await cp(path.join(root, "apps/public-site/dist"), snapshot, {
  recursive: true,
});
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, base).pathname);
    const filename = path.resolve(
      snapshot,
      "." + pathname + (pathname.endsWith("/") ? "index.html" : ""),
    );
    if (!filename.startsWith(snapshot + path.sep)) throw Error();
    const body = await readFile(filename);
    res.writeHead(200, {
      "Content-Type":
        types[path.extname(filename)] || "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Missing public fixture");
  }
});
await new Promise((resolve) => server.listen(4183, "127.0.0.1", resolve));
let logs = "",
  browser;
const checks = [];
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert(ready, logs);
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : undefined),
  });
  const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    }),
    page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let playerRequests = 0;
  await context.route("https://player.bilibili.com/**", (route) => {
    playerRequests++;
    return route.fulfill({
      contentType: "text/html",
      body: "<html><body>Official player network stub</body></html>",
    });
  });
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    for (const route of [
      "/",
      "/about/",
      "/performances/",
      "/performances/meet-you-2026/",
      "/history/",
      "/join/",
      "/contact/",
      "/privacy/",
    ]) {
      const response = await page.goto(base + route, {
        waitUntil: "networkidle",
      });
      assert.equal(response.status(), 200, `${route} at ${width}`);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator("h1").count(), 1, route);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `${route} overflow ${width}`,
      );
      assert.equal(
        await page.locator("iframe").count(),
        0,
        "No iframe before deliberate activation",
      );
      if (
        (width === 390 || width === 1440) &&
        ["/", "/about/", "/performances/"].includes(route)
      )
        await page.screenshot({
          path: path.join(
            out,
            `${route === "/" ? "home" : route.split("/")[1]}-${width}.png`,
          ),
          fullPage: true,
        });
      if (route === "/join/")
        assert(
          await page
            .getByText("2026 · 本轮招新已结束", { exact: true })
            .isVisible(),
        );
      if (route === "/about/" && width < 768) {
        const tabs = page.getByRole("tab");
        for (let i = 0; i < 4; i++) {
          const box = await tabs.nth(i).boundingBox();
          assert(box.x >= 0 && box.x + box.width <= width);
          assert(box.height >= 44);
        }
      }
    }
  }
  assert.equal(playerRequests, 0);
  checks.push(
    "8 routes at 360/390/768/1440: one title, no page overflow, no premature player requests, ended recruitment remains explicit",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const [slug, count] of [
    ["meet-you-2026", 23],
    ["star-journey-2026", 19],
    ["world-echo-2025", 16],
    ["summer-record-2024", 28],
    ["snow-2024", 12],
    ["distance-2023", 3],
    ["summer-2022", 11],
    ["zhongshan-love-2021", 1],
    ["friends-iii-2019", 7],
  ]) {
    await page.goto(`${base}/performances/${slug}/`);
    const tracks = page.locator(".track");
    assert.equal(await tracks.count(), count);
    assert.equal(await page.locator("iframe").count(), 0);
    await page.locator(".video-poster").click();
    await page.locator(".loaded-help").waitFor();
    const target = tracks.last();
    await target.click();
    const url = new URL(await page.locator("iframe").getAttribute("src"));
    assert.equal(
      url.searchParams.get("bvid"),
      await target.getAttribute("data-play"),
    );
    assert.equal(
      url.searchParams.get("p"),
      await target.getAttribute("data-page"),
    );
    assert.equal(
      url.searchParams.get("cid"),
      await target.getAttribute("data-cid"),
    );
    assert.equal(await page.locator('.track[aria-pressed="true"]').count(), 1);
    assert.equal(await page.locator("iframe").count(), 1);
  }
  for (const slug of ["cloud-letter-2025", "winter-2022"]) {
    assert.equal(
      (await page.goto(`${base}/performances/${slug}/`)).status(),
      200,
    );
    assert.equal(await page.locator("iframe").count(), 0);
    assert(
      await page.getByRole("link", { name: "前往影像账号 ↗" }).isVisible(),
    );
  }
  checks.push(
    "all 11 concert routes retain verified records; 9 setlists preserve segment counts, BV/CID/P links and one selected segment",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/");
  await page.getByRole("button", { name: "打开导航", exact: true }).click();
  assert.equal(await page.locator("#main").evaluate((el) => el.inert), true);
  await page.keyboard.press("End"); // Does not move focus out of the menu.
  await page.locator("#nav a").last().focus();
  await page.keyboard.press("Tab");
  assert(
    await page
      .locator(".mobile-nav-close")
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("Escape");
  assert(
    await page
      .getByRole("button", { name: "打开导航", exact: true })
      .evaluate((el) => el === document.activeElement),
  );
  assert.equal(await page.locator("#main").evaluate((el) => el.inert), false);
  await page.getByRole("button", { name: "打开导航", exact: true }).click();
  await page
    .locator("#nav")
    .getByRole("link", { name: "关于东团", exact: true })
    .click();
  await page.waitForURL(base + "/about/");
  assert.equal(
    await page.locator(".menu-button").getAttribute("aria-expanded"),
    "false",
  );
  checks.push(
    "mobile navigation opens, traps focus, closes with Escape and links, restores trigger and page access",
  );
  const firstPhoto = page.locator(".about-main a[data-photo]");
  await firstPhoto.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await firstPhoto.click();
  const viewer = page.getByRole("dialog", { name: "照片查看器" });
  await viewer.waitFor();
  await page.locator("#viewer-image").evaluate((image) => image.decode());
  const caption = await page.locator("#photo-caption").innerText();
  await page.keyboard.press("ArrowRight");
  assert.notEqual(await page.locator("#photo-caption").innerText(), caption);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("#photo-caption").innerText(), caption);
  await page.keyboard.press("Escape");
  assert(await firstPhoto.evaluate((el) => el === document.activeElement));
  assert(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2);
  await firstPhoto.evaluate(
    (link) => (link.href = link.href + "?failure-fixture=1"),
  );
  await page.route(
    "**/assets/images/concert-conductor.webp?failure-fixture=1",
    (route) => route.abort(),
  );
  await firstPhoto.click();
  await page.locator(".viewer-failure").waitFor();
  assert(await page.locator("#photo-caption").innerText());
  await page.unroute(
    "**/assets/images/concert-conductor.webp?failure-fixture=1",
  );
  await page.getByRole("button", { name: "重试加载", exact: true }).click();
  await page.locator("#viewer-image").evaluate((image) => image.decode());
  await page.getByRole("button", { name: "关闭照片", exact: true }).click();
  checks.push(
    "photo viewer supports keyboard switching, Escape, scroll/focus restoration and image failure/retry without losing captions",
  );
  await page.getByRole("tab", { name: "女高音" }).click();
  const panel = page.getByRole("tabpanel");
  await panel.scrollIntoViewIfNeeded();
  await page.getByRole("tab", { name: "女高音" }).focus();
  const panelTop = await panel.evaluate((el) => el.getBoundingClientRect().top);
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await page
      .getByRole("tab", { name: "女低音" })
      .getAttribute("aria-selected"),
    "true",
  );
  assert.match(
    await page.getByRole("tabpanel").locator("img").getAttribute("src"),
    /alto-group/,
  );
  await page.keyboard.press("End");
  assert.equal(
    await page
      .getByRole("tab", { name: "男低音" })
      .getAttribute("aria-selected"),
    "true",
  );
  await page.keyboard.press("Home");
  assert.equal(
    await page
      .getByRole("tab", { name: "女高音" })
      .getAttribute("aria-selected"),
    "true",
  );
  await page.keyboard.press("Tab");
  assert(
    await page
      .getByRole("tabpanel")
      .evaluate((el) => el === document.activeElement),
  );
  assert(
    Math.abs(
      (await panel.evaluate((el) => el.getBoundingClientRect().top)) - panelTop,
    ) < 2,
  );
  assert(await page.getByText("还有钢琴伴奏", { exact: true }).isVisible());
  checks.push(
    "voice tabs switch real images, support arrows/Home/End/Tab, preserve panel position, include piano accompaniment",
  );
  await page.goto(base + "/performances/");
  const input = page.getByRole("searchbox", { name: "搜索音乐会或曲目" });
  await input.fill("人间共鸣");
  assert.equal(
    await page.locator("[data-performance]:visible").count(),
    11,
    "typing alone must not submit",
  );
  await input.press("Enter");
  assert.equal(await page.locator("[data-performance]:visible").count(), 1);
  assert.equal(await page.locator("[data-concert-player]").count(), 0);
  assert.match(
    await page.locator("#result-count").innerText(),
    /人间共鸣.*1 场/,
  );
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  await page.locator("#year").selectOption("2025");
  assert.equal(await page.locator("[data-performance]:visible").count(), 2);
  await input.fill("不存在的演出");
  await input.press("Enter");
  await page.locator("#empty").waitFor();
  await page
    .locator("#empty")
    .getByRole("button", { name: "清除筛选", exact: true })
    .click();
  assert.equal(await page.locator("[data-performance]:visible").count(), 11);
  await page.locator("#year").selectOption("2025");
  await page.locator("#performances").scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.locator("[data-performance]:visible a").first().click();
  await page.waitForURL(/\/performances\/star-journey-2026\//);
  await page.getByRole("link", { name: "← 全部演出", exact: true }).click();
  await page.waitForURL(/\/performances\//);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator("#year").inputValue(), "2025");
  await page.waitForFunction((y) => Math.abs(window.scrollY - y) < 8, scrollY);
  await page.getByRole("button", { name: "清除筛选", exact: true }).click();
  checks.push(
    "submitted real-track search, live year filter, active conditions, no-result recovery and return-to-archive filter/scroll restoration",
  );
  await page.goto(base + "/performances/meet-you-2026/");
  assert.equal(await page.locator(".track:visible").count(), 3);
  await page
    .getByRole("button", { name: "展开全部曲目 ↓", exact: true })
    .click();
  assert.equal(await page.locator(".track:visible").count(), 23);
  const last = page.locator(".track").last();
  await last.scrollIntoViewIfNeeded();
  const trackScroll = await page.evaluate(() => window.scrollY);
  await last.click();
  assert(
    Math.abs((await page.evaluate(() => window.scrollY)) - trackScroll) < 4,
    "selection must not jump to player",
  );
  assert.equal(await last.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("iframe").count(), 0);
  await page.getByRole("button", { name: "收起曲目 ↑", exact: true }).click();
  assert.equal(await page.locator(".track:visible").count(), 4);
  assert(await last.isVisible());
  await page
    .locator(".track-selection-note")
    .getByRole("link", { name: "返回播放器 ↑" })
    .click();
  await page.getByRole("button", { name: /加载演出影像：/ }).click();
  await page.locator(".loaded-help").waitFor();
  assert.equal(await page.locator("iframe").count(), 1);
  assert.match(await page.locator("iframe").getAttribute("src"), /autoplay=0/);
  await page.locator(".track").first().click();
  await page.locator(".loaded-help").waitFor();
  assert.equal(await page.locator("iframe").count(), 1);
  assert.equal(await page.locator('.track[aria-pressed="true"]').count(), 1);
  assert.equal(
    await page.locator("#playing-title").innerText(),
    await page.locator(".track").first().locator("b").innerText(),
  );
  checks.push(
    "mobile setlist starts with three, expands/collapses while retaining selected segment, never forces scroll, loads one non-autoplay iframe only on request",
  );
  await page.goto(base + "/performances/star-journey-2026/");
  await context.unroute("https://player.bilibili.com/**");
  await context.route(
    "https://player.bilibili.com/**",
    () => new Promise(() => {}),
  );
  await page.clock.install();
  await page.getByRole("button", { name: /加载演出影像：/ }).click();
  await page.getByText("正在加载影像…", { exact: true }).waitFor();
  await page.clock.fastForward(16000);
  await page
    .getByRole("heading", { name: "影像暂时未能载入", exact: true })
    .waitFor();
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(await page.locator('.track[aria-pressed="true"]').count(), 1);
  await context.unroute("https://player.bilibili.com/**", {
    behavior: "ignoreErrors",
  });
  await context.route("https://player.bilibili.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Player retry fixture" }),
  );
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await page.locator(".loaded-help").waitFor();
  await page.clock.resume();
  await page.goto(base + "/performances/");
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(await page.locator("[data-concert-player]").count(), 0);
  assert.equal(await page.locator(".performance-rail").count(), 0);
  if (await page.locator("#reset").isVisible())
    await page.locator("#reset").click();
  assert.equal(await page.locator("[data-performance]:visible").count(), 11);
  checks.push(
    "concert index is a complete card grid without a player; detail routes retain timeout/retry behavior",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + "/performances/meet-you-2026/");
  assert.equal(
    await page.locator(".performance-rail .performance-card").count(),
    10,
  );
  assert.equal(
    await page
      .locator('.performance-rail a[href="/performances/meet-you-2026/"]')
      .count(),
    0,
  );
  assert(
    !/点击后加载B站官方播放器|不自动播放|未收录|录制不完整|影像仍在整理/.test(
      await page.locator("main").innerText(),
    ),
  );
  const rail = page.locator(".performance-rail");
  await rail.focus();
  await page.keyboard.press("End");
  await page.waitForFunction(
    () => document.querySelector(".performance-rail").scrollLeft > 50,
  );
  await page.keyboard.press("Home");
  await page.waitForFunction(
    () => document.querySelector(".performance-rail").scrollLeft <= 2,
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + "/");
  const motion = await page.locator(".collage-main").evaluate((el) => ({
    transform: getComputedStyle(el).transform,
    transition: getComputedStyle(el).transitionDuration,
  }));
  assert.equal(motion.transform, "none");
  assert.equal(motion.transition, "0s");
  checks.push(
    "concert shelf supports keyboard browsing; reduced-motion removes photo transforms and transitions",
  );
  assert.deepEqual(errors, []);
  await writeFile(
    path.join(root, ".qa/public-redesign-results.json"),
    JSON.stringify({ checks, errors, playerRequests }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors, playerRequests }, null, 2));
} catch (error) {
  console.error(logs.slice(-3000));
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(snapshot, { recursive: true, force: true });
}
