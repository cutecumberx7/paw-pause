import type { AppSettings } from "./appSettings";
import type { PetProfile } from "./petLibrary";
import {
  sharedPetRepository,
  type MigrationStatus,
  type PetRepository,
} from "./petRepository";
import type { BreakModeId } from "./pomodoroEngine";
import type {
  ProfileChangedKey,
  SessionAction,
  SessionCommandResult,
  SessionRequest,
  SessionSnapshot,
  SessionStateMessage,
} from "./protocol";
import type { SessionController } from "./sessionController";
import {
  emitProfileChanged,
  hideStudioWindow,
  sendSessionRequest,
  subscribeStudioWindowEvents,
} from "./tauriBridge";

export interface StudioProfileData {
  profileRevision: number;
  settings: AppSettings;
  activePetId: string;
  customPets: PetProfile[];
  migrationStatus?: MigrationStatus;
}

export interface AddCustomPetInput {
  id?: string;
  name: string;
  catchphrase: string;
  pngBlob: Blob;
  width: number;
  height: number;
  stickerOutline: boolean;
  accentColor?: string;
}

export interface StudioClient {
  readonly isEmbedded: boolean;
  getInitialSnapshot(): SessionSnapshot | null;
  subscribeSession(
    listener: (msg: SessionStateMessage) => void
  ): () => void;
  subscribeVisibility(
    listener: (visible: boolean) => void
  ): () => void;
  requestState(): Promise<SessionCommandResult>;
  sendAction(
    action: Exclude<SessionAction, "getState">,
    options?: { profileRevision?: number; breakModeId?: BreakModeId }
  ): Promise<SessionCommandResult>;
  loadProfile(): Promise<StudioProfileData>;
  retryMigration(): Promise<StudioProfileData>;
  saveSettings(settings: AppSettings): Promise<StudioProfileData>;
  selectPet(petId: string): Promise<StudioProfileData>;
  addCustomPet(
    pet: AddCustomPetInput
  ): Promise<{ profile: StudioProfileData; createdPet: PetProfile }>;
  deleteCustomPet(petId: string): Promise<StudioProfileData>;
  hideStudio(): Promise<void>;
  dispose(): void;
}

