import type { ListItem, Nodes, PhrasingContent, Table } from "mdast";
import { openBrowserAsync, WebBrowserPresentationStyle } from "expo-web-browser";
import { createContext, type ReactNode, use } from "react";
import { Alert, Linking, ScrollView, Text, type TextStyle, View } from "react-native";

import { findDefinitions, parseMarkdown, toPlainText, toSafeLink } from "#/lib/markdown.ts";
import { useColors } from "#/lib/theme.ts";

const CODE_FONT = "Menlo";
const HEADING_SIZES = [24, 22, 20, 18, 17, 17];

const TextColor = createContext<string | null>(null);

const Definitions = createContext<ReadonlyMap<string, string>>(new Map());

function useTextColor(): string {
  const colors = useColors();
  return use(TextColor) ?? colors.text;
}

function ParagraphText({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const color = useTextColor();
  return (
    <Text selectable style={[{ color, fontSize: 17, lineHeight: 24 }, style]}>
      {children}
    </Text>
  );
}

/** The text of a link can name another address than the one it opens. */
function askToOpen(link: string) {
  const { host } = new URL(link);
  const open = () =>
    (host
      ? openBrowserAsync(link, { presentationStyle: WebBrowserPresentationStyle.PAGE_SHEET })
      : Linking.openURL(link)
    ).catch(() => Alert.alert("Could not open the link", link));
  Alert.alert(host ? `Open ${host}?` : "Write a mail?", link, [
    { text: "Cancel", style: "cancel" },
    { text: "Open", onPress: () => void open() },
  ]);
}

function LinkText({ address, children }: { address: string; children: ReactNode }) {
  const link = toSafeLink(address);
  if (link === null) {
    return children;
  }
  return (
    <Text
      accessibilityRole="link"
      onPress={() => askToOpen(link)}
      style={{ textDecorationLine: "underline" }}
    >
      {children}
    </Text>
  );
}

function Inline({ nodes }: { nodes: PhrasingContent[] }) {
  // oxlint-disable-next-line react/no-array-index-key -- nodes have no ID, and are only added at the end
  return nodes.map((node, index) => <InlineNode key={index} node={node} />);
}

function ImageLink({ address, alt }: { address: string; alt: string | null | undefined }) {
  return <LinkText address={address}>{alt ? `${alt} (${address})` : address}</LinkText>;
}

function InlineNode({ node }: { node: PhrasingContent }) {
  const definitions = use(Definitions);
  switch (node.type) {
    case "text":
    case "html":
      return node.value;
    case "strong":
      return (
        <Text style={{ fontWeight: "600" }}>
          <Inline nodes={node.children} />
        </Text>
      );
    case "emphasis":
      return (
        <Text style={{ fontStyle: "italic" }}>
          <Inline nodes={node.children} />
        </Text>
      );
    case "delete":
      return (
        <Text style={{ textDecorationLine: "line-through" }}>
          <Inline nodes={node.children} />
        </Text>
      );
    case "inlineCode":
      return <Text style={{ fontFamily: CODE_FONT, fontSize: 15 }}>{node.value}</Text>;
    case "break":
      return "\n";
    case "link":
      return (
        <LinkText address={node.url}>
          <Inline nodes={node.children} />
        </LinkText>
      );
    case "image":
      // Loading it could send the user's data to a stranger, whose mail the assistant read.
      return <ImageLink address={node.url} alt={node.alt} />;
    case "linkReference":
      return (
        <LinkText address={definitions.get(node.identifier) ?? ""}>
          <Inline nodes={node.children} />
        </LinkText>
      );
    case "imageReference":
      return <ImageLink address={definitions.get(node.identifier) ?? ""} alt={node.alt} />;
    case "footnoteReference":
      return `[${node.identifier}]`;
    default:
      return toPlainText(node);
  }
}

function Blocks({ nodes, gap = 12 }: { nodes: Nodes[]; gap?: number }) {
  return (
    <View style={{ gap }}>
      {nodes.map((node, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- nodes have no ID, and are only added at the end
        <Block key={index} node={node} />
      ))}
    </View>
  );
}

function Block({ node }: { node: Nodes }) {
  const colors = useColors();
  switch (node.type) {
    case "paragraph":
      return (
        <ParagraphText>
          <Inline nodes={node.children} />
        </ParagraphText>
      );
    case "heading": {
      const fontSize = HEADING_SIZES[node.depth - 1] ?? 17;
      return (
        <ParagraphText style={{ fontSize, lineHeight: fontSize * 1.3, fontWeight: "600" }}>
          <Inline nodes={node.children} />
        </ParagraphText>
      );
    }
    case "list":
      return (
        <View style={{ gap: 6 }}>
          {node.children.map((item, index) => (
            <Item
              // oxlint-disable-next-line react/no-array-index-key -- nodes have no ID, and are only added at the end
              key={index}
              item={item}
              marker={node.ordered ? `${(node.start ?? 1) + index}.` : "•"}
            />
          ))}
        </View>
      );
    case "blockquote":
      return (
        <View style={{ paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: colors.border }}>
          <Blocks nodes={node.children} />
        </View>
      );
    case "code":
      return (
        <ScrollView
          horizontal
          style={{ borderRadius: 12, borderCurve: "continuous", backgroundColor: colors.card }}
          contentContainerStyle={{ padding: 12 }}
        >
          <Text
            selectable
            style={{ color: colors.text, fontFamily: CODE_FONT, fontSize: 14, lineHeight: 20 }}
          >
            {node.value}
          </Text>
        </ScrollView>
      );
    case "table":
      return <TableBlock table={node} />;
    case "definition":
      return null;
    case "footnoteDefinition":
      return (
        <Item
          item={{ type: "listItem", children: node.children }}
          marker={`[${node.identifier}]`}
        />
      );
    case "thematicBreak":
      return <View style={{ height: 1, backgroundColor: colors.border }} />;
    default:
      return <ParagraphText>{toPlainText(node)}</ParagraphText>;
  }
}

function Item({ item, marker }: { item: ListItem; marker: string }) {
  const isTask = typeof item.checked === "boolean";
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <ParagraphText style={{ minWidth: 16, fontVariant: ["tabular-nums"] }}>
        {isTask ? (item.checked ? "☑" : "☐") : marker}
      </ParagraphText>
      <View style={{ flex: 1 }}>
        <Blocks nodes={item.children} gap={6} />
      </View>
    </View>
  );
}

const COLUMN_WIDTH = 160;

function TableBlock({ table }: { table: Table }) {
  const colors = useColors();
  return (
    <ScrollView horizontal>
      <View>
        {table.children.map((row, rowIndex) => (
          <View
            // oxlint-disable-next-line react/no-array-index-key -- nodes have no ID, and are only added at the end
            key={rowIndex}
            style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.border }}
          >
            {row.children.map((cell, index) => (
              <View
                // oxlint-disable-next-line react/no-array-index-key -- see above
                key={index}
                style={{ width: COLUMN_WIDTH, paddingVertical: 8, paddingRight: 12 }}
              >
                <ParagraphText
                  style={{
                    fontSize: 15,
                    lineHeight: 20,
                    fontWeight: rowIndex === 0 ? "600" : "400",
                  }}
                >
                  <Inline nodes={cell.children} />
                </ParagraphText>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export function Markdown({ text, color }: { text: string; color?: string }) {
  const root = parseMarkdown(text);
  return (
    <TextColor value={color ?? null}>
      <Definitions value={findDefinitions(root)}>
        <Blocks nodes={root.children} />
      </Definitions>
    </TextColor>
  );
}
