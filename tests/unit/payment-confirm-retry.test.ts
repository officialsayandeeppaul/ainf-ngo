import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmPaymentWithRetry } from "@/components/portal/PaymentConfirming";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function run(promise: Promise<Response>) {
  // Let the 1.2 s / 2.4 s / 3.6 s back-offs pass instantly.
  return vi.runAllTimersAsync().then(() => promise);
}

describe("confirmPaymentWithRetry", () => {
  it("retries dropped connections and server errors, then returns the answer", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("{}", { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await run(confirmPaymentWithRetry("/api/membership/confirm", { a: 1 }));
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: "POST", body: JSON.stringify({ a: 1 }) });
  });

  it("does not retry a definite answer such as a bad signature", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await run(confirmPaymentWithRetry("/x", {}));
    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after four attempts", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    const outcome = confirmPaymentWithRetry("/x", {}).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await outcome).toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
