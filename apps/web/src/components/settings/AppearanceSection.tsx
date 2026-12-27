import { ThemeToggle } from "#/components/ThemeToggle.tsx";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";

export function AppearanceSection() {
  return (
    <Item>
      <ItemContent>
        <ItemTitle>Theme</ItemTitle>
      </ItemContent>
      <ItemActions>
        <ThemeToggle />
      </ItemActions>
    </Item>
  );
}
