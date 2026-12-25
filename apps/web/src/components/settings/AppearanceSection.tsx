import ThemeToggle from "#/components/ThemeToggle.tsx";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export default function AppearanceSection() {
  return (
    <Item variant="outline">
      <ItemContent>
        <ItemTitle>Theme</ItemTitle>
        <ItemDescription>System follows the setting of your device.</ItemDescription>
      </ItemContent>
      <ItemActions>
        <ThemeToggle variant="outline" />
      </ItemActions>
    </Item>
  );
}
