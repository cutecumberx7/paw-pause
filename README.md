# 🐾 PawPause（萌爪歇）

> **专注时极度乖巧，休息时极度霸道** —— 基于 **Tauri 2 (Rust + React 19 + TypeScript + Canvas 2D)** 的番茄钟霸屏互动桌宠。

## ✨ M1 当前已交付能力

- **四只分层原创 Canvas 桌宠**：摸鱼橘猫、暴躁大鹅、像素柴犬（32×32 整数像素网格）、佛系水豚。均支持待机、专注局部动作（敲爪/点喙/点头）、最后 3 秒蓄力预警、全工作区 70%–80% 霸屏扑近与撒娇，以及原位 1.4 倍睁眼宽限凝视。
- **离线 L1 单图成宠**：纯离线本地处理静态 PNG/JPG（文件头与 EXIF 方向校验、2400 万像素上限保护、边缘连通纯色去背且保留封闭白肚皮、保留透明 PNG 原 Alpha、可切换羽化白边、Web Worker 后台像素计算），单份 PNG Blob 原子写入 IndexedDB (`paw-pause-v2`)，支持从 v1 `localStorage` 幂等迁移与失败重试。
- **统一番茄钟状态机与双窗口协议**：六态截止时间驱动（`idle` / `focus` / `warn` / `break` / `snooze` / `stealth_pause`），严格区分正式专注、15 秒「极速体验」与 5 秒「只看霸屏」，独立 `studio` 工坊窗口与 `main` 桌角主窗仅通过版本化消息与快照同步。当前仅开放 `giant-takeover` 预览，`mischief-grab` 注册为 M3 不可用占位。
- **原生窗口底座与安全逃生**：透明无边框非抢焦小窗、物理工作区定位与还原、系统托盘（左键直达工坊，右键含「只看霸屏」「显示/隐藏」「桌宠穿透」「紧急结束休息」「退出」）、全局老板键 `Ctrl+Alt+H` 按下沿触发及一次性入场看门狗兜底。

## 📚 项目文档

- [核心设计方案](docs/DESIGN.md)
- [第一阶段代码实现方案（M1）](docs/M1_IMPLEMENTATION_PLAN.md)
- [分阶段实施计划（M1–M5）](docs/EXECUTION_PLAN.md)
- [模块测试点文档](docs/TEST_PLAN.md)

## 🚀 本地开发与验收

### 前置依赖
- Node.js 20+ & `pnpm`
- Rust stable 工具链（`rustc` / `cargo`）
- Windows：WebView2 Runtime（Win10/11 默认自带）

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 启动浏览器预览（使用同一套运行时与内嵌工坊，便于核对动画与 L1 导入）
pnpm dev

# 启动完整 Tauri 2 桌面应用（Windows 实机验收）
pnpm tauri dev

# 五项自动化基线检查
pnpm typecheck
pnpm test
pnpm build
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
```
