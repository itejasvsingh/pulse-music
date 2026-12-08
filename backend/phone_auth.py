import hashlib
import os
import re
import time
from typing import Any, Dict, Optional, Tuple

import bcrypt
from fastapi import HTTPException
from fastapi.responses import JSONResponse

PHONE_E164_RE = re.compile(r"^\+[1-9]\d{6,14}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PIN_RE = re.compile(r"^\d{4,6}$")
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MS = 15 * 60 * 1000  # 15 minutes

WEAK_PINS = {
    "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
    "00000", "11111", "22222", "33333", "44444", "55555", "66666", "77777", "88888", "99999",
    "000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999",
    "1234", "4321", "0123", "3210", "1212", "1122", "2580", "0852",
    "12345", "54321", "01234", "43210",
    "123456", "654321", "012345", "543210", "123123", "112233",
}

_firebase_app = None


def normalize_phone_number(raw: str) -> str:
    cleaned = re.sub(r"[\s\-()]", "", raw.strip())
    if not PHONE_E164_RE.match(cleaned):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_PHONE",
                "detail": "Enter a valid phone number with country code (e.g. +919876543210).",
            },
        )
    return cleaned


def normalize_email(raw: str) -> str:
    cleaned = raw.strip().lower()
    if not EMAIL_RE.match(cleaned) or len(cleaned) > 254:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_EMAIL",
                "detail": "Please enter a valid email address.",
            },
        )
    return cleaned


def normalize_identifier(raw: str) -> Tuple[str, str]:
    trimmed = raw.strip()
    if "@" in trimmed:
        return "email", normalize_email(trimmed)
    return "phone", normalize_phone_number(trimmed)


def validate_pin(pin: str, check_strength: bool = True) -> str:
    trimmed = pin.strip()
    if not PIN_RE.match(trimmed):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_PIN",
                "detail": "PIN must be 4 to 6 digits.",
            },
        )
    if check_strength:
        if trimmed in WEAK_PINS or len(set(trimmed)) == 1:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "WEAK_PIN",
                    "detail": "Choose a less predictable PIN (avoid repeated or sequential digits).",
                },
            )
    return trimmed


def validate_password(password: str) -> str:
    if len(password) < 6 or len(password) > 128:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_PASSWORD",
                "detail": "Password must be between 6 and 128 characters.",
            },
        )
    return password


def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_pin(pin: str, pin_hash: str) -> bool:
    try:
        return bcrypt.checkpw(pin.encode("utf-8"), pin_hash.encode("utf-8"))
    except Exception:
        return False


def phone_doc_id_and_uid(phone_number: str) -> Tuple[str, str]:
    phone_hash = hashlib.sha256(phone_number.encode("utf-8")).hexdigest()
    return phone_hash, f"phone_{phone_hash[:24]}"


def identity_doc_id(kind: str, normalized_value: str) -> str:
    return hashlib.sha256(f"{kind}:{normalized_value}".encode("utf-8")).hexdigest()


def _get_firebase_clients():
    global _firebase_app
    project_id = os.getenv("FIREBASE_ADMIN_PROJECT_ID", "").strip()
    client_email = os.getenv("FIREBASE_ADMIN_CLIENT_EMAIL", "").strip()
    private_key = os.getenv("FIREBASE_ADMIN_PRIVATE_KEY", "").replace("\\n", "\n").strip()
    if not project_id or not client_email or not private_key:
        return None, None

    import firebase_admin
    from firebase_admin import auth, credentials, firestore

    if _firebase_app is None:
        if firebase_admin._apps:
            _firebase_app = firebase_admin.get_app()
        else:
            cred = credentials.Certificate(
                {
                    "type": "service_account",
                    "project_id": project_id,
                    "client_email": client_email,
                    "private_key": private_key,
                    "token_uri": "https://oauth2.googleapis.com/token",
                }
            )
            _firebase_app = firebase_admin.initialize_app(cred)

    return auth, firestore.client(_firebase_app)


def _mint_custom_token(fb_auth: Any, uid: str) -> str:
    custom_token = fb_auth.create_custom_token(uid)
    return (
        custom_token.decode("utf-8")
        if isinstance(custom_token, bytes)
        else str(custom_token)
    )


