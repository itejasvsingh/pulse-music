import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  updatePassword,
  type User,
} from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { ensureFirebase, firebaseConfig } from "./firebase-core";

let lastLoggedAuthUid: string | null = null;

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, (user) => {
    if (user?.uid && user.uid !== lastLoggedAuthUid) {
      lastLoggedAuthUid = user.uid;
      console.info(
        `[Pulse Firebase] Signed in uid=${user.uid}, projectId=${firebaseConfig.projectId || "unknown"}`
      );
    } else if (!user) {
      lastLoggedAuthUid = null;
    }
    cb(user);
  });
}

export async function signInEmail(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await signInWithEmailAndPassword(fb.auth, email, password);
  return cred.user;
}

export async function signUpEmail(email: string, password: string): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await createUserWithEmailAndPassword(fb.auth, email, password);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export async function resetPasswordEmail(email: string): Promise<void> {
  return sendAccountPasswordReset(email);
}

export async function sendAccountPasswordReset(email: string): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.");
  }
  try {
    await sendPasswordResetEmail(fb.auth, trimmedEmail);
  } catch (err) {
    throw new Error(friendlyAuthError(err));
  }
}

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

async function upsertUserProfile(
  uid: string,
  fields: {
    email?: string | null;
    linkedEmail?: string | null;
    phoneNumber?: string | null;
  }
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  const payload: Record<string, string | number> = {
    updatedAt: Date.now(),
  };
  if (fields.email) payload.email = fields.email;
  if (fields.linkedEmail) payload.linkedEmail = fields.linkedEmail;
  if (fields.phoneNumber) payload.phoneNumber = fields.phoneNumber;
  await setDoc(doc(fb.firestore, "users", uid), payload, { merge: true });
}

export async function getUserProfile(
  uid: string
): Promise<{ email?: string | null; phoneNumber?: string | null } | null> {
  const fb = ensureFirebase();
  if (!fb) return null;
  try {
    const snap = await getDoc(doc(fb.firestore, "users", uid));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      email?: string | null;
      linkedEmail?: string | null;
      phoneNumber?: string | null;
    };
    return {
      email: data.linkedEmail ?? data.email ?? null,
      phoneNumber: data.phoneNumber ?? null,
    };
  } catch {
    return null;
  }
}

function toFirebaseAuthEmail(identifier: string): string {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    throw new Error("Please enter a valid email address or mobile number.");
  }
  return `phone_${digits}@phone.pulse.app`;
}

function toFirebaseAuthPassword(secret: string): string {
  const trimmed = secret.trim();
  return trimmed.length < 6 ? `pulse_${trimmed}` : trimmed;
}

export async function signInPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await signInWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(phoneNumber),
    toFirebaseAuthPassword(pin)
  );
  const digits = phoneNumber.trim().replace(/\D/g, "");
  if (digits) {
    void upsertUserProfile(cred.user.uid, { phoneNumber: digits }).catch(() => {});
  }
  return cred.user;
}

export async function signUpPhonePin(
  phoneNumber: string,
  pin: string
): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");
  const cred = await createUserWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(phoneNumber),
    toFirebaseAuthPassword(pin)
  );
  const digits = phoneNumber.trim().replace(/\D/g, "");
  if (digits) {
    await upsertUserProfile(cred.user.uid, { phoneNumber: digits }).catch(() => {});
  }
  return cred.user;
}

export async function signUpPinAccount(params: {
  email?: string;
  phoneNumber?: string;
  pin?: string;
  password?: string;
}): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const trimmedEmail = params.email?.trim().toLowerCase() || "";
  const phoneDigits = params.phoneNumber?.trim().replace(/\D/g, "") || "";
  const primaryIdentifier = trimmedEmail || params.phoneNumber?.trim() || "";
  const rawSecret = params.pin?.trim() || params.password || "";
  const cred = await createUserWithEmailAndPassword(
    fb.auth,
    toFirebaseAuthEmail(primaryIdentifier),
    toFirebaseAuthPassword(rawSecret)
  );
  await upsertUserProfile(cred.user.uid, {
    ...(trimmedEmail ? { email: trimmedEmail } : {}),
    ...(phoneDigits ? { phoneNumber: phoneDigits } : {}),
  }).catch(() => {});
  return cred.user;
}

