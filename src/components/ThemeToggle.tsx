import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { writeClientThemeHint } from "#/lib/hint-cookies.ts";
import type { ThemeMode } from "#/lib/ui-hints.ts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function getInitialMode(): ThemeMode {
  if (typeof window === "undefined") {
    return "auto";
  }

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

export function useThemeMode() {
  const [mode, setModeState] = useState<ThemeMode>("auto");

  useEffect(() => {
    const initialMode = getInitialMode();
    setModeState(initialMode);
    applyThemeMode(initialMode);
  }, []);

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

  function setMode(nextMode: ThemeMode) {
    setModeState(nextMode);
    applyThemeMode(nextMode);
    window.localStorage.setItem("theme", nextMode);
    writeClientThemeHint(nextMode);
  }

  return { mode, setMode };
}

export function ThemeMenuItems() {
  const { mode, setMode } = useThemeMode();

  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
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
    </DropdownMenuGroup>
  );
}

function themeModeLabel(mode: ThemeMode) {
  return mode === "auto" ? "System" : mode === "dark" ? "Dark" : "Light";
}

export default function ThemeToggle() {
  const { mode } = useThemeMode();
  const label = `Theme: ${themeModeLabel(mode)}. Open theme menu.`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="ghost" size="sm" aria-label={label} title={label} />}
      >
        {themeModeLabel(mode)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <ThemeMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
