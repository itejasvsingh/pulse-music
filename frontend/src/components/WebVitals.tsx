"use client";

import { useEffect } from "react";
import { initWebVitals } from "@/lib/analytics";

export function WebVitals() {
  useEffect(() => {
    initWebVitals();
  }, []);

  return null;
}
