document
  .querySelectorAll<HTMLElement>("[data-concert-shelf]")
  .forEach((shelf) => {
    const rail = shelf.querySelector<HTMLElement>(".performance-rail")!;
    const prev = shelf.querySelector<HTMLButtonElement>(".rail-prev")!,
      next = shelf.querySelector<HTMLButtonElement>(".rail-next")!;
    function update() {
      prev.disabled = rail.scrollLeft <= 2;
      next.disabled =
        rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 2;
    }
    function move(direction: number) {
      const card = rail.querySelector<HTMLElement>(".rail-item:not([hidden])");
      if (!card) return;
      rail.scrollBy({
        left: direction * (card.getBoundingClientRect().width + 24),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
    prev.addEventListener("click", () => move(-1));
    next.addEventListener("click", () => move(1));
    rail.addEventListener("scroll", update);
    new ResizeObserver(update).observe(rail);
    new MutationObserver(update).observe(rail, {
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    rail.addEventListener("keydown", (event) => {
      if (
        event.target === rail &&
        ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
      ) {
        event.preventDefault();
        if (event.key === "Home" || event.key === "End")
          rail.scrollTo({
            left: event.key === "Home" ? 0 : rail.scrollWidth,
            behavior: "instant",
          });
        else move(event.key === "ArrowLeft" ? -1 : 1);
      }
    });
    let startX = 0,
      startScroll = 0,
      dragging = false,
      pressed = false;
    rail.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      pressed = true;
      dragging = false;
      startX = e.clientX;
      startScroll = rail.scrollLeft;
    });
    rail.addEventListener("pointermove", (e) => {
      if (!pressed) return;
      const delta = e.clientX - startX;
      if (!dragging && Math.abs(delta) > 6) {
        dragging = true;
        rail.setPointerCapture(e.pointerId);
        rail.classList.add("dragging");
      }
      if (dragging) {
        e.preventDefault();
        rail.scrollLeft = startScroll - delta;
      }
    });
    function end() {
      pressed = false;
      rail.classList.remove("dragging");
      setTimeout(() => {
        dragging = false;
      }, 0);
    }
    rail.addEventListener("pointerup", end);
    rail.addEventListener("pointercancel", () => {
      end();
      dragging = false;
    });
    rail.addEventListener("lostpointercapture", end);
    window.addEventListener("pointerup", end);
    rail.addEventListener("dragstart", (event) => event.preventDefault());
    rail.addEventListener(
      "click",
      (event) => {
        if (dragging) {
          event.preventDefault();
          event.stopPropagation();
          dragging = false;
        }
      },
      true,
    );
    update();
  });

export {};
