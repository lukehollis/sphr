"use client";

import { useEffect } from "react";

/**
 * Puts the page in shadcn's dark theme while it is mounted: the viewer and its editors are dark,
 * pages outside them are light. The class goes on <html> so menus, dialogs and toasts rendered in
 * portals (outside this component) are dark too.
 */
export default function ThemeScope({ theme }: { theme: "dark" | "light" }) {
  useEffect(() => {
    const root = document.documentElement;
    const had = root.classList.contains("dark");
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
    return () => { root.classList.toggle("dark", had); root.style.colorScheme = had ? "dark" : "light"; };
  }, [theme]);
  return null;
}
