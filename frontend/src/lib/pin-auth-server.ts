import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

const PHONE_E164_RE = /^\+[1-9]\d{6,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PIN_RE = /^\d{4,6}$/;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const WEAK_PINS = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "00000", "11111", "22222", "33333", "44444", "55555", "66666", "77777", "88888", "99999",
  "000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999",
  "1234", "4321", "0123", "3210", "1212", "1122", "2580", "0852",
  "12345", "54321", "01234", "43210",
  "123456", "654321", "012345", "543210", "123123", "112233",
]);

export interface PinAuthResult {
  status: number;
  body: Record<string, unknown>;
}

let cachedApp: App | null = null;

function getFirebaseClients(): { auth: Auth; db: Firestore } | null {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID?.trim() ?? "";
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim() ?? "";
  const privateKey = (process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? "")
    .replace(/\\n/g, "\n")
    .trim();

  if (!projectId || !clientEmail || !privateKey) {
    return null;
  }

  if (!cachedApp) {
    const existing = getApps();
    cachedApp =
      existing.length > 0
        ? existing[0]
        : initializeApp({
            credential: cert({
              projectId,
              clientEmail,
              privateKey,
            }),
          });
  }

  return {
    auth: getAuth(cachedApp),
    db: getFirestore(cachedApp),
  };
}

class AuthInputError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  if (!PHONE_E164_RE.test(cleaned)) {
    throw new AuthInputError(
      400,
      "INVALID_PHONE",
      "Enter a valid phone number with country code (e.g. +919876543210)."
    );
  }
  return cleaned;
}

function normalizeEmail(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!EMAIL_RE.test(cleaned) || cleaned.length > 254) {
    throw new AuthInputError(
      400,
      "INVALID_EMAIL",
      "Please enter a valid email address."
    );
  }
  return cleaned;
}

function normalizeIdentifier(raw: string): { kind: "email" | "phone"; value: string } {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) {
    return { kind: "email", value: normalizeEmail(trimmed) };
  }
  return { kind: "phone", value: normalizePhone(trimmed) };
}

function validatePin(pin: string, checkStrength = true): string {
  const trimmed = pin.trim();
  if (!PIN_RE.test(trimmed)) {
    throw new AuthInputError(400, "INVALID_PIN", "PIN must be 4 to 6 digits.");
  }
  if (checkStrength && (WEAK_PINS.has(trimmed) || new Set(trimmed).size === 1)) {
    throw new AuthInputError(
      400,
      "WEAK_PIN",
      "Choose a less predictable PIN (avoid repeated or sequential digits)."
    );
  }
  return trimmed;
}

function validatePassword(password: string): string {
  if (password.length < 6 || password.length > 128) {
    throw new AuthInputError(
      400,
      "INVALID_PASSWORD",
      "Password must be between 6 and 128 characters."
    );
  }
  return password;
}

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

function identityDocId(kind: "email" | "phone", value: string): string {
  return sha256(`${kind}:${value}`);
}

function legacyPhoneDocIdAndUid(phone: string): { docId: string; uid: string } {
  const phoneHash = sha256(phone);
  return { docId: phoneHash, uid: `phone_${phoneHash.slice(0, 24)}` };
}

