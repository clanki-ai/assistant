import { useEffect, useState } from "react";

/** Browser bars that come and go take less than this, every on-screen keyboard takes more. */
const MIN_KEYBOARD_HEIGHT = 120;

/**
 * The part of the screen that an on-screen keyboard leaves visible, or null without a keyboard. Safari
 * lays the keyboard over the page, and moves the page up to show the field, so its top scrolls away.
 * Other browsers make the page smaller themselves, so for them this stays null.
 */
export function useVisibleArea(): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- follows the visual viewport
  useEffect(() => {
    const viewport = window.visualViewport;
    const left = new AbortController();
    if (viewport) {
      const update = () => {
        const { height, offsetTop, scale } = viewport;
        // Not `innerHeight`, which Safari makes smaller as well.
        const hidden = document.documentElement.clientHeight - height;
        // Zooming in makes it smaller too.
        const hasKeyboard = scale === 1 && hidden > MIN_KEYBOARD_HEIGHT;
        setArea(hasKeyboard ? { top: offsetTop, height } : null);
      };
      update();
      viewport.addEventListener("resize", update, { signal: left.signal });
      viewport.addEventListener("scroll", update, { signal: left.signal });
    }
    return () => left.abort();
  }, []);

  return area;
}
