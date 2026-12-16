import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type DesktopWindowMode = "compact" | "takeover";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function setDesktopWindowMode(
  mode: DesktopWindowMode
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_window_mode", { mode });
  } catch (err) {
    console.warn("[PawPause] set_window_mode failed:", err);
  }
}

export async function setClickThrough(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_click_through", { enabled });
  } catch (err) {
    console.warn("[PawPause] set_click_through failed:", err);
  }
}

export async function triggerEmergencyHide(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("emergency_hide");
  } catch (err) {
    console.warn("[PawPause] emergency_hide failed:", err);
  }
}

export async function subscribeNativeEvents(handlers: {
  onBossKey?: () => void;
  onEmergencyExitBreak?: () => void;
}): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  const unlisteners: UnlistenFn[] = [];
  if (handlers.onBossKey) {
    unlisteners.push(
      await listen("pawpause://boss-key", () => {
        handlers.onBossKey?.();
      })
    );
  }
  if (handlers.onEmergencyExitBreak) {
    unlisteners.push(
      await listen("pawpause://emergency-exit-break", () => {
        handlers.onEmergencyExitBreak?.();
      })
    );
  }

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