async function verifySecretWithLockout(
  docRef: FirebaseFirestore.DocumentReference,
  data: Record<string, unknown>,
  secret: string,
  hashField: "pinHash" | "passwordHash",
  kindLabel: "PIN" | "password"
): Promise<PinAuthResult | null> {
  const nowMs = Date.now();
  const lockedUntil = Number(data.lockedUntil ?? 0);
  if (lockedUntil > nowMs) {
    const minsLeft = Math.max(1, Math.ceil((lockedUntil - nowMs) / 60_000));
    return {
      status: 429,
      body: {
        code: "LOCKED_OUT",
        detail: `Too many wrong ${kindLabel} attempts. Try again in ${minsLeft} minute(s).`,
      },
    };
  }

  const storedHash = typeof data[hashField] === "string" ? (data[hashField] as string) : "";
  if (!storedHash) {
    return {
      status: 401,
      body: {
        code: kindLabel === "PIN" ? "NO_PIN_SET" : "NO_PASSWORD_SET",
        detail:
          kindLabel === "PIN"
            ? "No PIN is set for this account. Use your password instead."
            : "No password is set for this account. Use your PIN instead.",
      },
    };
  }

  const ok = await bcrypt.compare(secret, storedHash).catch(() => false);
  if (!ok) {
    const failed = Number(data.failedAttempts ?? 0) + 1;
    const updateFields: Record<string, unknown> = { failedAttempts: failed };
    if (failed >= MAX_FAILED_ATTEMPTS) {
      updateFields.lockedUntil = nowMs + LOCKOUT_MS;
      await docRef.update(updateFields);
      return {
        status: 429,
        body: {
          code: "LOCKED_OUT",
          detail: `Too many wrong ${kindLabel} attempts. Account locked for 15 minutes.`,
        },
      };
    }
    await docRef.update(updateFields);
    return {
      status: 401,
      body: {
        code: kindLabel === "PIN" ? "WRONG_PIN" : "WRONG_PASSWORD",
        detail: `Incorrect ${kindLabel} (${MAX_FAILED_ATTEMPTS - failed} attempt(s) remaining).`,
      },
    };
  }

  if (data.failedAttempts || data.lockedUntil) {
    await docRef.update({ failedAttempts: 0, lockedUntil: 0 });
  }
  return null;
}

