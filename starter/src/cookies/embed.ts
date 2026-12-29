// A map or video of another company stays a placeholder until the visitor presses its
// button. Only then is the iframe created, so no request or storage reaches the other
// company before that press.
for (const placeholder of document.querySelectorAll<HTMLElement>("[data-embed]")) {
  const button = placeholder.querySelector<HTMLButtonElement>("[data-embed-load]");
  button?.addEventListener("click", () => {
    const src = placeholder.dataset.embedSrc;
    if (src === undefined || src === "") return;
    const frame = document.createElement("iframe");
    frame.src = src;
    frame.title = placeholder.dataset.embedTitle ?? "";
    frame.className = "embed-frame";
    frame.loading = "eager";
    if (placeholder.dataset.embedKind === "video") {
      frame.allow = placeholder.dataset.embedAllow ?? "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      frame.allowFullscreen = true;
    }
    placeholder.dataset.embedLoaded = "true";
    placeholder.replaceChildren(frame);
  });
}
