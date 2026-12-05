import hashlib
import os
import re
import time
from typing import Any, Dict, Optional, Tuple

import bcrypt
from fastapi import HTTPException
from fastapi.responses import JSONResponse

PHONE_E164_RE = re.compile(r"^\+[1-9]\d{6,14}$")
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


def signup_phone_pin_sync(phone_raw: str, pin_raw: str) -> Tuple[int, Dict[str, Any]]:
    phone = normalize_phone_number(phone_raw)
    pin = validate_pin(pin_raw, check_strength=True)
    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "Phone + PIN authentication is not configured on this server.",
        }

    doc_id, uid = phone_doc_id_and_uid(phone)
    doc_ref = db.collection("phoneAccounts").document(doc_id)
    snap = doc_ref.get()
    if snap.exists:
        return 409, {
            "code": "PHONE_EXISTS",
            "detail": "An account with this phone number already exists.",
        }

    try:
        fb_auth.get_user(uid)
    except Exception:
        fb_auth.create_user(uid=uid, phone_number=phone)

    pin_hash = hash_pin(pin)
    doc_ref.set(
        {
            "phoneNumber": phone,
            "pinHash": pin_hash,
            "uid": uid,
            "failedAttempts": 0,
            "lockedUntil": 0,
            "createdAt": int(time.time() * 1000),
        }
    )

    custom_token = fb_auth.create_custom_token(uid)
    token_str = (
        custom_token.decode("utf-8")
        if isinstance(custom_token, bytes)
        else str(custom_token)
    )
    return 200, {"token": token_str, "uid": uid, "phoneNumber": phone}


def login_phone_pin_sync(phone_raw: str, pin_raw: str) -> Tuple[int, Dict[str, Any]]:
    phone = normalize_phone_number(phone_raw)
    pin = validate_pin(pin_raw, check_strength=False)
    fb_auth, db = _get_firebase_clients()
    if fb_auth is None or db is None:
        return 501, {
            "code": "PHONE_AUTH_UNCONFIGURED",
            "detail": "Phone + PIN authentication is not configured on this server.",
        }

    doc_id, uid = phone_doc_id_and_uid(phone)
    doc_ref = db.collection("phoneAccounts").document(doc_id)
    snap = doc_ref.get()
    if not snap.exists:
        return 401, {
            "code": "UNKNOWN_PHONE",
            "detail": "No account found for this phone number.",
        }

    data = snap.to_dict() or {}
    now_ms = int(time.time() * 1000)
    locked_until = int(data.get("lockedUntil") or 0)
    if locked_until > now_ms:
        mins_left = max(1, (locked_until - now_ms + 59_999) // 60_000)
        return 429, {
            "code": "LOCKED_OUT",
            "detail": f"Too many wrong PIN attempts. Try again in {mins_left} minute(s).",
        }

    if not verify_pin(pin, str(data.get("pinHash") or "")):
        failed = int(data.get("failedAttempts") or 0) + 1
        update_fields: Dict[str, Any] = {"failedAttempts": failed}
        if failed >= MAX_FAILED_ATTEMPTS:
            update_fields["lockedUntil"] = now_ms + LOCKOUT_MS
            doc_ref.update(update_fields)
            return 429, {
                "code": "LOCKED_OUT",
                "detail": "Too many wrong PIN attempts. Account locked for 15 minutes.",
            }
        doc_ref.update(update_fields)
        return 401, {
            "code": "WRONG_PIN",
            "detail": f"Incorrect PIN ({MAX_FAILED_ATTEMPTS - failed} attempt(s) remaining).",
        }

    if data.get("failedAttempts") or data.get("lockedUntil"):
        doc_ref.update({"failedAttempts": 0, "lockedUntil": 0})

    target_uid = str(data.get("uid") or uid)
    custom_token = fb_auth.create_custom_token(target_uid)
    token_str = (
        custom_token.decode("utf-8")
        if isinstance(custom_token, bytes)
        else str(custom_token)
    )
    return 200, {"token": token_str, "uid": target_uid, "phoneNumber": phone}


def error_response(status: int, payload: Dict[str, Any]) -> JSONResponse:
    return JSONResponse(status_code=status, content=payload)
