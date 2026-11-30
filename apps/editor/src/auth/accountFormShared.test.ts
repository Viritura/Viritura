import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { AuthApiError } from "./api";
import { reportAuthFieldError } from "./accountFormShared";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => vi.clearAllMocks());

describe("reportAuthFieldError", () => {
  it("routes the first matching field message inline in key order", () => {
    const setFieldError = vi.fn();
    const err = new AuthApiError("Invalid", 400, { code: ["lower"], Code: ["upper"] });

    reportAuthFieldError(err, ["Code", "code"], setFieldError);

    expect(setFieldError).toHaveBeenCalledWith("upper");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("toasts the error message, using the fallback only when the message is empty", () => {
    const setFieldError = vi.fn();

    reportAuthFieldError(new AuthApiError("", 500), ["currentPassword"], setFieldError, "Unlink failed");
    reportAuthFieldError(new Error("Network down"), ["currentPassword"], setFieldError, "Unlink failed");

    expect(setFieldError).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenNthCalledWith(1, "Unlink failed");
    expect(toast.error).toHaveBeenNthCalledWith(2, "Network down");
  });
});
