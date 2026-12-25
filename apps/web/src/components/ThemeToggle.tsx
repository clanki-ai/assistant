import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { writeClientThemeHint } from "#/lib/hint-cookies.ts";
import type { ThemeMode } from "#/lib/ui-hints.ts";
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

const modeListeners = new Set<() => void>();

function subscribeToMode(listener: () => void) {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

function readStoredMode(): ThemeMode {
  const stored = window.localStorage.getItem("theme");
  if (stored === "light" || stored === "dark" || stored === "auto") {
    return stored;
  }

  return "auto";
}

function applyThemeMode(mode: ThemeMode) {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = mode === "auto" ? (prefersDark ? "dark" : "light") : mode;

  document.documentElement.classList.remove("light", "dark");
  document.documentElement.classList.add(resolved);

  if (mode === "auto") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", mode);
  }

  document.documentElement.style.colorScheme = resolved;
}

function setThemeMode(mode: ThemeMode) {
  window.localStorage.setItem("theme", mode);
  writeClientThemeHint(mode);
  applyThemeMode(mode);
  for (const listener of modeListeners) {
    listener();
  }
}

export function useThemeMode() {
  const mode = useSyncExternalStore<ThemeMode>(subscribeToMode, readStoredMode, () => "auto");

  useEffect(() => applyThemeMode(readStoredMode()), []);

  useEffect(() => {
    if (mode !== "auto") {
      return undefined;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemeMode("auto");

    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
    };
  }, [mode]);

  return mode;
}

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

export default function ThemeToggle({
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
