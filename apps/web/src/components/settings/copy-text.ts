/** The desktop app refuses its page the clipboard API, because the page shows mail of strangers. */
export function copyText(text: string): boolean {
  let hasCopied = false;
  const onCopy = (event: ClipboardEvent) => {
    event.preventDefault();
    event.clipboardData?.setData("text/plain", text);
    hasCopied = event.clipboardData !== null;
  };
  document.addEventListener("copy", onCopy, { once: true, capture: true });
  // oxlint-disable-next-line typescript/no-deprecated -- the desktop app denies what replaces it
  document.execCommand("copy");
  document.removeEventListener("copy", onCopy, { capture: true });
  return hasCopied;
}