def _verify_secret_with_lockout(
    doc_ref: Any,
    data: Dict[str, Any],
    secret: str,
    hash_field: str = "pinHash",
    kind_label: str = "PIN",
) -> Optional[Tuple[int, Dict[str, Any]]]:
    now_ms = int(time.time() * 1000)
    locked_until = int(data.get("lockedUntil") or 0)
    if locked_until > now_ms:
        mins_left = max(1, (locked_until - now_ms + 59_999) // 60_000)
        return 429, {
            "code": "LOCKED_OUT",
            "detail": f"Too many wrong {kind_label} attempts. Try again in {mins_left} minute(s).",
        }

    stored_hash = str(data.get(hash_field) or "")
    if not stored_hash:
        return 401, {
            "code": f"NO_{kind_label.upper()}_SET",
            "detail": (
                f"No {kind_label} is set for this account. "
                + ("Use your password instead." if kind_label == "PIN" else "Use your PIN instead.")
            ),
        }

    if not verify_pin(secret, stored_hash):
        client = getattr(doc_ref, "_client", None)
        if client is not None and hasattr(client, "transaction"):
            from firebase_admin import firestore

            @firestore.transactional
            def _record_failed_attempt(transaction, ref):
                snap = ref.get(transaction=transaction)
                snap_data = snap.to_dict() if snap.exists else {}
                existing_locked = int(snap_data.get("lockedUntil") or 0)
                if existing_locked > now_ms:
                    return True, int(snap_data.get("failedAttempts") or MAX_FAILED_ATTEMPTS)
                failed_count = int(snap_data.get("failedAttempts") or 0) + 1
                fields: Dict[str, Any] = {"failedAttempts": failed_count}
                if failed_count >= MAX_FAILED_ATTEMPTS:
                    fields["lockedUntil"] = now_ms + LOCKOUT_MS
                transaction.update(ref, fields)
                return failed_count >= MAX_FAILED_ATTEMPTS, failed_count

            locked_now, failed = _record_failed_attempt(client.transaction(), doc_ref)
        else:
            failed = int(data.get("failedAttempts") or 0) + 1
            update_fields: Dict[str, Any] = {"failedAttempts": failed}
            locked_now = failed >= MAX_FAILED_ATTEMPTS
            if locked_now:
                update_fields["lockedUntil"] = now_ms + LOCKOUT_MS
            doc_ref.update(update_fields)

        if locked_now:
            return 429, {
                "code": "LOCKED_OUT",
                "detail": f"Too many wrong {kind_label} attempts. Account locked for 15 minutes.",
            }
        return 401, {
            "code": "WRONG_PIN" if kind_label == "PIN" else "WRONG_PASSWORD",
            "detail": f"Incorrect {kind_label} ({MAX_FAILED_ATTEMPTS - failed} attempt(s) remaining).",
        }

    if data.get("failedAttempts") or data.get("lockedUntil"):
        doc_ref.update({"failedAttempts": 0, "lockedUntil": 0})
    return None


def signup_pin_sync(
    email_raw: Optional[str],
    phone_raw: Optional[str],
    pin_raw: Optional[str] = None,
    password_raw: Optional[str] = None,
) -> Tuple[int, Dict[str, Any]]:
    email = normalize_email(email_raw) if email_raw and email_raw.strip() else None
    phone = normalize_phone_number(phone_raw) if phone_raw and phone_raw.strip() else None
    if not email and not phone:
        return 400, {
            "code": "MISSING_IDENTIFIER",
            "detail": "Enter an email address, a phone number, or both.",
        }

    has_pin = bool(pin_raw and pin_raw.strip())
    has_password = bool(password_raw and len(password_raw) > 0)
    if not has_pin and not has_password:
        return 400, {
            "code": "MISSING_CREDENTIAL",
            "detail": "Enter a 4–6 digit PIN or a password.",
        }

    pin = validate_pin(pin_raw or "", check_strength=True) if has_pin else None
    password = validate_password(password_raw or "") if has_password else None

    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "PIN/password authentication is not configured on this server.",
        }

    identities = db.collection("pinIdentities")
    if email:
        if identities.document(identity_doc_id("email", email)).get().exists:
            return 409, {
                "code": "EMAIL_EXISTS",
                "detail": "An account with this email already exists.",
            }
        try:
            fb_auth.get_user_by_email(email)
            return 409, {
                "code": "EMAIL_EXISTS",
                "detail": "An account with this email already exists.",
            }
        except Exception:
            pass

    if phone:
        legacy_id, _ = phone_doc_id_and_uid(phone)
        if (
            identities.document(identity_doc_id("phone", phone)).get().exists
            or db.collection("phoneAccounts").document(legacy_id).get().exists
        ):
            return 409, {
                "code": "PHONE_EXISTS",
                "detail": "An account with this phone number already exists.",
            }
        try:
            fb_auth.get_user_by_phone_number(phone)
            return 409, {
                "code": "PHONE_EXISTS",
                "detail": "An account with this phone number already exists.",
            }
        except Exception:
            pass

    seed = f"phone:{phone}" if phone else f"email:{email}"
    uid_hash = hashlib.sha256(seed.encode("utf-8")).hexdigest()
    uid = f"phone_{uid_hash[:24]}" if phone else f"pin_{uid_hash[:24]}"

    create_kwargs: Dict[str, Any] = {"uid": uid}
    if email:
        create_kwargs["email"] = email
    if phone:
        create_kwargs["phone_number"] = phone
    if password:
        create_kwargs["password"] = password

    try:
        fb_auth.get_user(uid)
    except Exception:
        fb_auth.create_user(**create_kwargs)

    now_ms = int(time.time() * 1000)
    account_doc: Dict[str, Any] = {
        "uid": uid,
        "failedAttempts": 0,
        "lockedUntil": 0,
        "createdAt": now_ms,
        "updatedAt": now_ms,
    }
    if pin:
        account_doc["pinHash"] = hash_pin(pin)
    if password:
        account_doc["passwordHash"] = hash_pin(password)
    if email:
        account_doc["email"] = email
    if phone:
        account_doc["phoneNumber"] = phone

    db.collection("pinAccounts").document(uid).set(account_doc)
    if email:
        identities.document(identity_doc_id("email", email)).set(
            {"uid": uid, "kind": "email", "identifier": email, "createdAt": now_ms}
        )
    if phone:
        identities.document(identity_doc_id("phone", phone)).set(
            {"uid": uid, "kind": "phone", "identifier": phone, "createdAt": now_ms}
        )

    token_str = _mint_custom_token(fb_auth, uid)
    return 200, {
        "token": token_str,
        "uid": uid,
        "email": email,
        "phoneNumber": phone,
    }


