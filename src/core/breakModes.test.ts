import { describe, expect, it, vi } from "vitest";
import {
  BreakModeRegistry,
  breakModeRegistry,
  type BreakModePlugin,
} from "./breakModes";

describe("BreakModeRegistry & M1 plugin contract", () => {
  it("exposes giant-takeover as available and mischief-grab as unavailable placeholder", () => {
    const modes = breakModeRegistry.list();
    expect(modes.map((m) => m.id)).toEqual(["giant-takeover", "mischief-grab"]);
    expect(breakModeRegistry.isAvailable("giant-takeover")).toBe(true);
    expect(breakModeRegistry.isAvailable("mischief-grab")).toBe(false);
    expect(breakModeRegistry.resolveAvailable("mischief-grab")).toBe(
      "giant-takeover"
    );
    expect(breakModeRegistry.resolveAvailable("unknown-mode")).toBe(
      "giant-takeover"
    );
  });

  it("giant-takeover plugin returns escalated prompt and intent without side effects", () => {
    const plugin = breakModeRegistry.get("giant-takeover")!;
    const first = plugin.onEnter({
      runId: 1,
      entryId: 1,
      kind: "demo",
      escalated: false,
      remainingSeconds: 5,
    });
    expect(first.promptText.length).toBeGreaterThan(0);
    expect(plugin.onInteract({ type: "pet_tap" })).toEqual({
      type: "pet_smile",
    });
    plugin.onExit("snooze");

    // After exit, interactions are ignored
    expect(plugin.onInteract({ type: "pet_tap" })).toEqual({ type: "none" });

    const escalated = plugin.onEnter({
      runId: 1,
      entryId: 2,
      kind: "demo",
      escalated: true,
      remainingSeconds: 5,
    });
    expect(escalated.promptText).toBe("说好了，这次要歇一会儿");
    plugin.onExit("complete");
  });

  it("supports injecting instrumented plugins for lifecycle verification", () => {
    const onEnter = vi.fn().mockReturnValue({ promptText: "rest" });
    const onTick = vi.fn();
    const onExit = vi.fn();
    const spyPlugin: BreakModePlugin = {
      id: "giant-takeover",
      name: "Spy",
      tagline: "test",
      milestone: "M1",
      availableInCurrentBuild: true,
      prompts: ["rest"],
      escalatedPrompts: ["rest-2"],
      onEnter,
      onTick,
      onInteract: () => ({ type: "none" }),
      onExit,
    };
    const registry = new BreakModeRegistry([spyPlugin]);
    expect(registry.isAvailable("giant-takeover")).toBe(true);
    registry.get("giant-takeover")!.onEnter({
      runId: 1,
      entryId: 1,
      kind: "demo",
      escalated: false,
      remainingSeconds: 5,
    });
    expect(onEnter).toHaveBeenCalledTimes(1);
  });
});
