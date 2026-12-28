for (const figure of document.querySelectorAll<HTMLElement>(".photograph")) {
  const image = figure.querySelector("img");
  if (!image) continue;
  const recovery = figure.querySelector<HTMLElement>(".image-recovery");
  const retry = recovery?.querySelector("button");
  const message = recovery?.querySelector<HTMLElement>("[data-image-message]");
  const alert = figure.querySelector<HTMLElement>("[role='alert']");
  const status = figure.querySelector<HTMLElement>("[role='status']");
  let state: "initial" | "failed" | "loading" | "loaded" = "initial";

  const fail = () => {
    if (state === "failed") return;
    state = "failed";
    if (!recovery || !retry || !message || !alert || !status) {
      figure.hidden = !figure.querySelector("figcaption");
      figure.dataset.decorativeFailed = "";
      image.hidden = true;
      return;
    }
    figure.dataset.imageFailed = "";
    recovery.hidden = false;
    message.textContent = "The image couldn’t load.";
    retry.removeAttribute("aria-disabled");
    status.textContent = "";
    alert.textContent = `${message.textContent} ${image.alt}`;
  };

  image.addEventListener("error", fail);
  if (image.complete && !image.naturalWidth) fail();
  if (!recovery || !retry || !message || !alert || !status) continue;

  const source = new URL(image.src);
  retry.addEventListener("click", () => {
    if (state !== "failed") return;
    state = "loading";
    retry.setAttribute("aria-disabled", "true");
    message.textContent = "Loading image…";
    alert.textContent = "";
    status.textContent = message.textContent;
    const url = new URL(source);
    url.searchParams.set("retry", String(Date.now()));
    image.loading = "eager";
    image.src = url.href;
  });

  image.addEventListener("load", () => {
    if (state !== "loading") return;
    state = "loaded";
    delete figure.dataset.imageFailed;
    message.textContent = "Image loaded.";
    status.textContent = message.textContent;
    // Leave the keyboard position in place until the visitor moves on.
    recovery.hidden = document.activeElement !== retry;
  });
  retry.addEventListener("blur", () => {
    if (state === "loaded") recovery.hidden = true;
  });
}
