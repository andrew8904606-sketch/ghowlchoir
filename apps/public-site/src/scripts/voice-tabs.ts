const tabs = [
  ...document.querySelectorAll<HTMLButtonElement>('.voice-tabs [role="tab"]'),
];
function select(index: number, focus = false) {
  tabs.forEach((tab, i) => {
    tab.setAttribute("aria-selected", String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")!)!.hidden =
      i !== index;
  });
  if (focus) tabs[index].focus({ preventScroll: true });
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => select(i));
  tab.addEventListener("keydown", (event) => {
    let index = i;
    if (event.key === "ArrowRight") index = (i + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      index = (i - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") index = 0;
    else if (event.key === "End") index = tabs.length - 1;
    else return;
    event.preventDefault();
    select(index, true);
  });
});
document.querySelectorAll<HTMLElement>(".voice-photo").forEach((area) => {
  const image = area.querySelector<HTMLImageElement>("img")!,
    failure = area.querySelector<HTMLElement>(".voice-image-error")!;
  function failed() {
    failure.hidden = false;
    image.style.visibility = "hidden";
  }
  image.addEventListener("error", failed);
  image.addEventListener("load", () => {
    failure.hidden = true;
    image.style.visibility = "visible";
  });
  if (image.complete && !image.naturalWidth) failed();
  area.querySelector(".voice-retry")!.addEventListener("click", () => {
    failure.hidden = true;
    const src = image.src;
    image.removeAttribute("src");
    image.src = src;
  });
});

export {};
