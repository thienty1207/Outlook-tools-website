export type ClipboardCopyResult = "html" | "text" | "manual";

function clipboardApi(): Clipboard | null {
  return typeof navigator === "undefined" ? null : navigator.clipboard ?? null;
}

export async function copyOutlookSubject(subject: string): Promise<"text" | "manual"> {
  const clipboard = clipboardApi();
  if (!clipboard?.writeText || !subject.trim()) return "manual";
  try {
    await clipboard.writeText(subject);
    return "text";
  } catch {
    return "manual";
  }
}

export async function copyOutlookBody(html: string, text: string): Promise<ClipboardCopyResult> {
  const clipboard = clipboardApi();
  if (!clipboard || !text.trim()) return "manual";

  if (clipboard.write && typeof ClipboardItem !== "undefined") {
    try {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
      await clipboard.write([item]);
      return "html";
    } catch {
      // Continue with the browser's plain-text clipboard path.
    }
  }

  if (!clipboard.writeText) return "manual";
  try {
    await clipboard.writeText(text);
    return "text";
  } catch {
    return "manual";
  }
}

export function plainTextToSafeHtml(text: string): string {
  const escapeHtml = (value: string) => value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

  return text
    .split(/\r\n|\r|\n/)
    .map((line) => `<p>${line ? escapeHtml(line) : "<br>"}</p>`)
    .join("");
}