def login_pin_sync(
    identifier_raw: str,
    pin_raw: Optional[str] = None,
    password_raw: Optional[str] = None,
    secret_raw: Optional[str] = None,
) -> Tuple[int, Dict[str, Any]]:
    kind, normalized = normalize_identifier(identifier_raw)
    if secret_raw is not None and not pin_raw and not password_raw:
        trimmed_secret = secret_raw.strip()
        if PIN_RE.match(trimmed_secret):
            pin_raw = trimmed_secret
        else:
            password_raw = secret_raw

    has_pin = bool(pin_raw and pin_raw.strip())
    has_password = bool(password_raw and len(password_raw) > 0)
    if not has_pin and not has_password:
        return 400, {
            "code": "MISSING_CREDENTIAL",
            "detail": "Enter your PIN or password.",
        }

    pin = validate_pin(pin_raw or "", check_strength=False) if has_pin else None
    password = validate_password(password_raw or "") if has_password else None

    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "PIN/password authentication is not configured on this server.",
        }

    identity_snap = (
        db.collection("pinIdentities")
        .document(identity_doc_id(kind, normalized))
        .get()
    )

    if identity_snap.exists:
        identity_data = identity_snap.to_dict() or {}
        target_uid = str(identity_data.get("uid") or "")
        account_ref = db.collection("pinAccounts").document(target_uid)
        account_snap = account_ref.get()
        if not account_snap.exists:
            return 401, {
                "code": "UNKNOWN_ACCOUNT",
                "detail": "No account found for this email or phone number.",
            }
        data = account_snap.to_dict() or {}
        if secret_raw is not None and pin is not None and not data.get("pinHash") and data.get("passwordHash"):
            lock_err = _verify_secret_with_lockout(
                account_ref, data, secret_raw, "passwordHash", "password"
            )
        else:
            lock_err = (
                _verify_secret_with_lockout(account_ref, data, pin, "pinHash", "PIN")
                if pin is not None
                else _verify_secret_with_lockout(
                    account_ref, data, password or "", "passwordHash", "password"
                )
            )
        if lock_err is not None:
            return lock_err

        token_str = _mint_custom_token(fb_auth, target_uid)
        return 200, {
            "token": token_str,
            "uid": target_uid,
            "email": data.get("email"),
            "phoneNumber": data.get("phoneNumber"),
        }

    # Backwards-compatible fallback for legacy phoneAccounts records
    if kind == "phone" and pin is not None:
        doc_id, uid = phone_doc_id_and_uid(normalized)
        doc_ref = db.collection("phoneAccounts").document(doc_id)
        snap = doc_ref.get()
        if snap.exists:
            data = snap.to_dict() or {}
            lock_err = _verify_secret_with_lockout(doc_ref, data, pin, "pinHash", "PIN")
            if lock_err is not None:
                return lock_err
            target_uid = str(data.get("uid") or uid)
            token_str = _mint_custom_token(fb_auth, target_uid)
            return 200, {
                "token": token_str,
                "uid": target_uid,
                "email": data.get("email"),
                "phoneNumber": normalized,
            }

    return 401, {
        "code": "UNKNOWN_ACCOUNT" if kind == "email" else "UNKNOWN_PHONE",
        "detail": (
            "No account found for this email address."
            if kind == "email"
            else "No account found for this phone number."
        ),
    }


