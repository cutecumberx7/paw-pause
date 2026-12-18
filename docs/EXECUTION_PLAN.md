# 📋 PawPause（萌爪歇）分阶段实施计划

本计划按照**单次迭代最优完成量**拆分，每个里程碑（Milestone）都对应一个**独立可运行、可自测、可人工验收的测试点**。每次交付前必须先通过自动化自测与代码检查（TypeScript 类型检查 + Vitest 单元测试 + Vite 构建 + Rust `cargo check --locked` / `cargo test --locked`）及真实运行时画面验收，并如实区分自动化、浏览器实检与 Windows 实机验证状态。

---

## 里程碑总览

| 阶段 | 名称 | 核心交付物 | 预计体量 | 当前状态 |
| :--- | :--- | :--- | :--- | :--- |
| **M1** | 工程底座 + 核心状态机 + 四宠分层渲染 + 离线 L1 导入 | Tauri 2 双窗协调器、纯函数截止时间状态机、4 只分层 Canvas 宠物 + 离线 L1 单图成宠（Worker + IndexedDB v2）、工坊与托盘/热键/看门狗 | ~25 文件 | 🧪 **代码、自动化与浏览器断网实测通过，待 Windows 实机终验** |
| **M2** | 模式 1：巨宠霸屏完整演出 + Windows 像素级穿透 | 完整弹簧物理、玻璃爪印与呼气白雾、连续摸头解锁/温柔档、Win32 像素级点击穿透与完整跨屏适配 | ~8 文件 | ⏳ 待 M1 Windows 实机验收 |
| **M3** | 模式 2：捣蛋抢鼠标 + 插件引擎 | `BreakModePlugin` 轮换与盲盒、魔性便签系统、温和抢鼠标与 `Esc` 1.5s 安全逃生 | ~8 文件 | ⏳ 待 M2 验收 |
| **M4** | 免打扰检测 + 趣味互动彩蛋 | 全屏游戏/会议软件免打扰、真实击键频率同步、活动窗口顶部停靠、深夜催睡提醒 | ~6 文件 | ⏳ 待 M3 验收 |
| **M5** | 融合本机 3 个旧项目 + 打包发布 | 接入 `D:\MyProject` 3 个桌宠玩法为插件、性能压测与 Windows 安装包构建 | 视旧项目而定 | ⏳ 待旧项目接入 |

---

## 各阶段具体实行计划

### M1：工程底座 + 番茄钟状态机 + 四宠分层动画 + 离线 L1 导入（当前阶段）

**实施依据**：按 [`docs/M1_IMPLEMENTATION_PLAN.md`](./M1_IMPLEMENTATION_PLAN.md) 第 8 节 A–F 顺序交付：

1. **核心状态机与模式边界**：
   - `src/core/pomodoroEngine.ts`（纯截止时间推进、`normal`/`demo`/`preview` 隔离、跨段延迟唤醒、时长校验）
   - `src/core/sessionController.ts`、`src/core/protocol.ts`、`src/core/breakModes.ts`（`giant-takeover` 开放预览，`mischief-grab` 注册为 M3 不可用占位）
2. **四只内置分层角色与画面构图**：
   - `src/render/motion.ts`、`src/render/stage.ts`、`src/render/sticker.ts`、`src/render/characters/{orangeCat,chaosGoose,pixelShiba,chillCapybara}.ts`
   - `src/components/{PetCanvas,PetDock,BreakPreview}.tsx`（单 RAF 分级帧率调度、`1280×720` 下四宠及自制贴纸霸屏轮廓占比 73.3%–78.6%）
3. **离线 L1 单图成宠与 IndexedDB 持久化**：
   - `src/core/petCutout.ts`、`src/core/petCutoutWorker.ts`、`src/core/petRepository.ts`（纯离线静态 PNG/JPG 文件头与 EXIF 校验、四邻域去背保白肚皮、羽化白边、空图拦截、IndexedDB `paw-pause-v2` 原子事务与 v1 幂等迁移，已移除 `@imgly/background-removal`）
4. **独立工坊与 Rust 原生协调器**：
   - `src/components/StudioView.tsx` 与 `src/components/studio/{LibraryPane,ImportPane,TimerSettings}.tsx`
   - `src-tauri/src/{window_state,tray,lib}.rs` 及 `src-tauri/tauri.conf.json`（非抢焦隐藏启动、物理工作区定位/还原、看门狗、`show_menu_on_left_click(false)` 与 `dragDropEnabled=false`）

**M1 当前验收状态**：
- **自动化检查**：`pnpm typecheck`、`pnpm test`（28 项）、`pnpm build`、`cargo check --locked`、`cargo test --locked`（4 项）全部通过；
- **浏览器断网实检**：`1280×720` 下完成橘猫 15 秒全程录像与轮廓测量、四宠霸屏占比测量、`820×580`/`1060×720` 工坊布局、断网导入 JPG/透明 PNG/伪装图拦截、刷新持久化与删除回退；
- **Windows 实机验收**：因当前开发环境为 Linux 容器，待在 Windows 10/11 运行 `pnpm tauri dev` 按 `docs/M1_IMPLEMENTATION_PLAN.md` 第 8.2 节逐项复核焦点、穿透、DPI、热键与双窗行为。

---

### M2：模式 1「巨宠霸屏 / 贴脸撒娇」完整演出 + Win32 穿透底座

**具体任务拆解**：
1. 实现完整弹簧物理阻尼曲线与轻震动。
2. 实现玻璃贴脸特效层（半透明肉垫爪印 + 缓慢消散呼气白雾）。
3. 实现温柔档（呼吸引导环）与互动档（连续摸头 5 秒积满爱心解锁）。
4. Rust 侧完善 Windows 像素级鼠标悬停穿透切换与完整跨屏适配。

---

### M3：模式 2「捣蛋抢鼠标 + 魔性便签」+ 模式盲盒轮换

**具体任务拆解**：
1. 实现魔性便签系统与自定义文案。
2. 实现温和抢鼠标引导（速度上限与防锁死）。
3. 实现长按 `Esc` 1.5 秒、老板键、托盘三重逃生。
4. 开放模式 2 及盲盒轮换入口。

---

### M4：智能免打扰 + 趣味互动彩蛋

**具体任务拆解**：
1. 全屏与会议软件白名单免打扰。
2. 真实击键频率同步（不记录键值）。
3. 活动窗口标题栏停靠与深夜催睡彩蛋。

---

### M5：整合本机 3 个旧项目 + Windows 安装包发布

**具体任务拆解**：
1. 提炼本机 3 个桌宠玩法为标准 `BreakModePlugin`。
2. 内存/CPU 压测优化与 Windows 安装包构建。
