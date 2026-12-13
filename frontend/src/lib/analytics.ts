"use client";

import { onCLS, onFID, onFCP, onLCP, onTTFB, type Metric } from "web-vitals";

const VITALS_ENDPOINT = "/api/analytics/vitals";

function sendToAnalytics(metric: Metric) {
  const body = JSON.stringify({
    name: metric.name,
    value: Math.round(metric.value * 100) / 100,
    rating: metric.rating,
    delta: metric.delta,
    id: metric.id,
    page: window.location.pathname,
    timestamp: Date.now(),
  });

  // Use sendBeacon for reliability
  if (navigator.sendBeacon) {
    navigator.sendBeacon(VITALS_ENDPOINT, body);
  } else {
    fetch(VITALS_ENDPOINT, { method: "POST", body, keepalive: true }).catch(() => {});
  }
}

export function initWebVitals() {
  if (typeof window === "undefined") return;

  onCLS(sendToAnalytics);
  onFID(sendToAnalytics);
  onFCP(sendToAnalytics);
  onLCP(sendToAnalytics);
  onTTFB(sendToAnalytics);
}

// Also export a hook for manual tracking
export function trackEvent(name: string, data?: Record<string, unknown>) {
  if (typeof window === "undefined") return;

  const body = JSON.stringify({
    event: name,
    data,
    page: window.location.pathname,
    timestamp: Date.now(),
  });

  if (navigator.sendBeacon) {
    navigator.sendBeacon("/api/analytics/event", body);
  } else {
    fetch("/api/analytics/event", { method: "POST", body, keepalive: true }).catch(() => {});
  }
}