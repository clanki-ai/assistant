/** Turns what Chromium tells to a screen reader into text, with a number for each element. */
import * as Schema from "effect/Schema";

const valueSchema = Schema.optionalKey(
  Schema.Struct({ value: Schema.optionalKey(Schema.Unknown) }),
);
const nodeSchema = Schema.Struct({
  nodeId: Schema.String,
  ignored: Schema.Boolean,
  role: valueSchema,
  name: valueSchema,
  value: valueSchema,
  properties: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: Schema.String, value: valueSchema })),
  ),
  childIds: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Not on what only the style of the page adds. */
  backendDOMNodeId: Schema.optionalKey(Schema.Number),
});
export const treeSchema = Schema.Struct({ nodes: Schema.Array(nodeSchema) });
export type TreeNode = typeof nodeSchema.Type;

export type Line = {
  /** Of the browser. Another page can use the same one again. */
  node: number;
  depth: number;
  role: string;
  name: string;
  value: string | null;
  /** Of a dropdown. */
  options: string[];
  states: string[];
  canUse: boolean;
};

const TEXT_ROLE = "StaticText";

const FIELDS = new Set([
  "textbox",
  "searchbox",
  "spinbutton",
  "Date",
  "DateTime",
  "InputTime",
  "ColorWell",
]);
const CONTROLS = new Set([
  ...FIELDS,
  "button",
  "link",
  "checkbox",
  "radio",
  "switch",
  "combobox",
  "listbox",
  "option",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "slider",
  "treeitem",
  "DisclosureTriangle",
]);
/** Say something about what is in them, also without a name. */
const GROUPS = new Set(["row", "dialog", "alertdialog", "alert", "form", "navigation"]);
const STATES = ["checked", "selected", "pressed", "expanded", "disabled"];

/** Longer names need no exact comparison. */
const MAX_COMPARED = 300;

export const toWords = (text: unknown) =>
  typeof text === "string" || typeof text === "number"
    ? String(text).replaceAll(/\s+/g, " ").trim()
    : "";
const squeeze = (text: string) => text.replaceAll(" ", "");

function readOptions(popup: TreeNode, nodes: ReadonlyMap<string, TreeNode>): string[] {
  return (popup.childIds ?? []).flatMap((id) => {
    const child = nodes.get(id);
    if (!child) {
      return [];
    }
    return child.role?.value === "option"
      ? [toWords(child.name?.value)]
      : readOptions(child, nodes);
  });
}

export function readTree(tree: readonly TreeNode[]): { title: string; lines: Line[] } {
  const nodes = new Map(tree.map((node) => [node.nodeId, node]));
  const [root] = tree;
  if (!root) {
    return { title: "", lines: [] };
  }

  // Not recursive, because a page can nest its elements as deep as it wants.
  const inOrder: TreeNode[] = [];
  const waiting = [root];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    inOrder.push(node);
    waiting.push(...(node.childIds ?? []).flatMap((id) => nodes.get(id) ?? []).toReversed());
  }
  /** The text in each element, as far as it is compared. */
  const texts = new Map<string, string>();
  for (const { nodeId, role, name, childIds = [] } of inOrder.toReversed()) {
    let text = role?.value === TEXT_ROLE ? squeeze(toWords(name?.value)) : "";
    for (const id of childIds) {
      text += text.length < MAX_COMPARED ? (texts.get(id) ?? "") : "";
    }
    texts.set(nodeId, text.slice(0, MAX_COMPARED));
  }

  const lines: Line[] = [];
  /** `within` is the name around it, which already says the texts in it. */
  const open = [{ node: root, depth: 0, within: "" }];
  for (let item = open.pop(); item; item = open.pop()) {
    const { node } = item;
    let { depth, within } = item;
    const role = toWords(node.role?.value);
    if (["InlineTextBox", "ListMarker", "MenuListPopup"].includes(role)) {
      continue;
    }
    const properties = new Map(
      node.properties?.map(({ name, value }) => [name, value?.value] as const),
    );
    const isOn = (name: string) =>
      ![undefined, false, "false"].some((off) => properties.get(name) === off);
    const name = toWords(node.name?.value);
    const isText = role === TEXT_ROLE;
    const isEditor = role === "generic" && isOn("editable") && isOn("focusable");
    const isField = FIELDS.has(role) || isEditor;
    const isControl = CONTROLS.has(role) || isEditor;
    const isNamed = isControl || role === "heading";
    // Of another element only a name that its own text does not say.
    const hasOwnName =
      name !== "" &&
      !(texts.get(node.nodeId) ?? "").startsWith(squeeze(name).slice(0, MAX_COMPARED));
    const isRepeated = squeeze(within).includes(squeeze(name));
    const isShown =
      !node.ignored &&
      node !== root &&
      (isControl ||
        (name !== "" && !isRepeated && (isText || isNamed || hasOwnName)) ||
        GROUPS.has(role));
    if (isShown && node.backendDOMNodeId !== undefined) {
      const popup = (node.childIds ?? [])
        .map((id) => nodes.get(id))
        .find((child) => child?.role?.value === "MenuListPopup");
      const value = toWords(node.value?.value);
      lines.push({
        node: node.backendDOMNodeId,
        depth,
        role: isEditor ? "textbox" : role,
        name: isText || isNamed || hasOwnName ? name : "",
        value: isControl && (value !== "" || isField) ? value : null,
        options: popup ? readOptions(popup, nodes) : [],
        states: STATES.filter(isOn),
        canUse: (isControl || isOn("focusable")) && !isOn("disabled"),
      });
      depth += 1;
      within = isNamed ? name : within;
    }
    if (!isField) {
      for (const id of (node.childIds ?? []).toReversed()) {
        const child = nodes.get(id);
        if (child) {
          open.push({ node: child, depth, within });
        }
      }
    }
  }
  return { title: toWords(root.name?.value), lines };
}

export const writeLine = (
  { depth, role, name, value, options, states, canUse }: Line,
  element: number,
) =>
  [
    `${" ".repeat(depth)}${element}`,
    canUse && "[i]",
    role !== TEXT_ROLE && role !== "generic" && role,
    name && `'${name}'`,
    value !== null && `value='${value}'`,
    options.length > 0 && `options=[${options.map((option) => `'${option}'`).join(", ")}]`,
    ...states.map((state) => `[${state}]`),
  ]
    .filter(Boolean)
    .join(" ");
