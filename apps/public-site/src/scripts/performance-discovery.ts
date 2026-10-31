const form = document.querySelector<HTMLFormElement>(".filters")!,
  input = document.querySelector<HTMLInputElement>("#search")!,
  year = document.querySelector<HTMLSelectElement>("#year")!,
  reset = document.querySelector<HTMLButtonElement>("#reset")!,
  featured = document.querySelector<HTMLElement>("#featured-concert")!,
  results = document.querySelector<HTMLElement>("#performances")!;
const key = "choir-performance-discovery-v1";
let query = "",
  saved: {
    query?: string;
    year?: string;
    scroll?: number;
    restore?: boolean;
  } | null = null;
try {
  saved = JSON.parse(sessionStorage.getItem(key) || "null");
} catch {}
const parameters = new URLSearchParams(location.search);
input.value = parameters.has("q") ? parameters.get("q")! : saved?.query || "";
const initialYear = parameters.has("year")
  ? parameters.get("year")!
  : saved?.year || "";
if ([...year.options].some((option) => option.value === initialYear))
  year.value = initialYear;
query = input.value.trim();
function filter() {
  let n = 0;
  const active = !!query || !!year.value;
  document
    .querySelectorAll<HTMLElement>("[data-performance]")
    .forEach((card) => {
      const visible =
        (!year.value || card.dataset.year === year.value) &&
        card.dataset.title!.includes(query.toLocaleLowerCase());
      card.hidden = !visible;
      if (visible) n++;
    });
  document.querySelector("#result-count")!.textContent =
    `${query ? `“${query}” · ` : ""}${year.value ? `${year.value}年` : "全部年份"} · 共 ${n} 场演出`;
  reset.hidden = !active;
  featured.hidden = active;
  document.querySelector<HTMLElement>("#empty")!.hidden = n > 0;
  results.hidden = n === 0;
  document.querySelector("#archive-title")!.textContent = active
    ? "找到这些相遇。"
    : "更多相遇，继续听。";
  if (active) document.dispatchEvent(new Event("concert-stop"));
  results
    .querySelector<HTMLElement>(".performance-rail")!
    .scrollTo({ left: 0, behavior: "instant" });
  const url = new URL(location.href);
  url.searchParams.delete("q");
  url.searchParams.delete("year");
  if (query) url.searchParams.set("q", query);
  if (year.value) url.searchParams.set("year", year.value);
  history.replaceState(history.state, "", url);
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  query = input.value.trim();
  filter();
});
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.isComposing) event.preventDefault();
});
year.addEventListener("change", filter);
function clear() {
  input.value = query = "";
  year.value = "";
  filter();
}
reset.addEventListener("click", clear);
document.querySelector("#empty-reset")!.addEventListener("click", clear);
function save(restore: boolean) {
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        query,
        year: year.value,
        scroll: window.scrollY,
        restore,
      }),
    );
  } catch {}
}
document
  .querySelectorAll<HTMLAnchorElement>(".performance-card")
  .forEach((link) => link.addEventListener("click", () => save(true)));
window.addEventListener("pagehide", () => save(true));
filter();
if (
  saved?.restore &&
  query === (saved.query || "") &&
  year.value === (saved.year || "")
) {
  document.fonts.ready.then(() =>
    requestAnimationFrame(() => {
      window.scrollTo({
        top: Math.max(0, saved?.scroll || 0),
        behavior: "instant",
      });
      save(false);
    }),
  );
}

export {};
