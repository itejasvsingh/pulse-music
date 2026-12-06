import assert from "node:assert/strict";
import test from "node:test";
import {
  isQuotaExceededError,
  QuotaExceededStorageError,
  runWithQuotaGuard,
  STORAGE_FULL_MESSAGE,
} from "./offline-quota.ts";

test("isQuotaExceededError detects DOMException, Safari code 22, and nested causes", () => {
  const quotaErr = Object.assign(new Error("Quota exceeded"), {
    name: "QuotaExceededError",
  });
  assert.equal(isQuotaExceededError(quotaErr), true);

  const safariCode22 = { code: 22 };
  assert.equal(isQuotaExceededError(safariCode22), true);

  const wrappedDexie = {
    name: "AbortError",
    inner: { name: "QuotaExceededError" },
  };
  assert.equal(isQuotaExceededError(wrappedDexie), true);

  assert.equal(isQuotaExceededError(new Error("Network error")), false);
});

test("runWithQuotaGuard converts QuotaExceededError into QuotaExceededStorageError", async () => {
  await assert.rejects(
    () =>
      runWithQuotaGuard(async () => {
        throw Object.assign(new Error("Disk full"), {
          name: "QuotaExceededError",
        });
      }),
    (err: unknown) => {
      assert.ok(err instanceof QuotaExceededStorageError);
      assert.equal(err.isQuotaError, true);
      assert.equal(err.message, STORAGE_FULL_MESSAGE);
      return true;
    }
  );
});

test("runWithQuotaGuard rethrows non-quota errors unchanged", async () => {
  const original = new Error("Unexpected failure");
  await assert.rejects(
    () =>
      runWithQuotaGuard(async () => {
        throw original;
      }),
    (err: unknown) => err === original
  );
});
