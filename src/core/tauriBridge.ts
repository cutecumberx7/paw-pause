import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { BreakModeId } from "./pomodoroEngine";

export type DesktopWindowMode = "compact" | "takeover";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function openStudioWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("open_studio_window");
  } catch (err) {
    console.warn("[PawPause] open_studio_window failed:", err);
  }
}

export async function startWindowDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch (err) {
    console.warn("[PawPause] startDragging failed:", err);
  }
}

export async function notifyStateSync(reason: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("notify_state_sync", { reason });
  } catch (err) {
    console.warn("[PawPause] notify_state_sync failed:", err);
  }
}

export async function requestBreakPreview(modeId?: BreakModeId): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("request_break_preview", { modeId: modeId ?? null });
  } catch (err) {
    console.warn("[PawPause] request_break_preview failed:", err);
  }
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
  onStateSync?: (reason: string) => void;
  onTriggerBreakPreview?: (modeId: string) => void;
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
  if (handlers.onStateSync) {
    unlisteners.push(
      await listen<string>("pawpause://state-sync", (event) => {
        handlers.onStateSync?.(event.payload);
      })
    );
  }
  if (handlers.onTriggerBreakPreview) {
    unlisteners.push(
      await listen<string>("pawpause://trigger-break-preview", (event) => {
        handlers.onTriggerBreakPreview?.(event.payload || "");
      })
    );
  }

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
