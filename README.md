# 🐾 PawPause（萌爪歇）

> **专注时极度乖巧，休息时极度霸道** —— 基于 **Tauri 2 (Rust + React + TypeScript + Canvas)** 的番茄钟霸屏互动桌宠。

## ✨ 核心特性（V1 规划）

- **零门槛自定义宠物**：内置 4 只原创动画桌宠（摸鱼橘猫、暴躁大鹅、像素柴犬、佛系水豚），同时支持**直接上传自家宠物照片/表情包**，纯前端一键去背、添加贴纸白边，并自动赋予呼吸、果冻弹跳与霸屏震动动画。
- **番茄钟状态机**：支持自定义专注/蓄力/休息时长（内置极速测试档），覆盖 `专注 → 60s 蓄力预告 → 到点霸屏 → 宽限凝视 → 回归待机` 全流程。
- **两大招牌休息模式（插件化架构）**：
  1. **巨宠霸屏 / 贴脸撒娇**（`giant-takeover`）：到点瞬间弹性膨胀占屏，支持摸头解锁与宽限凝视。
  2. **捣蛋抢鼠标 + 魔性便签**（`mischief-grab`）：贴出搞笑护肝便签并温和拉走鼠标，支持 `Esc` 长按 1.5s 立即释放。
- **防社死安全设计**：内置全局老板键 `Ctrl+Alt+H` 一键隐藏/逃生、系统托盘紧急退出休息。

## 📚 项目文档

- [核心设计方案](docs/DESIGN.md)
- [分阶段实施计划（M1–M5）](docs/EXECUTION_PLAN.md)
- [模块测试点文档](docs/TEST_PLAN.md)

## 🚀 本地开发与测试

### 前置依赖
- Node.js 20+ & `pnpm`
- Rust stable 工具链（`rustc` / `cargo`）
- Windows：WebView2 Runtime（Win10/11 默认自带）

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 启动前端浏览器预览（快速测试状态机、宠物工坊与动画）
pnpm dev

# 启动完整 Tauri 2 桌面应用
pnpm tauri dev

# 代码检查与自动化测试
pnpm typecheck
pnpm test
pnpm build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```