export async function signupPinAccountServer(params: {
  email?: string | null;
  phoneNumber?: string | null;
  pin?: string | null;
  password?: string | null;
}): Promise<PinAuthResult> {
  try {
    const email = params.email?.trim() ? normalizeEmail(params.email) : null;
    const phone = params.phoneNumber?.trim() ? normalizePhone(params.phoneNumber) : null;
    if (!email && !phone) {
      return {
        status: 400,
        body: {
          code: "MISSING_IDENTIFIER",
          detail: "Enter an email address, a phone number, or both.",
        },
      };
    }

    const hasPin = Boolean(params.pin?.trim());
    const hasPassword = Boolean(params.password && params.password.length > 0);
    if (!hasPin && !hasPassword) {
      return {
        status: 400,
        body: {
          code: "MISSING_CREDENTIAL",
          detail: "Enter a 4–6 digit PIN or a password.",
        },
      };
    }

    const pin = hasPin ? validatePin(params.pin ?? "", true) : null;
    const password = hasPassword ? validatePassword(params.password ?? "") : null;

    const fb = getFirebaseClients();
    if (!fb) {
      return {
        status: 501,
        body: {
          code: "PHONE_AUTH_UNCONFIGURED",
          detail: "Firebase Admin is not configured on this server.",
        },
      };
    }

    const identities = fb.db.collection("pinIdentities");
    if (email) {
      if ((await identities.doc(identityDocId("email", email)).get()).exists) {
        return {
          status: 409,
          body: {
            code: "EMAIL_EXISTS",
            detail: "An account with this email already exists.",
          },
        };
      }
      const existingByEmail = await fb.auth.getUserByEmail(email).catch(() => null);
      if (existingByEmail) {
        return {
          status: 409,
          body: {
            code: "EMAIL_EXISTS",
            detail: "An account with this email already exists.",
          },
        };
      }
    }

    if (phone) {
      const legacy = legacyPhoneDocIdAndUid(phone);
      const [idSnap, legacySnap, existingByPhone] = await Promise.all([
        identities.doc(identityDocId("phone", phone)).get(),
        fb.db.collection("phoneAccounts").doc(legacy.docId).get(),
        fb.auth.getUserByPhoneNumber(phone).catch(() => null),
      ]);
      if (idSnap.exists || legacySnap.exists || existingByPhone) {
        return {
          status: 409,
          body: {
            code: "PHONE_EXISTS",
            detail: "An account with this phone number already exists.",
          },
        };
      }
    }

    const seed = phone ? `phone:${phone}` : `email:${email}`;
    const uidHash = sha256(seed);
    const uid = phone ? `phone_${uidHash.slice(0, 24)}` : `pin_${uidHash.slice(0, 24)}`;

    const existingUid = await fb.auth.getUser(uid).catch(() => null);
    if (!existingUid) {
      await fb.auth.createUser({
        uid,
        ...(email ? { email } : {}),
        ...(phone ? { phoneNumber: phone } : {}),
        ...(password ? { password } : {}),
      });
    }

    const nowMs = Date.now();
    const accountDoc: Record<string, unknown> = {
      uid,
      failedAttempts: 0,
      lockedUntil: 0,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    if (pin) accountDoc.pinHash = await bcrypt.hash(pin, 12);
    if (password) accountDoc.passwordHash = await bcrypt.hash(password, 12);
    if (email) accountDoc.email = email;
    if (phone) accountDoc.phoneNumber = phone;

    await fb.db.collection("pinAccounts").doc(uid).set(accountDoc);
    if (email) {
      await identities
        .doc(identityDocId("email", email))
        .set({ uid, kind: "email", identifier: email, createdAt: nowMs });
    }
    if (phone) {
      await identities
        .doc(identityDocId("phone", phone))
        .set({ uid, kind: "phone", identifier: phone, createdAt: nowMs });
    }

    const token = await fb.auth.createCustomToken(uid);
    return {
      status: 200,
      body: { token, uid, email, phoneNumber: phone },
    };
  } catch (err) {
    if (err instanceof AuthInputError) {
      return { status: err.status, body: { code: err.code, detail: err.message } };
    }
    console.error("[pin-auth-server] signup error:", err);
    return {
      status: 500,
      body: {
        code: "AUTH_SERVER_ERROR",
        detail: err instanceof Error ? err.message : "Signup failed",
      },
    };
  }
}

export async function loginPinAccountServer(params: {
  identifier: string;
  pin?: string | null;
  password?: string | null;
  secret?: string | null;
}): Promise<PinAuthResult> {
  try {
    const { kind, value } = normalizeIdentifier(params.identifier);
    let pinRaw = params.pin ?? null;
    let passwordRaw = params.password ?? null;

    if (params.secret && !pinRaw && !passwordRaw) {
      const trimmedSecret = params.secret.trim();
      if (PIN_RE.test(trimmedSecret)) {
        pinRaw = trimmedSecret;
      } else {
        passwordRaw = params.secret;
      }
    }

    const hasPin = Boolean(pinRaw?.trim());
    const hasPassword = Boolean(passwordRaw && passwordRaw.length > 0);
    if (!hasPin && !hasPassword) {
      return {
        status: 400,
        body: {
          code: "MISSING_CREDENTIAL",
          detail: "Enter your PIN or password.",
        },
      };
    }

    const pin = hasPin ? validatePin(pinRaw ?? "", false) : null;
    const password = hasPassword ? validatePassword(passwordRaw ?? "") : null;

    const fb = getFirebaseClients();
    if (!fb) {
      return {
        status: 501,
        body: {
          code: "PHONE_AUTH_UNCONFIGURED",
          detail: "Firebase Admin is not configured on this server.",
        },
      };
    }

    const idSnap = await fb.db
      .collection("pinIdentities")
      .doc(identityDocId(kind, value))
      .get();

    if (idSnap.exists) {
      const idData = (idSnap.data() ?? {}) as Record<string, unknown>;
      const targetUid = String(idData.uid ?? "");
      const accountRef = fb.db.collection("pinAccounts").doc(targetUid);
      const accountSnap = await accountRef.get();
      if (!accountSnap.exists) {
        return {
          status: 401,
          body: {
            code: "UNKNOWN_ACCOUNT",
            detail: "No account found for this email or phone number.",
          },
        };
      }
      const data = (accountSnap.data() ?? {}) as Record<string, unknown>;
      let lockErr: PinAuthResult | null = null;
      if (params.secret && pin && !data.pinHash && data.passwordHash) {
        lockErr = await verifySecretWithLockout(
          accountRef,
          data,
          params.secret,
          "passwordHash",
          "password"
        );
      } else if (pin !== null) {
        lockErr = await verifySecretWithLockout(accountRef, data, pin, "pinHash", "PIN");
      } else {
        lockErr = await verifySecretWithLockout(
          accountRef,
          data,
          password ?? "",
          "passwordHash",
          "password"
        );
      }
      if (lockErr) return lockErr;

      const token = await fb.auth.createCustomToken(targetUid);
      return {
        status: 200,
        body: {
          token,
          uid: targetUid,
          email: data.email ?? null,
          phoneNumber: data.phoneNumber ?? null,
        },
      };
    }

    // Legacy phoneAccounts fallback
    if (kind === "phone" && pin !== null) {
      const legacy = legacyPhoneDocIdAndUid(value);
      const legacyRef = fb.db.collection("phoneAccounts").doc(legacy.docId);
      const legacySnap = await legacyRef.get();
      if (legacySnap.exists) {
        const data = (legacySnap.data() ?? {}) as Record<string, unknown>;
        const lockErr = await verifySecretWithLockout(
          legacyRef,
          data,
          pin,
          "pinHash",
          "PIN"
        );
        if (lockErr) return lockErr;

        const targetUid = String(data.uid ?? legacy.uid);
        const token = await fb.auth.createCustomToken(targetUid);
        return {
          status: 200,
          body: {
            token,
            uid: targetUid,
            email: data.email ?? null,
            phoneNumber: value,
          },
        };
      }
    }

    return {
      status: 401,
      body: {
        code: kind === "email" ? "UNKNOWN_ACCOUNT" : "UNKNOWN_PHONE",
        detail:
          kind === "email"
            ? "No account found for this email address."
            : "No account found for this phone number.",
      },
    };
  } catch (err) {
    if (err instanceof AuthInputError) {
      return { status: err.status, body: { code: err.code, detail: err.message } };
    }
    console.error("[pin-auth-server] login error:", err);
    return {
      status: 500,
      body: {
        code: "AUTH_SERVER_ERROR",
        detail: err instanceof Error ? err.message : "Login failed",
      },
    };
  }
}

export async function linkPinAccountServer(params: {
  idToken: string;
  email?: string | null;
  phoneNumber?: string | null;
  pin?: string | null;
  password?: string | null;
}): Promise<PinAuthResult> {
  try {
    const email = params.email?.trim() ? normalizeEmail(params.email) : null;
    const phone = params.phoneNumber?.trim() ? normalizePhone(params.phoneNumber) : null;
    const hasPin = Boolean(params.pin?.trim());
    const hasPassword = Boolean(params.password && params.password.length > 0);
    if (!email && !phone && !hasPin && !hasPassword) {
      return {
        status: 400,
        body: {
          code: "MISSING_IDENTIFIER",
          detail: "Provide an email, phone number, PIN, or password to update.",
        },
      };
    }

    const fb = getFirebaseClients();
    if (!fb) {
      return {
        status: 501,
        body: {
          code: "PHONE_AUTH_UNCONFIGURED",
          detail: "Account linking is not configured on this server.",
        },
      };
    }

    const decoded = await fb.auth.verifyIdToken(params.idToken).catch(() => null);
    const uid = decoded?.uid ?? "";
    if (!uid) {
      return {
        status: 401,
        body: {
          code: "INVALID_TOKEN",
          detail: "Session expired. Please sign in again.",
        },
      };
    }

    const identities = fb.db.collection("pinIdentities");
    if (email) {
      const existingEmailSnap = await identities
        .doc(identityDocId("email", email))
        .get();
      if (
        existingEmailSnap.exists &&
        (existingEmailSnap.data() as Record<string, unknown>)?.uid !== uid
      ) {
        return {
          status: 409,
          body: {
            code: "EMAIL_EXISTS",
            detail: "This email is already linked to another account.",
          },
        };
      }
      const fbUserByEmail = await fb.auth.getUserByEmail(email).catch(() => null);
      if (fbUserByEmail && fbUserByEmail.uid !== uid) {
        return {
          status: 409,
          body: {
            code: "EMAIL_EXISTS",
            detail: "This email is already linked to another account.",
          },
        };
      }
    }

    if (phone) {
      const legacy = legacyPhoneDocIdAndUid(phone);
      const [idSnap, legacySnap, fbUserByPhone] = await Promise.all([
        identities.doc(identityDocId("phone", phone)).get(),
        fb.db.collection("phoneAccounts").doc(legacy.docId).get(),
        fb.auth.getUserByPhoneNumber(phone).catch(() => null),
      ]);
      if (
        (idSnap.exists && (idSnap.data() as Record<string, unknown>)?.uid !== uid) ||
        (legacySnap.exists &&
          (legacySnap.data() as Record<string, unknown>)?.uid !== uid) ||
        (fbUserByPhone && fbUserByPhone.uid !== uid)
      ) {
        return {
          status: 409,
          body: {
            code: "PHONE_EXISTS",
            detail: "This phone number is already linked to another account.",
          },
        };
      }
    }

    const accountRef = fb.db.collection("pinAccounts").doc(uid);
    const accountSnap = await accountRef.get();
    const existingData = accountSnap.exists
      ? ((accountSnap.data() ?? {}) as Record<string, unknown>)
      : {};

    const newPinHash = hasPin ? await bcrypt.hash(validatePin(params.pin ?? "", true), 12) : null;
    const validatedPassword = hasPassword
      ? validatePassword(params.password ?? "")
      : null;
    const newPasswordHash = validatedPassword
      ? await bcrypt.hash(validatedPassword, 12)
      : null;

    if (
      !newPinHash &&
      !newPasswordHash &&
      !existingData.pinHash &&
      !existingData.passwordHash
    ) {
      return {
        status: 400,
        body: {
          code: "PIN_REQUIRED",
          detail: "Set a 4–6 digit PIN or a password to enable login with this identifier.",
        },
      };
    }

    const fbUser = await fb.auth.getUser(uid);
    const updateKwargs: Record<string, unknown> = {};
    if (email && fbUser.email !== email) updateKwargs.email = email;
    if (phone && fbUser.phoneNumber !== phone) updateKwargs.phoneNumber = phone;
    if (validatedPassword && (email || fbUser.email)) {
      updateKwargs.password = validatedPassword;
    }
    if (Object.keys(updateKwargs).length > 0) {
      await fb.auth.updateUser(uid, updateKwargs);
    }

    const nowMs = Date.now();
    const finalEmail =
      email || (existingData.email as string | undefined) || fbUser.email || null;
    const finalPhone =
      phone ||
      (existingData.phoneNumber as string | undefined) ||
      fbUser.phoneNumber ||
      null;

    const merged: Record<string, unknown> = {
      uid,
      failedAttempts: Number(existingData.failedAttempts ?? 0),
      lockedUntil: Number(existingData.lockedUntil ?? 0),
      createdAt: Number(existingData.createdAt ?? nowMs),
      updatedAt: nowMs,
    };
    if (newPinHash || existingData.pinHash) {
      merged.pinHash = newPinHash || existingData.pinHash;
    }
    if (newPasswordHash || existingData.passwordHash) {
      merged.passwordHash = newPasswordHash || existingData.passwordHash;
    }
    if (finalEmail) merged.email = finalEmail;
    if (finalPhone) merged.phoneNumber = finalPhone;

    await accountRef.set(merged);
    if (finalEmail) {
      await identities
        .doc(identityDocId("email", finalEmail.toLowerCase()))
        .set({
          uid,
          kind: "email",
          identifier: finalEmail.toLowerCase(),
          createdAt: nowMs,
        });
    }
    if (finalPhone) {
      await identities
        .doc(identityDocId("phone", finalPhone))
        .set({
          uid,
          kind: "phone",
          identifier: finalPhone,
          createdAt: nowMs,
        });
    }

    return {
      status: 200,
      body: {
        uid,
        email: finalEmail,
        phoneNumber: finalPhone,
        hasPin: Boolean(merged.pinHash),
        hasPassword: Boolean(merged.passwordHash),
      },
    };
  } catch (err) {
    if (err instanceof AuthInputError) {
      return { status: err.status, body: { code: err.code, detail: err.message } };
    }
    console.error("[pin-auth-server] link error:", err);
    return {
      status: 500,
      body: {
        code: "AUTH_SERVER_ERROR",
        detail: err instanceof Error ? err.message : "Linking failed",
      },
    };
  }
}
