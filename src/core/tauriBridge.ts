import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  NATIVE_EVENTS,
  type BridgeResult,
  type ProfileChangedMessage,
  type SessionRequest,
  type SessionStateMessage,
  type ShellState,
  type StudioVisibilityMessage,
  type WindowModeRequest,
} from "./protocol";
import {
  createBrowserShellBridge,
  type SessionWindowBridge,
} from "./sessionController";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function safeInvoke<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<BridgeResult<T>> {
  try {
    const value = await invoke<T>(command, args);
    return { ok: true, value };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = message.includes("stale_revision")
      ? "stale_revision"
      : undefined;
    return { ok: false, error: message, code };
  }
}

export function createDesktopSessionBridge(): SessionWindowBridge {
  if (!isTauriRuntime()) {
    return createBrowserShellBridge();
  }

  return {
    getShellState() {
      return safeInvoke<ShellState>("get_shell_state");
    },
    setWindowMode(request: WindowModeRequest) {
      return safeInvoke<ShellState>("set_window_mode", { request });
    },
    setVisibility(visible: boolean, reason = "toggle") {
      return safeInvoke<ShellState>("set_visibility", { visible, reason });
    },
    setClickThrough(enabled: boolean) {
      return safeInvoke<ShellState>("set_click_through", { enabled });
    },
    hideStudioWindow() {
      return safeInvoke<void>("hide_studio_window");
    },
    async emitSessionState(message: SessionStateMessage) {
      try {
        await emit(NATIVE_EVENTS.SESSION_STATE, message);
        return { ok: true, value: undefined };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}

export async function openStudioWindow(): Promise<BridgeResult<void>> {
  if (!isTauriRuntime()) return { ok: true, value: undefined };
  return safeInvoke<void>("open_studio_window");
}

export async function hideStudioWindow(): Promise<BridgeResult<void>> {
  if (!isTauriRuntime()) return { ok: true, value: undefined };
  return safeInvoke<void>("hide_studio_window");
}

export async function revealMainWindowAfterFirstFrame(): Promise<
  BridgeResult<ShellState | null>
> {
  if (!isTauriRuntime()) return { ok: true, value: null };
  return safeInvoke<ShellState>("reveal_main_window");
}

export async function startWindowDragging(): Promise<BridgeResult<void>> {
  if (!isTauriRuntime()) return { ok: true, value: undefined };
  try {
    await getCurrentWindow().startDragging();
    return { ok: true, value: undefined };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function sendSessionRequest(
  request: SessionRequest
): Promise<BridgeResult<void>> {
  if (!isTauriRuntime()) return { ok: true, value: undefined };
  try {
    await emit(NATIVE_EVENTS.SESSION_REQUEST, request);
    return { ok: true, value: undefined };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function emitProfileChanged(
  message: ProfileChangedMessage
): Promise<BridgeResult<void>> {
  if (!isTauriRuntime()) return { ok: true, value: undefined };
  try {
    await emit(NATIVE_EVENTS.PROFILE_CHANGED, message);
    return { ok: true, value: undefined };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Safely subscribes to an async Tauri event and automatically unsubscribes if
 * cleanup runs before the Promise resolves (Section 4.1 & 8.1).
 */
export function createSafeEventSubscription<T>(
  register: (handler: (payload: T) => void) => Promise<UnlistenFn>,
  handler: (payload: T) => void
): () => void {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;

  void register((payload) => {
    if (!disposed) {
      handler(payload);
    }
  }).then((fn) => {
    if (disposed) {
      fn();
    } else {
      unlisten = fn;
    }
  });

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

export function subscribeMainWindowEvents(handlers: {
  onSessionRequest?: (req: SessionRequest) => void;
  onProfileChanged?: (msg: ProfileChangedMessage) => void;
  onShellState?: (shell: ShellState) => void;
  onWindowMoved?: (pos: { x: number; y: number }) => void;
}): () => void {
  if (!isTauriRuntime()) return () => {};
  const cleanups: Array<() => void> = [];

  if (handlers.onSessionRequest) {
    const fn = handlers.onSessionRequest;
    cleanups.push(
      createSafeEventSubscription<SessionRequest>(
        (cb) =>
          listen<SessionRequest>(NATIVE_EVENTS.SESSION_REQUEST, (e) =>
            cb(e.payload)
          ),
        fn
      )
    );
  }

  if (handlers.onProfileChanged) {
    const fn = handlers.onProfileChanged;
    cleanups.push(
      createSafeEventSubscription<ProfileChangedMessage>(
        (cb) =>
          listen<ProfileChangedMessage>(NATIVE_EVENTS.PROFILE_CHANGED, (e) =>
            cb(e.payload)
          ),
        fn
      )
    );
  }

  if (handlers.onShellState) {
    const fn = handlers.onShellState;
    cleanups.push(
      createSafeEventSubscription<ShellState>(
        (cb) =>
          listen<ShellState>(NATIVE_EVENTS.SHELL_STATE, (e) => cb(e.payload)),
        fn
      )
    );
  }

  if (handlers.onWindowMoved) {
    const fn = handlers.onWindowMoved;
    cleanups.push(
      createSafeEventSubscription<{ x: number; y: number }>(
        (cb) =>
          getCurrentWindow().onMoved(({ payload }) =>
            cb({ x: payload.x, y: payload.y })
          ),
        fn
      )
    );
  }

  return () => {
    for (const c of cleanups) {
      c();
    }
  };
}

export function subscribeStudioWindowEvents(handlers: {
  onSessionState?: (msg: SessionStateMessage) => void;
  onStudioVisibility?: (msg: StudioVisibilityMessage) => void;
}): () => void {
  if (!isTauriRuntime()) return () => {};
  const cleanups: Array<() => void> = [];

  if (handlers.onSessionState) {
    const fn = handlers.onSessionState;
    cleanups.push(
      createSafeEventSubscription<SessionStateMessage>(
        (cb) =>
          listen<SessionStateMessage>(NATIVE_EVENTS.SESSION_STATE, (e) =>
            cb(e.payload)
          ),
        fn
      )
    );
  }

  if (handlers.onStudioVisibility) {
    const fn = handlers.onStudioVisibility;
    cleanups.push(
      createSafeEventSubscription<StudioVisibilityMessage>(
        (cb) =>
          listen<StudioVisibilityMessage>(
            NATIVE_EVENTS.STUDIO_VISIBILITY,
            (e) => cb(e.payload)
          ),
        fn
      )
    );
  }

  return () => {
    for (const c of cleanups) {
      c();
    }
  };
}
