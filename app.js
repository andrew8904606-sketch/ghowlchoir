const header = document.querySelector("[data-header]");
const menuToggle = document.querySelector("[data-menu-toggle]");
const nav = document.querySelector("[data-nav]");
const navLinks = [...document.querySelectorAll('.site-nav a[href^="#"]')];
const sections = [...document.querySelectorAll("main section[id]")];

const syncHeader = () => {
  header.classList.toggle("is-scrolled", window.scrollY > 36);
};

syncHeader();
window.addEventListener("scroll", syncHeader, { passive: true });

menuToggle.addEventListener("click", () => {
  const open = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!open));
  nav.classList.toggle("is-open", !open);
});

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    navLinks.forEach((item) => item.classList.toggle("is-active", item === link));
    menuToggle.setAttribute("aria-expanded", "false");
    nav.classList.remove("is-open");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    menuToggle.setAttribute("aria-expanded", "false");
    nav.classList.remove("is-open");
  }
});

const revealObserver = new IntersectionObserver(
  (entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  },
  { rootMargin: "0px 0px -8%", threshold: 0.08 },
);

document.querySelectorAll(".reveal").forEach((item) => revealObserver.observe(item));

let navFrame = null;

const syncActiveSection = () => {
  const activationOffset = Math.max(header.offsetHeight + 72, window.innerHeight * 0.22);
  const marker = window.scrollY + activationOffset;
  const current = sections.reduce(
    (active, section) => (section.offsetTop <= marker ? section : active),
    sections[0],
  );

  navLinks.forEach((link) => {
    link.classList.toggle("is-active", link.getAttribute("href") === `#${current.id}`);
  });
  navFrame = null;
};

const requestNavSync = () => {
  if (navFrame !== null) return;
  navFrame = window.requestAnimationFrame(syncActiveSection);
};

syncActiveSection();
window.addEventListener("scroll", requestNavSync, { passive: true });
window.addEventListener("resize", requestNavSync);
window.addEventListener("hashchange", requestNavSync);
window.addEventListener("load", requestNavSync);

const layoutObserver = new ResizeObserver(requestNavSync);
layoutObserver.observe(document.body);
