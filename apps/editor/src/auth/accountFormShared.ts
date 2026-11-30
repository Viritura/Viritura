import type { CSSProperties } from "react";
import { toast } from "sonner";
import { AuthApiError } from "./api";

/**
 * Shared style + error helpers for the inline forms inside `AccountDetails.tsx` and its
 * row siblings (password / email / delete / two-factor / provider unlink). Kept as a `.ts`
 * (no components) so each row file can import freely without tripping
 * `react-refresh/only-export-components`.
 */

export const PASSWORD_FORM_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 6,
  marginTop: 4,
};

export const PASSWORD_FORM_ACTIONS_STYLE: CSSProperties = {
  display: "flex",
  gap: 12,
  alignItems: "center",
  marginTop: 2,
};

export function unpackAuthError(err: unknown): {
  readonly fieldErrors: Readonly<Record<string, readonly string[]>>;
  readonly message: string;
} {
  if (err instanceof AuthApiError) {
    return { fieldErrors: err.fieldErrors ?? {}, message: err.message };
  }
  return { fieldErrors: {}, message: err instanceof Error ? err.message : "Request failed." };
}

/**
 * Routes a single-field form failure: the first server message for `fieldKeys` (checked in
 * order) goes inline via `setFieldError`; anything else is toasted, using `fallbackMessage`
 * when the error carries no message of its own.
 */
export function reportAuthFieldError(
  err: unknown,
  fieldKeys: readonly string[],
  setFieldError: (message: string) => void,
  fallbackMessage?: string,
): void {
  const { fieldErrors, message } = unpackAuthError(err);
  const fieldError = fieldKeys.reduce<string | undefined>((found, key) => found ?? fieldErrors[key]?.[0], undefined);
  if (fieldError) {
    setFieldError(fieldError);
  } else {
    toast.error(fallbackMessage === undefined ? message : message || fallbackMessage);
  }
}
