export const STORAGE_FULL_MESSAGE =
  "Device storage is full. Remove some offline downloads and try again.";

export class QuotaExceededStorageError extends Error {
  readonly isQuotaError = true;

  constructor(message = STORAGE_FULL_MESSAGE, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "QuotaExceededStorageError";
  }
}

export function isQuotaExceededError(error: unknown): boolean {
  const seen = new Set<object>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const candidate = current as {
      name?: unknown;
      code?: unknown;
      isQuotaError?: unknown;
      inner?: unknown;
      cause?: unknown;
    };
    if (
      candidate.isQuotaError === true ||
      candidate.name === "QuotaExceededStorageError" ||
      candidate.name === "QuotaExceededError" ||
      candidate.name === "QuotaExceeded" ||
      candidate.code === 22 ||
      candidate.code === 1014
    ) {
      return true;
    }
    current = candidate.inner ?? candidate.cause;
  }
  return false;
}

export async function runWithQuotaGuard<T>(
  operation: () => Promise<T>,
  message = STORAGE_FULL_MESSAGE
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isQuotaExceededError(error)) {
      throw new QuotaExceededStorageError(message, error);
    }
    throw error;
  }
}
