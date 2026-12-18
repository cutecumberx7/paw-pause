import type { BreakModeId, PomodoroSnapshot } from "./pomodoroEngine";

export type DesktopWindowMode = "compact" | "takeover";

export interface PhysicalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShellState {
  shellRevision: number;
  visible: boolean;
  mode: DesktopWindowMode;
  clickThrough: boolean;
  reason: string;
  runId: number;
  entryId: number;
  shortcutAvailable: boolean;
  nowMs: number;
  hiddenTotalMs: number;
  hiddenSinceMs: number | null;
  lastHideRevision: number;
  cancelRevision: number;
  scaleFactor: number;
  workArea: PhysicalRect | null;
  compactRect: PhysicalRect | null;
  takeoverOrigin: { x: number; y: number } | null;
}

export interface WindowModeRequest {
  runId: number;
  entryId: number;
  expectedShellRevision: number;
  mode: DesktopWindowMode;
  remainingMs: number;
  anchorLogicalX?: number;
  anchorLogicalY?: number;
}

export type SessionAction = "getState" | "start" | "demo" | "preview" | "reset";

export interface SessionRequest {
  requestId: string;
  action: SessionAction;
  profileRevision?: number;
  breakModeId?: BreakModeId;
}

export type SessionErrorCode =
  | "busy"
  | "mode_unavailable"
  | "profile_error"
  | "not_ready"
  | "invalid_phase"
  | "snooze_exhausted"
  | "window_error"
  | "timeout";

export interface SessionCommandResult {
  ok: boolean;
  error?: SessionErrorCode;
  message?: string;
}

export interface SessionSnapshot extends PomodoroSnapshot {
  runtimeId: string;
  revision: number;
  profileRevision: number;
  ready: boolean;
  windowMode: DesktopWindowMode;
  takeoverReady: boolean;
  takeoverDegraded: boolean;
  takeoverOrigin: { x: number; y: number } | null;
  activePrompt: string;
  shortcutAvailable: boolean;
  clickThrough: boolean;
  visible: boolean;
  lockedPetId: string | null;
}

export interface SessionStateMessage {
  runtimeId: string;
  revision: number;
  profileRevision: number;
  replyTo?: string;
  result?: SessionCommandResult;
  snapshot: SessionSnapshot;
}

export type ProfileChangedKey = "settings" | "activePetId" | "customPets";

export interface ProfileChangedMessage {
  profileRevision: number;
  changedKeys: ProfileChangedKey[];
}

export interface StudioVisibilityMessage {
  studioVisible: boolean;
}

export type BridgeResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; code?: string };

export const NATIVE_EVENTS = {
  SESSION_REQUEST: "pawpause://session-request",
  SESSION_STATE: "pawpause://session-state",
  PROFILE_CHANGED: "pawpause://profile-changed",
  SHELL_STATE: "pawpause://shell-state",
  STUDIO_VISIBILITY: "pawpause://studio-visibility",
} as const;
