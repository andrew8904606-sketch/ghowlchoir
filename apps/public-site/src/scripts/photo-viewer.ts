const viewer = document.querySelector<HTMLDialogElement>(".photo-viewer")!;
const image = viewer.querySelector<HTMLImageElement>("#viewer-image")!;
const loading = viewer.querySelector<HTMLElement>(".viewer-loading")!;
const failure = viewer.querySelector<HTMLElement>(".viewer-failure")!;
const area = viewer.querySelector<HTMLElement>(".viewer-image-area")!;
const previous = viewer.querySelector<HTMLButtonElement>(".viewer-prev")!;
const next = viewer.querySelector<HTMLButtonElement>(".viewer-next")!;
let photos: HTMLAnchorElement[] = [],
  index = 0,
  trigger: HTMLAnchorElement | null = null,
  scroll = 0;
function show(position: number) {
  index = (position + photos.length) % photos.length;
  const photo = photos[index];
  loading.hidden = false;
  failure.hidden = true;
  image.style.visibility = "hidden";
  image.alt = photo.dataset.caption || "";
  viewer.querySelector("#photo-caption")!.textContent = image.alt;
  viewer.querySelector("#photo-position")!.textContent =
    `${index + 1} / ${photos.length}`;
  image.onload = () => {
    loading.hidden = true;
    image.style.visibility = "visible";
  };
  image.onerror = () => {
    loading.hidden = true;
    failure.hidden = false;
  };
  image.src = photo.href;
  previous.disabled = next.disabled = photos.length < 2;
}
document.addEventListener("click", (event) => {
  const photo = (event.target as Element).closest<HTMLAnchorElement>(
    "a[data-photo]",
  );
  if (
    !photo ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  trigger = photo;
  scroll = window.scrollY;
  const unique = new Map<string, HTMLAnchorElement>();
  document
    .querySelectorAll<HTMLAnchorElement>("a[data-photo]")
    .forEach((item) => {
      if (item.dataset.photoGroup === photo.dataset.photoGroup)
        unique.set(item.href, item);
    });
  photos = [...unique.values()];
  show(photos.findIndex((item) => item.href === photo.href));
  viewer.showModal();
  document.documentElement.classList.add("photo-open");
});
previous.addEventListener("click", () => show(index - 1));
next.addEventListener("click", () => show(index + 1));
viewer
  .querySelector(".viewer-close")!
  .addEventListener("click", () => viewer.close());
viewer
  .querySelector(".viewer-retry")!
  .addEventListener("click", () => show(index));
viewer.addEventListener("click", (event) => {
  if (event.target === viewer) viewer.close();
});
viewer.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    show(index + (event.key === "ArrowLeft" ? -1 : 1));
  }
});
viewer.addEventListener("close", () => {
  document.documentElement.classList.remove("photo-open");
  image.removeAttribute("src");
  trigger?.focus({ preventScroll: true });
  window.scrollTo({ top: scroll, behavior: "instant" });
});
let touch: { x: number; y: number } | null = null;
area.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch")
    touch = { x: event.clientX, y: event.clientY };
});
area.addEventListener("pointerup", (event) => {
  if (!touch) return;
  const x = event.clientX - touch.x,
    y = event.clientY - touch.y;
  touch = null;
  if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.4)
    show(index + (x < 0 ? 1 : -1));
});
area.addEventListener("pointercancel", () => {
  touch = null;
});

export {};
