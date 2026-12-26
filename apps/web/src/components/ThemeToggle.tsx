import { Monitor, Moon, Sun } from "lucide-react";

import { setThemeMode, useThemeMode } from "#/lib/theme-mode.ts";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const options = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
  { mode: "auto", label: "System", Icon: Monitor },
] as const;

// Pressing the selected option again clears the group, but a theme is always selected.
function selectMode([value]: string[]) {
  const option = options.find(({ mode }) => mode === value);
  if (option) {
    setThemeMode(option.mode);
  }
}

export function ThemeToggle() {
  const selected = useThemeMode();

  return (
    <ToggleGroup
      aria-label="Theme"
      size="sm"
      spacing={0.5}
      className="rounded-2xl border p-0.5"
      value={[selected]}
      onValueChange={selectMode}
    >
      {options.map(({ mode, label, Icon }) => (
        <ToggleGroupItem
          key={mode}
          value={mode}
          aria-label={label}
          title={label}
          className="text-muted-foreground aria-pressed:text-foreground"
        >
          <Icon aria-hidden />
          {mode === selected && label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