def link_pin_account_sync(
    id_token: str,
    email_raw: Optional[str],
    phone_raw: Optional[str],
    pin_raw: Optional[str] = None,
    password_raw: Optional[str] = None,
) -> Tuple[int, Dict[str, Any]]:
    email = normalize_email(email_raw) if email_raw and email_raw.strip() else None
    phone = normalize_phone_number(phone_raw) if phone_raw and phone_raw.strip() else None
    has_pin = bool(pin_raw and pin_raw.strip())
    has_password = bool(password_raw and len(password_raw) > 0)
    if not email and not phone and not has_pin and not has_password:
        return 400, {
            "code": "MISSING_IDENTIFIER",
            "detail": "Provide an email, phone number, PIN, or password to update.",
        }

    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "Account linking is not configured on this server.",
        }

    try:
        decoded = fb_auth.verify_id_token(id_token)
        uid = str(decoded.get("uid") or "")
    except Exception:
        return 401, {
            "code": "INVALID_TOKEN",
            "detail": "Session expired. Please sign in again.",
        }
    if not uid:
        return 401, {"code": "INVALID_TOKEN", "detail": "Invalid session."}

    identities = db.collection("pinIdentities")
    if email:
        existing_email = identities.document(identity_doc_id("email", email)).get()
        if existing_email.exists and (existing_email.to_dict() or {}).get("uid") != uid:
            return 409, {
                "code": "EMAIL_EXISTS",
                "detail": "This email is already linked to another account.",
            }
        try:
            fb_user_by_email = fb_auth.get_user_by_email(email)
            if fb_user_by_email.uid != uid:
                return 409, {
                    "code": "EMAIL_EXISTS",
                    "detail": "This email is already linked to another account.",
                }
        except Exception:
            pass

    if phone:
        existing_phone = identities.document(identity_doc_id("phone", phone)).get()
        if existing_phone.exists and (existing_phone.to_dict() or {}).get("uid") != uid:
            return 409, {
                "code": "PHONE_EXISTS",
                "detail": "This phone number is already linked to another account.",
            }
        legacy_id, _ = phone_doc_id_and_uid(phone)
        legacy_snap = db.collection("phoneAccounts").document(legacy_id).get()
        if legacy_snap.exists and (legacy_snap.to_dict() or {}).get("uid") != uid:
            return 409, {
                "code": "PHONE_EXISTS",
                "detail": "This phone number is already linked to another account.",
            }
        try:
            fb_user_by_phone = fb_auth.get_user_by_phone_number(phone)
            if fb_user_by_phone.uid != uid:
                return 409, {
                    "code": "PHONE_EXISTS",
                    "detail": "This phone number is already linked to another account.",
                }
        except Exception:
            pass

    account_ref = db.collection("pinAccounts").document(uid)
    account_snap = account_ref.get()
    existing_data = account_snap.to_dict() or {} if account_snap.exists else {}

    new_pin_hash: Optional[str] = None
    new_password_hash: Optional[str] = None
    validated_password: Optional[str] = None

    if has_pin:
        validated_pin = validate_pin(pin_raw or "", check_strength=True)
        new_pin_hash = hash_pin(validated_pin)
    if has_password:
        validated_password = validate_password(password_raw or "")
        new_password_hash = hash_pin(validated_password)

    if (
        not new_pin_hash
        and not new_password_hash
        and not existing_data.get("pinHash")
        and not existing_data.get("passwordHash")
    ):
        return 400, {
            "code": "PIN_REQUIRED",
            "detail": "Set a 4–6 digit PIN or a password to enable login with this identifier.",
        }

    fb_user = fb_auth.get_user(uid)
    update_auth_kwargs: Dict[str, Any] = {}
    if email and fb_user.email != email:
        update_auth_kwargs["email"] = email
    if phone and fb_user.phone_number != phone:
        update_auth_kwargs["phone_number"] = phone
    if validated_password and (email or fb_user.email):
        update_auth_kwargs["password"] = validated_password
    if update_auth_kwargs:
        fb_auth.update_user(uid, **update_auth_kwargs)

    now_ms = int(time.time() * 1000)
    final_email = email or existing_data.get("email") or fb_user.email
    final_phone = phone or existing_data.get("phoneNumber") or fb_user.phone_number

    merged_account: Dict[str, Any] = {
        "uid": uid,
        "failedAttempts": int(existing_data.get("failedAttempts") or 0),
        "lockedUntil": int(existing_data.get("lockedUntil") or 0),
        "createdAt": int(existing_data.get("createdAt") or now_ms),
        "updatedAt": now_ms,
    }
    if new_pin_hash or existing_data.get("pinHash"):
        merged_account["pinHash"] = new_pin_hash or existing_data.get("pinHash")
    if new_password_hash or existing_data.get("passwordHash"):
        merged_account["passwordHash"] = new_password_hash or existing_data.get("passwordHash")
    if final_email:
        merged_account["email"] = final_email
    if final_phone:
        merged_account["phoneNumber"] = final_phone
    account_ref.set(merged_account)

    if final_email:
        identities.document(identity_doc_id("email", str(final_email).lower())).set(
            {
                "uid": uid,
                "kind": "email",
                "identifier": str(final_email).lower(),
                "createdAt": now_ms,
            }
        )
    if final_phone:
        identities.document(identity_doc_id("phone", str(final_phone))).set(
            {
                "uid": uid,
                "kind": "phone",
                "identifier": str(final_phone),
                "createdAt": now_ms,
            }
        )

    return 200, {
        "uid": uid,
        "email": final_email,
        "phoneNumber": final_phone,
        "hasPin": bool(merged_account.get("pinHash")),
        "hasPassword": bool(merged_account.get("passwordHash")),
    }


