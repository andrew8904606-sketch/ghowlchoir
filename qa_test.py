from pathlib import Path
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent
shots = ROOT / ".qa"
shots.mkdir(exist_ok=True)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    errors = []

    desktop = browser.new_page(viewport={"width": 1440, "height": 1000}, device_scale_factor=1)
    desktop.on("console", lambda msg: errors.append(f"console:{msg.type}:{msg.text}") if msg.type == "error" else None)
    desktop.on("pageerror", lambda exc: errors.append(f"pageerror:{exc}"))
    desktop.goto("http://127.0.0.1:4173", wait_until="networkidle")
    desktop.locator("#join").scroll_into_view_if_needed()
    desktop.wait_for_timeout(350)
    desktop.locator("#top").scroll_into_view_if_needed()
    desktop.wait_for_timeout(350)
    desktop.screenshot(path=str(shots / "desktop.png"), full_page=True)

    assert desktop.locator("h1").inner_text().replace("\n", "") == "〈好想遇见你！〉"
    assert desktop.get_by_text("中山大学合唱团（东校园）", exact=True).count() >= 2
    assert desktop.locator(".voice-card").count() == 5
    assert desktop.locator(".process-card").count() == 2
    assert desktop.locator(".qr-card img").get_attribute("src") == "assets/images/consult-qr.png"

    mobile = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
    mobile.on("console", lambda msg: errors.append(f"mobile-console:{msg.type}:{msg.text}") if msg.type == "error" else None)
    mobile.on("pageerror", lambda exc: errors.append(f"mobile-pageerror:{exc}"))
    mobile.goto("http://127.0.0.1:4173", wait_until="networkidle")
    mobile.locator("[data-menu-toggle]").click()
    assert mobile.locator("[data-menu-toggle]").get_attribute("aria-expanded") == "true"
    assert mobile.locator("[data-nav]").evaluate("el => getComputedStyle(el).pointerEvents") == "auto"
    mobile.locator('[data-nav] a[href="#voices"]').click()
    mobile.wait_for_timeout(300)
    assert mobile.locator("[data-menu-toggle]").get_attribute("aria-expanded") == "false"
    mobile.locator("#top").scroll_into_view_if_needed()
    mobile.wait_for_timeout(250)
    mobile.screenshot(path=str(shots / "mobile.png"), full_page=True)

    body_width = mobile.locator("body").evaluate("el => el.scrollWidth")
    assert body_width <= 390, f"mobile horizontal overflow: {body_width}px"
    assert not errors, "\n".join(errors)
    print("QA passed: desktop + mobile, no console errors, no mobile horizontal overflow")
    browser.close()
