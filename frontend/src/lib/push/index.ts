export { firebaseConfig, getVapidKey } from "./config";
export { 
  initFirebaseMessaging, 
  getMessagingInstance,
  requestPushPermission,
  onForegroundMessage,
  createNotification,
  showNotification,
  registerPushSubscription,
  unregisterPushSubscription,
  isPushSupported,
  getNotificationPermission,
} from "./messaging";
export { usePushNotifications } from "./hooks";