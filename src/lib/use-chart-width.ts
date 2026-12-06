"use client";

import { useEffect, useRef, useState } from "react";

/** Wide screens keep the 960-unit chart and let it scale; phones draw in real pixels. */
export const CHART_W = 960;
const PHONE = 700;

/**
 * Measures the chart's box so phones draw it at its true pixel width. A
 * 960-wide chart squeezed onto a phone shrinks its text and lines to under
 * half size; drawing in real pixels keeps 12px labels at 12px.
 */
export function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(CHART_W);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const px = Math.round(el.getBoundingClientRect().width);
      setW(px > 0 && px < PHONE ? Math.max(280, px) : CHART_W);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, W: w, phone: w < CHART_W };
}