let reqCounter = 1;
function nextRequestId(prefix: string): string {
  reqCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${reqCounter}`;
}

export function createEmbeddedStudioClient(options: {
  controller: SessionController;
  repository?: PetRepository;
  onProfileCommitted: (
    profile: StudioProfileData,
    changedKeys: ProfileChangedKey[]
  ) => void;
  onHideStudio: () => void;
}): StudioClient {
  const repo = options.repository ?? sharedPetRepository;
  const listeners = new Set<(msg: SessionStateMessage) => void>();
  const unsubController = options.controller.subscribe(() => {
    const snap = options.controller.getSnapshot();
    const msg: SessionStateMessage = {
      runtimeId: snap.runtimeId,
      revision: snap.revision,
      profileRevision: snap.profileRevision,
      snapshot: snap,
    };
    for (const l of listeners) l(msg);
  });

  return {
    isEmbedded: true,
    getInitialSnapshot() {
      return options.controller.getSnapshot();
    },
    subscribeSession(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeVisibility() {
      return () => {};
    },
    async requestState() {
      const reply = await options.controller.handleRequest({
        requestId: nextRequestId("emb-get"),
        action: "getState",
      });
      for (const l of listeners) l(reply);
      return reply.result ?? { ok: true };
    },
    async sendAction(action, opts) {
      const reply = await options.controller.handleRequest({
        requestId: nextRequestId(`emb-${action}`),
        action,
        profileRevision: opts?.profileRevision,
        breakModeId: opts?.breakModeId,
      });
      for (const l of listeners) l(reply);
      return reply.result ?? { ok: true };
    },
    loadProfile: () => repo.loadProfile(),
    async retryMigration() {
      const profile = await repo.retryFailedMigration();
      options.onProfileCommitted(profile, ["customPets"]);
      return profile;
    },
    async saveSettings(settings) {
      const profile = await repo.saveSettings(settings);
      options.onProfileCommitted(profile, ["settings"]);
      return profile;
    },
    async selectPet(petId) {
      const profile = await repo.selectActivePet(petId);
      options.onProfileCommitted(profile, ["activePetId"]);
      return profile;
    },
    async addCustomPet(pet) {
      const res = await repo.addCustomPet(pet);
      options.onProfileCommitted(res.profile, ["customPets", "activePetId"]);
      return res;
    },
    async deleteCustomPet(petId) {
      const profile = await repo.deleteCustomPet(petId);
      options.onProfileCommitted(profile, ["customPets", "activePetId"]);
      return profile;
    },
    async hideStudio() {
      options.onHideStudio();
    },
    dispose() {
      unsubController();
      listeners.clear();
    },
  };
}

export function createTauriStudioClient(
  repository: PetRepository = sharedPetRepository
): StudioClient {
  const sessionListeners = new Set<(msg: SessionStateMessage) => void>();
  const visibilityListeners = new Set<(visible: boolean) => void>();
  const pendingReplies = new Map<
    string,
    {
      resolve: (res: SessionCommandResult) => void;
      timer: number;
    }
  >();

  let currentRuntimeId: string | null = null;
  let lastRevision = 0;
  let lastSnapshot: SessionSnapshot | null = null;

  const unsubEvents = subscribeStudioWindowEvents({
    onSessionState: (msg) => {
      if (currentRuntimeId !== null && msg.runtimeId !== currentRuntimeId) {
        lastRevision = 0;
      }
      currentRuntimeId = msg.runtimeId;

      if (msg.replyTo && pendingReplies.has(msg.replyTo)) {
        const entry = pendingReplies.get(msg.replyTo)!;
        window.clearTimeout(entry.timer);
        pendingReplies.delete(msg.replyTo);
        entry.resolve(msg.result ?? { ok: true });
      }

      if (msg.revision < lastRevision && !msg.replyTo) {
        return;
      }
      lastRevision = Math.max(lastRevision, msg.revision);
      lastSnapshot = msg.snapshot;
      for (const listener of sessionListeners) {
        listener(msg);
      }
    },
    onStudioVisibility: (msg) => {
      for (const listener of visibilityListeners) {
        listener(msg.studioVisible);
      }
      if (msg.studioVisible) {
        void sendAndAwait({
          requestId: nextRequestId("vis-get"),
          action: "getState",
        });
      }
    },
  });

  const sendAndAwait = (
    req: SessionRequest,
    timeoutMs = 2000
  ): Promise<SessionCommandResult> => {
    return new Promise<SessionCommandResult>((resolve) => {
      const timer = window.setTimeout(() => {
        pendingReplies.delete(req.requestId);
        resolve({
          ok: false,
          error: "timeout",
          message: "桌宠暂未响应",
        });
      }, timeoutMs);
      pendingReplies.set(req.requestId, { resolve, timer });
      void sendSessionRequest(req).then((res) => {
        if (!res.ok) {
          const pending = pendingReplies.get(req.requestId);
          if (pending) {
            window.clearTimeout(pending.timer);
            pendingReplies.delete(req.requestId);
            resolve({
              ok: false,
              error: "window_error",
              message: res.error,
            });
          }
        }
      });
    });
  };

  return {
    isEmbedded: false,
    getInitialSnapshot() {
      return lastSnapshot;
    },
    subscribeSession(listener) {
      sessionListeners.add(listener);
      return () => {
        sessionListeners.delete(listener);
      };
    },
    subscribeVisibility(listener) {
      visibilityListeners.add(listener);
      return () => {
        visibilityListeners.delete(listener);
      };
    },
    requestState() {
      return sendAndAwait({
        requestId: nextRequestId("ipc-get"),
        action: "getState",
      });
    },
    sendAction(action, opts) {
      return sendAndAwait({
        requestId: nextRequestId(`ipc-${action}`),
        action,
        profileRevision: opts?.profileRevision,
        breakModeId: opts?.breakModeId,
      });
    },
    loadProfile: () => repository.loadProfile(),
    async retryMigration() {
      const profile = await repository.retryFailedMigration();
      await emitProfileChanged({
        profileRevision: profile.profileRevision,
        changedKeys: ["customPets"],
      });
      return profile;
    },
    async saveSettings(settings) {
      const profile = await repository.saveSettings(settings);
      await emitProfileChanged({
        profileRevision: profile.profileRevision,
        changedKeys: ["settings"],
      });
      return profile;
    },
    async selectPet(petId) {
      const profile = await repository.selectActivePet(petId);
      await emitProfileChanged({
        profileRevision: profile.profileRevision,
        changedKeys: ["activePetId"],
      });
      return profile;
    },
    async addCustomPet(pet) {
      const res = await repository.addCustomPet(pet);
      await emitProfileChanged({
        profileRevision: res.profile.profileRevision,
        changedKeys: ["customPets", "activePetId"],
      });
      return res;
    },
    async deleteCustomPet(petId) {
      const profile = await repository.deleteCustomPet(petId);
      await emitProfileChanged({
        profileRevision: profile.profileRevision,
        changedKeys: ["customPets", "activePetId"],
      });
      return profile;
    },
    async hideStudio() {
      await hideStudioWindow();
    },
    dispose() {
      unsubEvents();
      for (const entry of pendingReplies.values()) {
        window.clearTimeout(entry.timer);
      }
      pendingReplies.clear();
      sessionListeners.clear();
      visibilityListeners.clear();
    },
  };
}
