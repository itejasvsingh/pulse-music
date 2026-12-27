// What the app needs to know about accounts without loading Firebase itself.
import type { User } from "firebase/auth";

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

export function extractPhoneFromSyntheticEmail(
  email: string | null | undefined
): string | null {
  if (!email) return null;
  const match = /^phone_(\d+)@phone\.pulse\.app$/i.exec(email.trim());
  return match ? match[1] : null;
}

export function formatUserIdentifier(
  user: Pick<User, "email" | "phoneNumber"> | null,
  profile?: { email?: string | null; phoneNumber?: string | null } | null
): string {
  if (!user) return "Pulse account";
  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  const realEmail = (syntheticPhone ? null : user.email) || profile?.email || null;
  const realPhone =
    user.phoneNumber || profile?.phoneNumber || syntheticPhone || null;
  return realEmail || realPhone || "Pulse account";
}

export function friendlyAuthError(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : String(err || "Unknown authentication error");

  switch (code) {
    case "auth/operation-not-allowed":
      if (!/link|verif|credential/i.test(message)) {
        return "Email/Password sign-in is disabled in Firebase Console.";
      }
      console.error("[Pulse Auth Error]", code, message);
      return `${code}: ${message}`;
    case "auth/credential-already-in-use":
    case "auth/email-already-in-use":
      return "This email is already linked to another account. Sign in with that email or use a different address.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Auth settings.";
    case "auth/weak-password":
      return "Password/PIN is too weak (use at least 6 characters).";
    case "auth/requires-recent-login":
      return "For security, please sign out and sign back in, then try linking your email again.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return `Incorrect email/mobile or PIN/password (${code}).`;
    case "auth/user-not-found":
      return `No account found with that email or mobile number (${code}).`;
    case "auth/invalid-email":
      return `Please enter a valid email address or mobile number (${code}).`;
    case "auth/too-many-requests":
      return `Too many attempts — please wait a moment and try again (${code}).`;
    case "auth/network-request-failed":
      return `Network error — check your internet connection (${code}).`;
    default:
      console.error("[Pulse Auth Error]", code || "NO_CODE", message);
      return code ? `${code}: ${message}` : message;
  }
}
