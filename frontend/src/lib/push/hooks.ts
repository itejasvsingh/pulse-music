"use client";

import { useCallback, useEffect, useState } from "react";
import { isPushSupported, getNotificationPermission, requestPushPermission } from "./messaging";

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [token, setToken] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setTimeout(() => {
      setSupported(isPushSupported());
      setPermission(getNotificationPermission());
    }, 0);
  }, []);

  const requestPermission = useCallback(async () => {
    if (!supported) return null;
    const newToken = await requestPushPermission();
    if (newToken) {
      setToken(newToken);
      setPermission("granted");
    }
    return newToken;
  }, [supported]);

  const revokePermission = useCallback(async () => {
    if (!supported || !token) return false;
    // Would need subscription to unsubscribe properly
    setToken(null);
    setPermission("default");
    return true;
  }, [supported, token]);

  return { permission, token, supported, requestPermission, revokePermission };
}