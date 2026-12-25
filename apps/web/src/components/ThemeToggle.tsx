import { Monitor, Moon, Sun } from "lucide-react";

import { setThemeMode, useThemeMode } from "#/lib/theme-mode.ts";
import type { ThemeMode } from "#/lib/theme.ts";
import type { VariantProps } from "class-variance-authority";
import { Button, type buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function ThemeMenuItems({ mode }: { mode: ThemeMode }) {
  return (
    <DropdownMenuRadioGroup value={mode} onValueChange={setThemeMode}>
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioItem value="light">
        <Sun aria-hidden />
        Light
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="dark">
        <Moon aria-hidden />
        Dark
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="auto">
        <Monitor aria-hidden />
        System
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

function themeModeLabel(mode: ThemeMode) {
  return mode === "auto" ? "System" : mode === "dark" ? "Dark" : "Light";
}

export function ThemeToggle({
  variant = "ghost",
}: Pick<VariantProps<typeof buttonVariants>, "variant">) {
  const mode = useThemeMode();
  const label = `Theme: ${themeModeLabel(mode)}. Open theme menu.`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant={variant} size="sm" aria-label={label} title={label} />
        }
      >
        {themeModeLabel(mode)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <ThemeMenuItems mode={mode} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