export async function signInPinAccount(params: {
  identifier: string;
  pin?: string;
  password?: string;
  secret?: string;
}): Promise<User> {
  const fb = ensureFirebase();
  if (!fb) throw new Error("Firebase is not configured");

  const rawSecret = params.password || params.pin || params.secret || "";
  const trimmedSecret = rawSecret.trim();
  const trimmedIdentifier = params.identifier.trim();
  const isEmailInput = trimmedIdentifier.includes("@");
  const email = toFirebaseAuthEmail(trimmedIdentifier);
  const password = toFirebaseAuthPassword(trimmedSecret);

  const trySignInWithSecretVariants = async (
    authEmail: string
  ): Promise<User> => {
    try {
      const cred = await signInWithEmailAndPassword(fb.auth, authEmail, password);
      return cred.user;
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: unknown }).code)
          : "";
      if (
        (code === "auth/invalid-credential" || code === "auth/wrong-password") &&
        /^\d{6}$/.test(trimmedSecret)
      ) {
        const legacyPadded = `pulse_${trimmedSecret}`;
        if (legacyPadded !== password) {
          const cred = await signInWithEmailAndPassword(
            fb.auth,
            authEmail,
            legacyPadded
          );
          return cred.user;
        }
      }
      throw err;
    }
  };

  let user: User;
  try {
    user = await trySignInWithSecretVariants(email);
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";

    if (
      isEmailInput &&
      (code === "auth/invalid-credential" || code === "auth/user-not-found")
    ) {
      const res = await fetch("/api/auth/linked-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedIdentifier.toLowerCase(),
          password: trimmedSecret,
        }),
      }).catch(() => null);
      if (res?.ok) {
        const data = (await res.json().catch(() => ({}))) as { token?: string };
        if (data.token) {
          const cred = await signInWithCustomToken(fb.auth, data.token);
          user = cred.user;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  const phoneDigits = !isEmailInput
    ? trimmedIdentifier.replace(/\D/g, "")
    : syntheticPhone || "";
  if (phoneDigits) {
    void upsertUserProfile(user.uid, { phoneNumber: phoneDigits }).catch(() => {});
  } else if (user.email && !syntheticPhone) {
    void upsertUserProfile(user.uid, { email: user.email.toLowerCase() }).catch(
      () => {}
    );
  }
  return user;
}

export async function linkEmailToCurrentUser(
  email: string,
  password: string
): Promise<{ uid: string; email: string; phoneNumber: string | null }> {
  const fb = ensureFirebase();
  if (!fb || !fb.auth.currentUser) {
    throw new Error("Please sign in first.");
  }
  const user = fb.auth.currentUser;
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.");
  }
  const normalizedSecret = toFirebaseAuthPassword(password);
  const existingSyntheticPhone = extractPhoneFromSyntheticEmail(user.email);

  const getErrMeta = (e: unknown) => ({
    code:
      typeof e === "object" && e !== null && "code" in e
        ? String((e as { code: unknown }).code)
        : "",
    message: e instanceof Error ? e.message : String(e ?? ""),
    customData:
      typeof e === "object" && e !== null && "customData" in e
        ? (e as { customData: unknown }).customData
        : undefined,
  });

  try {
    await linkWithCredential(
      user,
      EmailAuthProvider.credential(trimmedEmail, normalizedSecret)
    );
  } catch (err) {
    const meta = getErrMeta(err);
    console.error("[Pulse Auth] linkWithCredential failed:", meta);

    if (meta.code === "auth/provider-already-linked") {
      try {
        await updateEmail(user, trimmedEmail);
        if (password.trim()) {
          await updatePassword(user, normalizedSecret);
        }
      } catch (updateErr) {
        const updateMeta = getErrMeta(updateErr);
        console.error("[Pulse Auth] updateEmail fallback failed:", updateMeta);
        if (updateMeta.code === "auth/operation-not-allowed") {
          await upsertUserProfile(user.uid, {
            email: trimmedEmail,
            linkedEmail: trimmedEmail,
            ...(existingSyntheticPhone
              ? { phoneNumber: existingSyntheticPhone }
              : {}),
          });
          return {
            uid: user.uid,
            email: trimmedEmail,
            phoneNumber: user.phoneNumber || existingSyntheticPhone,
          };
        }
        throw updateErr;
      }
    } else if (meta.code === "auth/operation-not-allowed") {
      await upsertUserProfile(user.uid, {
        email: trimmedEmail,
        linkedEmail: trimmedEmail,
        ...(existingSyntheticPhone
          ? { phoneNumber: existingSyntheticPhone }
          : {}),
      });
      return {
        uid: user.uid,
        email: trimmedEmail,
        phoneNumber: user.phoneNumber || existingSyntheticPhone,
      };
    } else {
      throw err;
    }
  }

  await upsertUserProfile(user.uid, {
    email: trimmedEmail,
    linkedEmail: trimmedEmail,
    ...(existingSyntheticPhone ? { phoneNumber: existingSyntheticPhone } : {}),
  });
  await user.reload();

  const reloadedSynthetic = extractPhoneFromSyntheticEmail(user.email);
  return {
    uid: user.uid,
    email: (!reloadedSynthetic && user.email) || trimmedEmail,
    phoneNumber: user.phoneNumber || existingSyntheticPhone,
  };
}

export async function linkAccountCredentials(params: {
  email?: string;
  phoneNumber?: string;
  pin?: string;
  password?: string;
}): Promise<{
  uid: string;
  email?: string | null;
  phoneNumber?: string | null;
  hasPin?: boolean;
  hasPassword?: boolean;
}> {
  const fb = ensureFirebase();
  if (!fb || !fb.auth.currentUser) {
    throw new Error("Please sign in first.");
  }
  const user = fb.auth.currentUser;
  const nextEmail = params.email?.trim().toLowerCase();
  const nextPhone = params.phoneNumber?.trim().replace(/\D/g, "");
  const nextSecret = params.pin?.trim() || params.password;

  if (nextEmail) {
    await updateEmail(user, nextEmail);
  }
  if (nextSecret) {
    await updatePassword(user, toFirebaseAuthPassword(nextSecret));
  }
  if (nextEmail || nextPhone) {
    await upsertUserProfile(user.uid, {
      ...(nextEmail ? { email: nextEmail } : {}),
      ...(nextPhone ? { phoneNumber: nextPhone } : {}),
    });
  }
  await user.reload();
  const syntheticPhone = extractPhoneFromSyntheticEmail(user.email);
  return {
    uid: user.uid,
    email: syntheticPhone ? null : user.email,
    phoneNumber: user.phoneNumber || nextPhone || syntheticPhone,
    hasPin: Boolean(params.pin),
    hasPassword: Boolean(params.password),
  };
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

