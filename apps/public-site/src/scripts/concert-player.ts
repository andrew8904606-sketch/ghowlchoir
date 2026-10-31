import { playerUrl, watchUrl } from "../data/video";
const root = document.querySelector<HTMLElement>("[data-concert-player]");
if (root) {
  const tracks = [...root.querySelectorAll<HTMLButtonElement>("[data-play]")],
    shell = root.querySelector<HTMLElement>("#video-shell")!,
    container = root.querySelector<HTMLElement>(".player-frame")!,
    poster = root.querySelector<HTMLButtonElement>(".video-poster")!,
    loading = root.querySelector<HTMLElement>(".player-loading")!,
    error = root.querySelector<HTMLElement>(".player-error")!,
    loadedHelp = root.querySelector<HTMLElement>(".loaded-help")!,
    expand = root.querySelector<HTMLButtonElement>(".track-expand")!,
    selection = root.querySelector<HTMLElement>(".track-selection-note")!;
  const mobile = matchMedia("(max-width: 767px)");
  let current = 0,
    expanded = false,
    started = false,
    request = 0,
    timer: ReturnType<typeof setTimeout> | undefined;
  function detail() {
    const button = tracks[current];
    return {
      bvid: button.dataset.play!,
      page: Number(button.dataset.page),
      cid: button.dataset.cid ? Number(button.dataset.cid) : undefined,
    };
  }
  function collapse() {
    tracks.forEach(
      (track, i) =>
        (track.hidden = mobile.matches && !expanded && i >= 3 && i !== current),
    );
    root!
      .querySelectorAll<HTMLElement>(".track-group")
      .forEach(
        (group) =>
          (group.hidden = ![
            ...group.querySelectorAll<HTMLElement>(".track"),
          ].some((track) => !track.hidden)),
      );
    expand.hidden = !mobile.matches || tracks.length <= 3;
    expand.setAttribute("aria-expanded", String(expanded));
    expand.textContent = expanded ? "收起曲目 ↑" : "展开全部曲目 ↓";
  }
  function stop() {
    request++;
    clearTimeout(timer);
    container.replaceChildren();
    started = false;
    poster.hidden = false;
    loading.hidden = error.hidden = loadedHelp.hidden = true;
  }
  function load() {
    const track = detail();
    if (
      !/^BV[0-9A-Za-z]{10}$/.test(track.bvid) ||
      !Number.isInteger(track.page) ||
      track.page < 1 ||
      (track.cid !== undefined &&
        (!Number.isSafeInteger(track.cid) || track.cid < 1))
    )
      return;
    clearTimeout(timer);
    const token = ++request;
    started = true;
    poster.hidden = true;
    error.hidden = loadedHelp.hidden = true;
    loading.hidden = false;
    const frame = document.createElement("iframe");
    frame.src = playerUrl(track);
    frame.title = `${tracks[current].dataset.name} · B站演出视频`;
    frame.allow = "fullscreen; encrypted-media";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    function fail() {
      if (token !== request) return;
      request++;
      clearTimeout(timer);
      container.replaceChildren();
      loading.hidden = true;
      error.hidden = false;
    }
    frame.addEventListener("load", () => {
      if (token !== request) return;
      clearTimeout(timer);
      loading.hidden = true;
      loadedHelp.hidden = false;
    });
    frame.addEventListener("error", fail);
    container.replaceChildren(frame);
    timer = setTimeout(fail, 15000);
  }
  tracks.forEach((button, index) =>
    button.addEventListener("click", () => {
      if (index !== current) {
        current = index;
        tracks.forEach((track) => {
          const selected = track === button;
          track.setAttribute("aria-pressed", String(selected));
          track.querySelector(".track-state")!.textContent = selected
            ? "已选择"
            : "选择";
        });
        root!.querySelector("#playing-title")!.textContent =
          button.dataset.name!;
        const url = watchUrl(detail());
        root!.querySelector<HTMLAnchorElement>("#bili-link")!.href = url;
        root!.querySelector<HTMLAnchorElement>(".player-error-link")!.href =
          url;
        poster.setAttribute(
          "aria-label",
          `加载演出影像：${button.dataset.name}`,
        );
        if (started) load();
      }
      selection.hidden = !mobile.matches;
      collapse();
    }),
  );
  poster.addEventListener("click", load);
  root.querySelector(".player-retry")!.addEventListener("click", load);
  root
    .querySelector(".player-retry-link")!
    .addEventListener("click", (event) => {
      event.preventDefault();
      load();
    });
  expand.addEventListener("click", () => {
    expanded = !expanded;
    collapse();
  });
  mobile.addEventListener("change", () => {
    collapse();
    if (!mobile.matches) selection.hidden = true;
  });
  selection.querySelector("a")!.addEventListener("click", () => {
    shell.focus({ preventScroll: true });
  });
  document.addEventListener("concert-stop", stop);
  window.addEventListener("pagehide", stop);
  collapse();
}
