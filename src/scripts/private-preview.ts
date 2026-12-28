import "./private-preview.css";

export async function showPrivatePreview(
  container: HTMLElement, kind: "homepage" | "project", draft: unknown, signal?: AbortSignal,
) {
  const response = await fetch(`/api/admin/preview/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || "The preview could not load. Your edits are still here. Try again.");
  }
  if (!response.headers.get("Content-Type")?.startsWith("text/html")) {
    throw new Error("The preview could not load. Your edits are still here. Try again.");
  }

  const html = await response.text();
  signal?.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.className = "private-preview-viewport";
  frame.title = kind === "homepage" ? "Private homepage preview" : "Private project preview";
  frame.setAttribute("sandbox", "allow-same-origin allow-scripts");
  frame.allowFullscreen = true;
  const viewport = document.createElement("div");
  viewport.className = "private-preview-scroll";
  viewport.tabIndex = 0;
  viewport.setAttribute("role", "region");
  viewport.setAttribute("aria-label", "Preview viewport");
  viewport.append(frame);

  return new Promise<Document>((resolve, reject) => {
    const abort = () => { viewport.remove(); reject(signal?.reason); };
    signal?.addEventListener("abort", abort, { once: true });
    frame.addEventListener("load", () => {
      signal?.removeEventListener("abort", abort);
      const preview = frame.contentDocument;
      if (preview?.body.hasAttribute("data-private-preview")) resolve(preview);
      else { viewport.remove(); reject(new Error("The preview could not load. Try again.")); }
    }, { once: true });
    frame.srcdoc = html;
    container.replaceChildren(viewport);
  });
}