def signup_phone_pin_sync(phone_raw: str, pin_raw: str) -> Tuple[int, Dict[str, Any]]:
    return signup_pin_sync(None, phone_raw, pin_raw)


def login_phone_pin_sync(phone_raw: str, pin_raw: str) -> Tuple[int, Dict[str, Any]]:
    return login_pin_sync(phone_raw, pin_raw)


def login_linked_email_sync(
    email_raw: str,
    password_raw: str,
    firebase_api_key: str,
) -> Tuple[int, Dict[str, Any]]:
    import httpx

    email = normalize_email(email_raw)
    trimmed_secret = (password_raw or "").strip()
    api_key = (firebase_api_key or "").strip()
    if not trimmed_secret or not api_key:
        return 400, {
            "code": "MISSING_CREDENTIAL",
            "detail": "Email, password, and Firebase API key are required.",
        }

    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "Linked-email authentication is not configured on this server.",
        }

    phone_digits = ""
    lookup_snap = db.collection("emailLookups").document(email).get()
    if lookup_snap.exists:
        raw_phone = str((lookup_snap.to_dict() or {}).get("phoneNumber") or "")
        phone_digits = re.sub(r"\D", "", raw_phone)

    if not phone_digits:
        for field in ("linkedEmail", "email"):
            docs = db.collection("users").where(field, "==", email).limit(1).get()
            if docs:
                raw_phone = str((docs[0].to_dict() or {}).get("phoneNumber") or "")
                phone_digits = re.sub(r"\D", "", raw_phone)
                if phone_digits:
                    break

    if not phone_digits:
        return 401, {
            "code": "INVALID_CREDENTIALS",
            "detail": "Invalid email or password.",
        }

    synthetic_email = f"phone_{phone_digits}@phone.pulse.app"
    candidates = (
        [f"pulse_{trimmed_secret}", f"p_{trimmed_secret}"]
        if len(trimmed_secret) < 6
        else [trimmed_secret]
    )

    verify_url = (
        f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={api_key}"
    )
    for candidate in candidates:
        try:
            resp = httpx.post(
                verify_url,
                json={
                    "email": synthetic_email,
                    "password": candidate,
                    "returnSecureToken": True,
                },
                timeout=10.0,
            )
            if resp.status_code == 200:
                local_id = str(resp.json().get("localId") or "")
                if local_id:
                    return 200, {"token": _mint_custom_token(fb_auth, local_id)}
        except Exception:
            continue

    return 401, {
        "code": "INVALID_CREDENTIALS",
        "detail": "Invalid email or password.",
    }


def error_response(status: int, payload: Dict[str, Any]) -> JSONResponse:
    return JSONResponse(status_code=status, content=payload)
