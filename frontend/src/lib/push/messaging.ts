"use client";

import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import { 
  getMessaging, 
  getToken, 
  onMessage, 
  Messaging,
  MessagePayload,
  Unsubscribe
} from "firebase/messaging";
import { firebaseConfig, getVapidKey } from "./config";

let app: FirebaseApp | null = null;
let messaging: Messaging | null = null;

export function initFirebaseMessaging(): { app: FirebaseApp; messaging: Messaging } | null {
  if (typeof window === "undefined") return null;
  
  if (!getApps().length) {
    app = initializeApp(firebaseConfig);
  } else {
    app = getApps()[0];
  }

  if ("serviceWorker" in navigator && "PushManager" in window) {
    messaging = getMessaging(app);
  }

  return messaging ? { app: app!, messaging } : null;
}

export function getMessagingInstance(): Messaging | null {
  if (!messaging) {
    initFirebaseMessaging();
  }
  return messaging;
}

export async function requestPushPermission(): Promise<string | null> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    console.warn("Push notifications not supported");
    return null;
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    console.warn("Notification permission denied");
    return null;
  }

  const messagingInstance = getMessagingInstance();
  if (!messagingInstance) {
    console.error("Messaging not initialized");
    return null;
  }

  try {
    const vapidKey = getVapidKey();
    if (!vapidKey) {
      console.error("VAPID key not configured");
      return null;
    }

    const token = await getToken(messagingInstance, { vapidKey });
    
    if (!token) {
      console.warn("No registration token available");
      return null;
    }

    await sendTokenToBackend(token);
    return token;
  } catch (err) {
    console.error("Error getting FCM token:", err);
    return null;
  }
}

async function sendTokenToBackend(token: string): Promise<void> {
  try {
    await fetch("/api/push/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
  } catch (err) {
    console.error("Failed to send token to backend:", err);
  }
}

export function onForegroundMessage(
  callback: (payload: MessagePayload) => void
): Unsubscribe {
  const messagingInstance = getMessagingInstance();
  if (!messagingInstance) return () => {};
  return onMessage(messagingInstance, callback);
}

export function createNotification(payload: MessagePayload): NotificationOptions {
  const notification = payload.notification;
  const data = payload.data || {};

  const options: NotificationOptions = {
    body: notification?.body || data.body || "New update from Pulse",
    icon: notification?.icon || data.icon || "/icon-192.png",
    badge: "/badge-72.png",
    // image is not in standard NotificationOptions but supported by some browsers
    // @ts-expect-error - image is supported in Chrome/Edge
    image: notification?.image || data.image,
    tag: data.tag || "pulse-notification",
    renotify: true,
    requireInteraction: data.requireInteraction === "true",
    silent: data.silent === "true",
    vibrate: data.vibrate ? JSON.parse(data.vibrate) : [200, 100, 200],
    data: { url: data.url || "/", ...data },
    actions: data.actions ? JSON.parse(data.actions) : [
      { action: "open", title: "Open Pulse" },
      { action: "dismiss", title: "Dismiss" },
    ],
  };

  return options;
}

export async function showNotification(
  title: string,
  options: NotificationOptions
): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(title, options);
  } catch (err) {
    console.error("Failed to show notification:", err);
  }
}

export async function registerPushSubscription(
  userId: string,
  subscription: PushSubscription
): Promise<boolean> {
  try {
    const response = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, subscription: subscription.toJSON() }),
    });
    return response.ok;
  } catch (err) {
    console.error("Failed to register push subscription:", err);
    return false;
  }
}

export async function unregisterPushSubscription(userId: string): Promise<boolean> {
  try {
    const response = await fetch("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    return response.ok;
  } catch (err) {
    console.error("Failed to unregister push subscription:", err);
    return false;
  }
}

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getNotificationPermission(): NotificationPermission {
  if (typeof window === "undefined") return "default";
  return Notification.permission;
}