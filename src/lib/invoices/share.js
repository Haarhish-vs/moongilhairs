// Browser helpers for the invoice PDF: download, and share through the native share sheet when the
// browser/phone can share FILES (iPhone Safari 15+ can). Otherwise the PDF is downloaded instead.
// We only ever report what the browser tells us: share() resolving means the share sheet completed, not
// which app (WhatsApp, Mail...) received the file.

export function canShareFile(nav, file) {
  try {
    return typeof nav?.share === "function" && typeof nav?.canShare === "function" && nav.canShare({ files: [file] }) === true;
  } catch {
    return false;
  }
}

export async function fetchPdfFile(url, filename, fetchFn = fetch) {
  const res = await fetchFn(url, { credentials: "same-origin" });
  if (res.status === 401) throw Object.assign(new Error("Your session has expired. Please sign in again."), { code: "UNAUTHORIZED" });
  if (!res.ok) throw new Error("The PDF could not be generated. Please try again.");
  const blob = await res.blob();
  return new File([blob], filename, { type: "application/pdf" });
}

export function downloadFile(file, doc = document) {
  const href = URL.createObjectURL(file);
  const a = doc.createElement("a");
  a.href = href;
  a.download = file.name;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** -> "shared" | "cancelled" | "downloaded" (fallback). Throws only if the PDF itself could not be fetched. */
export async function sharePdf({ url, filename, title, text }, { nav = navigator, fetchFn = fetch, download = downloadFile } = {}) {
  const file = await fetchPdfFile(url, filename, fetchFn);
  if (canShareFile(nav, file)) {
    try {
      await nav.share({ files: [file], title, text });
      return "shared";
    } catch (e) {
      if (e?.name === "AbortError") return "cancelled"; // user closed the share sheet
      // any other failure: fall through to the download fallback
    }
  }
  download(file);
  return "downloaded";
}
