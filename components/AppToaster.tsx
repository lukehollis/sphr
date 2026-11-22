"use client";

import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";

/** One toaster for the whole site, dark while a viewer or editor has put <html> in the dark theme. */
export default function AppToaster() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains("dark"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  // Top center, under the headers: the editors keep their Save buttons and the tour its Next at the bottom.
  return <Toaster theme={dark ? "dark" : "light"} position="top-center" richColors={false} closeButton={false} offset={72} mobileOffset={{ top: 68 }} />;
}
