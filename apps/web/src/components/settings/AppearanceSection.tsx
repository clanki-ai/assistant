import { ThemeToggle } from "#/components/ThemeToggle.tsx";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";

export function AppearanceSection() {
  return (
    <ItemGroup>
      <Item>
        <ItemContent>
          <ItemTitle>Theme</ItemTitle>
        </ItemContent>
        <ItemActions>
          <ThemeToggle />
        </ItemActions>
      </Item>
    </ItemGroup>
  );
}
