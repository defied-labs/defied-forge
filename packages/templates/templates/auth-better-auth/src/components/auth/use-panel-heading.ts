"use client";

import { useEffect, useRef } from "react";

/** A panel that replaces a form takes its focused button away: focus the heading, so screen readers read it out. */
export function usePanelHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return heading;
}
