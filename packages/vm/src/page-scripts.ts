/**
 * What runs in a page, on one of its elements or texts. Each runs apart from the scripts of the page,
 * which can therefore not change what it does.
 */

/** Differs when the page shows something else. */
export const SUMMARY = `(() => {
  const text = document.body?.innerText ?? "";
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) | 0;
  return [location.href, document.readyState, text.length, hash].join(" ");
})()`;

/** Where the mouse reaches it. "covered" when something else is there, and "none" without a place. */
export const FIND_PLACE = `function () {
  const element = this.nodeType === 1 ? this : this.parentElement;
  element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const range = document.createRange();
  range.selectNodeContents(this);
  const boxes = this.nodeType === 1 ? this.getClientRects() : range.getClientRects();
  const box = [...boxes].find(({ width, height }) => width > 0 && height > 0);
  if (!box) return "none";
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  let hit = document.elementFromPoint(x, y);
  let inside = hit?.shadowRoot?.elementFromPoint(x, y);
  while (inside && inside !== hit) {
    hit = inside;
    inside = hit.shadowRoot?.elementFromPoint(x, y);
  }
  const isIn = (inner, outer) => {
    for (let node = inner; node; node = node.parentNode ?? node.host) if (node === outer) return true;
    return false;
  };
  const isAround = hit !== document.body && hit !== document.documentElement && isIn(element, hit);
  const isReached = isIn(hit, element) || isAround || hit?.closest("label")?.control === element;
  return isReached ? { x, y } : "covered";
}`;

/** For what the mouse cannot reach, such as a checkbox that the page hides behind a picture. */
export const CLICK = `function () {
  const element = this.nodeType === 1 ? this : this.parentElement;
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
  return true;
}`;

/** Says whether the keyboard now goes to this element. */
export const FOCUS = `function () {
  if (this.nodeType !== 1) return false;
  this.focus();
  return this.matches(":focus, :focus-within");
}`;

/** "type" when the text must still be typed over what is selected now. */
export const FILL = `function (value) {
  if (this.nodeType !== 1 || this.disabled || this.readOnly) return "impossible";
  const tell = () => {
    for (const type of ["input", "change"]) this.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    return "done";
  };
  const toWords = (text) => text.replace(/\\s+/g, " ").trim();
  if (this instanceof HTMLSelectElement) {
    const option = [...this.options].find(({ label, disabled }) => !disabled && toWords(label) === toWords(value));
    if (!option) return "impossible";
    option.selected = true;
    return tell();
  }
  const isInput = this instanceof HTMLInputElement;
  if (isInput && ["date", "time", "datetime-local", "month", "week", "color", "range"].includes(this.type)) {
    const before = this.value;
    this.value = value;
    if (this.value === value) return tell();
    this.value = before;
    return "impossible";
  }
  const isTyped = isInput
    ? !["checkbox", "radio", "file", "button", "submit", "reset", "image"].includes(this.type)
    : this instanceof HTMLTextAreaElement || this.isContentEditable;
  if (!isTyped) return "impossible";
  this.focus();
  if (this.isContentEditable) getSelection().selectAllChildren(this);
  else this.select();
  return this.matches(":focus") || this.isContentEditable ? "type" : "impossible";
}`;
