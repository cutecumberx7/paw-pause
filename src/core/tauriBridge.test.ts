import { describe, expect, it, vi } from "vitest";
import { createSafeEventSubscription } from "./tauriBridge";

describe("tauriBridge safe async event subscription", () => {
  it("immediately unsubscribes and ignores late events if cleanup runs before listen resolves", async () => {
    const handler = vi.fn();
    const unlisten = vi.fn();
    const captured: Array<(payload: string) => void> = [];
    let resolveListen!: (fn: () => void) => void;

    const cleanup = createSafeEventSubscription<string>(
      (cb) => {
        captured.push(cb);
        return new Promise((resolve) => {
          resolveListen = resolve;
        });
      },
      handler
    );

    // Component unmounts before async listen() resolves
    cleanup();
    resolveListen(unlisten);
    await Promise.resolve();

    expect(unlisten).toHaveBeenCalledTimes(1);
    // Even if a stray event fires, handler is not called
    captured[0]?.("late-event");
    expect(handler).not.toHaveBeenCalled();
  });
});
