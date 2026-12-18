import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_SETTINGS, type AppSettings } from "../core/appSettings";
import { BUILTIN_PETS, type PetProfile } from "../core/petLibrary";
import type { MigrationStatus } from "../core/petRepository";
import type { SessionSnapshot } from "../core/protocol";
import type { StudioClient } from "../core/studioClient";
import { stageScheduler } from "../render/stage";
import { ImportPane } from "./studio/ImportPane";
import { LibraryPane } from "./studio/LibraryPane";
import { TimerSettings } from "./studio/TimerSettings";

type StudioTab = "library" | "import" | "settings";

export interface StudioViewProps {
  client: StudioClient;
}

export function StudioView({ client }: StudioViewProps) {
  const [tab, setTab] = useState<StudioTab>("library");
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(() =>
    client.getInitialSnapshot()
  );
  const [studioVisible, setStudioVisible] = useState(true);
  const [profileRevision, setProfileRevision] = useState(1);
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
  }));
  const [activePetId, setActivePetId] = useState<string>(BUILTIN_PETS[0].id);
  const [customPets, setCustomPets] = useState<PetProfile[]>([]);
  const [migrationStatus, setMigrationStatus] =
    useState<MigrationStatus | null>(null);
  const [pendingAction, setPendingAction] = useState(false);
  const [connectionHint, setConnectionHint] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  useEffect(() => {
    let mounted = true;
    const unsubSession = client.subscribeSession((msg) => {
      if (!mounted) return;
      setSnapshot(msg.snapshot);
      setConnectionHint(null);
      if (msg.snapshot.ready) {
        void client.loadProfile().then((profile) => {
          if (!mounted) return;
          setProfileRevision(profile.profileRevision);
          setSettings(profile.settings);
          setActivePetId(profile.activePetId);
          setCustomPets(profile.customPets);
          setMigrationStatus(profile.migrationStatus ?? null);
        });
      }
    });
    const unsubVis = client.subscribeVisibility((visible) => {
      if (!mounted) return;
      setStudioVisible(visible);
      stageScheduler.setGloballyPaused(!visible);
    });

    void client.loadProfile().then((profile) => {
      if (!mounted) return;
      setProfileRevision(profile.profileRevision);
      setSettings(profile.settings);
      setActivePetId(profile.activePetId);
      setCustomPets(profile.customPets);
      setMigrationStatus(profile.migrationStatus ?? null);
    });

    void client.requestState().then((res) => {
      if (!mounted) return;
      if (!res.ok) {
        setConnectionHint(res.message ?? "桌宠暂未响应");
      }
    });

    return () => {
      mounted = false;
      unsubSession();
      unsubVis();
    };
  }, [client]);

  const allPets = useMemo(
    () => [...BUILTIN_PETS, ...customPets],
    [customPets]
  );
  const activePet = useMemo(
    () => allPets.find((p) => p.id === activePetId) ?? BUILTIN_PETS[0],
    [allPets, activePetId]
  );

  const isConnected = Boolean(snapshot?.ready);
  const isRunning = snapshot !== null && snapshot.phase !== "idle";

  const handleRunAction = async (
    action: "start" | "demo" | "preview" | "reset",
    collapseOnSuccess: boolean,
    overrideProfileRevision?: number
  ) => {
    if (pendingAction) return;
    setPendingAction(true);
    setConnectionHint(null);
    try {
      const res = await client.sendAction(action, {
        profileRevision: overrideProfileRevision ?? profileRevision,
        breakModeId: "giant-takeover",
      });
      if (!res.ok) {
        if (res.error === "timeout") {
          setConnectionHint("桌宠暂未响应，正在重新同步状态…");
          void client.requestState();
        } else {
          showToast(res.message ?? "操作未成功");
        }
        return;
      }
      if (collapseOnSuccess) {
        await client.hideStudio();
      }
    } finally {
      setPendingAction(false);
    }
  };

  const handleSelectPet = async (petId: string) => {
    try {
      const profile = await client.selectPet(petId);
      setProfileRevision(profile.profileRevision);
      setActivePetId(profile.activePetId);
      const chosen = allPets.find((p) => p.id === petId);
      if (chosen) showToast(`已切换到「${chosen.name}」`);
    } catch {
      showToast("切换宠物失败，请重试");
    }
  };

  const handleDeleteCustomPet = async (petId: string) => {
    try {
      const profile = await client.deleteCustomPet(petId);
      setProfileRevision(profile.profileRevision);
      setCustomPets(profile.customPets);
      setActivePetId(profile.activePetId);
      showToast("已删除自定义桌宠");
    } catch {
      showToast("删除失败，请重试");
    }
  };

  const handleSaveCustomPet = async (input: {
    name: string;
    catchphrase: string;
    pngBlob: Blob;
    width: number;
    height: number;
    stickerOutline: boolean;
  }): Promise<boolean> => {
    try {
      const { profile, createdPet } = await client.addCustomPet(input);
      setProfileRevision(profile.profileRevision);
      setCustomPets(profile.customPets);
      setActivePetId(profile.activePetId);
      showToast(`已保存并启用「${createdPet.name}」`);
      return true;
    } catch (err) {
      showToast(
        err instanceof Error
          ? `保存失败（${err.message}），原桌宠保持不变`
          : "存储空间不足或保存失败，原桌宠保持不变"
      );
      return false;
    }
  };

  const handleRetryMigration = async () => {
    try {
      const profile = await client.retryMigration();
      setProfileRevision(profile.profileRevision);
      setCustomPets(profile.customPets);
      setActivePetId(profile.activePetId);
      setMigrationStatus(profile.migrationStatus ?? null);
      showToast(
        profile.migrationStatus?.completed
          ? "旧版宠物迁移已完成"
          : "已重试迁移，仍有部分旧图片无法恢复"
      );
    } catch {
      showToast("迁移重试失败");
    }
  };

  const handleChangeScale = async (petScale: number) => {
    const next: AppSettings = { ...settings, petScale };
    setSettings(next);
    try {
      const profile = await client.saveSettings(next);
      setProfileRevision(profile.profileRevision);
      setSettings(profile.settings);
    } catch {
      showToast("保存缩放失败");
    }
  };

  const handleApplySettings = async (next: AppSettings): Promise<boolean> => {
    try {
      const profile = await client.saveSettings(next);
      setProfileRevision(profile.profileRevision);
      setSettings(profile.settings);
      showToast("番茄设置已保存");
      return true;
    } catch {
      showToast("保存设置失败，请重试");
      return false;
    }
  };

  const handleApplyAndStart = async (next: AppSettings): Promise<void> => {
    try {
      const profile = await client.saveSettings(next);
      setProfileRevision(profile.profileRevision);
      setSettings(profile.settings);
      await handleRunAction("start", true, profile.profileRevision);
    } catch {
      showToast("保存或启动失败，已保留当前设置");
    }
  };

  return (
    <div className="studio-root" data-testid="studio-root">
      <header className="studio-topbar">
        <div className="studio-brand">
          <span className="studio-brand-dot" />
          <span>PawPause 萌爪歇</span>
        </div>

        <nav className="studio-nav" aria-label="工坊导航">
          <button
            type="button"
            className={`studio-nav-tab ${tab === "library" ? "is-active" : ""}`}
            onClick={() => setTab("library")}
            data-testid="tab-library"
          >
            我的桌宠
          </button>
          <button
            type="button"
            className={`studio-nav-tab ${tab === "import" ? "is-active" : ""}`}
            onClick={() => setTab("import")}
            data-testid="tab-import"
          >
            导入照片
          </button>
          <button
            type="button"
            className={`studio-nav-tab ${tab === "settings" ? "is-active" : ""}`}
            onClick={() => setTab("settings")}
            data-testid="tab-settings"
          >
            番茄设置
          </button>
        </nav>

        <div className="studio-topbar-right">
          {client.isEmbedded && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void client.hideStudio()}
            >
              <X size={14} />
              <span>收起</span>
            </button>
          )}
        </div>
      </header>

      {!isConnected && (
        <div className="studio-warning-banner">
          <span>{connectionHint ?? "正在连接桌宠…"}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void client.requestState()}
          >
            重新连接
          </button>
        </div>
      )}

      {snapshot && !snapshot.shortcutAvailable && (
        <div className="studio-warning-banner">
          <span>快捷键注册失败，可用托盘隐藏</span>
        </div>
      )}

      {migrationStatus &&
        !migrationStatus.completed &&
        (migrationStatus.failedPets.length > 0 || migrationStatus.lastError) && (
          <div className="studio-warning-banner is-error">
            <span>
              {migrationStatus.lastError ?? "部分旧版宠物数据迁移失败"}
              {migrationStatus.failedPets.length > 0
                ? `（${migrationStatus.failedPets.map((f) => `${f.name}: ${f.reason}`).join("；")}）`
                : ""}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleRetryMigration()}
            >
              重试迁移
            </button>
          </div>
        )}

      <div className="studio-body-scroll">
        {tab === "library" && (
          <LibraryPane
            allPets={allPets}
            activePet={activePet}
            settings={settings}
            snapshot={snapshot}
            studioVisible={studioVisible}
            isConnected={isConnected}
            isRunning={isRunning}
            pendingAction={pendingAction}
            onSelectPet={(id) => void handleSelectPet(id)}
            onDeleteCustomPet={(id) => void handleDeleteCustomPet(id)}
            onChangeScale={(s) => void handleChangeScale(s)}
            onStartFocus={() => void handleRunAction("start", true)}
            onResetSession={() => void handleRunAction("reset", false)}
            onStartDemo={() => void handleRunAction("demo", true)}
            onStartPreview={() => void handleRunAction("preview", true)}
          />
        )}

        {/* Keep ImportPane mounted (hidden via CSS when switching tabs) so in-progress draft survives tab switches & studio hides */}
        <div
          style={{
            display: tab === "import" ? "flex" : "none",
            flexDirection: "column",
            height: "100%",
          }}
        >
          <ImportPane
            studioVisible={studioVisible && tab === "import"}
            onSaveCustomPet={handleSaveCustomPet}
            onReturnLibrary={() => setTab("library")}
          />
        </div>

        {tab === "settings" && (
          <TimerSettings
            settings={settings}
            isConnected={isConnected}
            isRunning={isRunning}
            pendingAction={pendingAction}
            onApplySettings={handleApplySettings}
            onApplyAndStart={handleApplyAndStart}
          />
        )}
      </div>

      {toast && <div className="studio-toast">{toast}</div>}
    </div>
  );
}
