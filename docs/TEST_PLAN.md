# 🧪 PawPause（萌爪歇）模块测试点文档

本文档记录核心模块的测试矩阵，严格区分**自动化测试**、**浏览器实检（真实生产构建 + 断网）**与**Windows 实机验收**三列。旧版本勾选项不自动沿用，仅基于本轮实测证据勾选。

---

## 一、自动化自测命令清单（本轮基线）

| 检查项 | 执行命令 | 通过标准 | 本轮实测结果 |
| :--- | :--- | :--- | :--- |
| TypeScript 类型检查 | `pnpm typecheck` | 0 errors | ✅ 通过（0 errors） |
| 核心引擎与存储单元测试 | `pnpm test` | 所有 Vitest 用例 100% Pass | ✅ 通过（7 文件 / 28 用例全绿） |
| 前端生产构建 | `pnpm build` | `dist/` 构建成功，无 AI 包引用 | ✅ 通过（含 `petCutoutWorker` 独立产物，无 `@imgly`/`onnxruntime`） |
| Rust 后端编译检查 | `cargo check --locked --manifest-path src-tauri/Cargo.toml` | 0 errors | ✅ 通过（0 errors / 0 warnings） |
| Rust 单元测试 | `cargo test --locked --manifest-path src-tauri/Cargo.toml` | 所有 Rust 用例 100% Pass | ✅ 通过（4/4 用例全绿） |

---

## 二、M1 验收测试矩阵（区分自动化 / 浏览器 / Windows 实机）

### 模块 A：番茄钟状态机、控制器与模式注册（M1）

| 用例 ID | 测试场景 | 自动化 (Vitest) | 浏览器实检 (`1280×720`) | Windows 实机 |
| :--- | :--- | :--- | :--- | :--- |
| `TC-POMO-01` | 初始待机 `25:00` 与 `completedCycles=0` | [x] `pomodoroEngine.test.ts` | [x] 工坊首屏实显 `25:00`、已完成 `0` | [ ] 待 Windows 实机 |
| `TC-POMO-02` | 经典 25/5 精确边界（1439s 专注 / 1440s 预警） | [x] `pomodoroEngine.test.ts` | [x] 极速 5s 在剩余 3s 切预警 | [ ] 待 Windows 实机 |
| `TC-POMO-03` | 归零入场触发 `giant-takeover`，延迟唤醒不补弹过期窗 | [x] `pomodoroEngine.test.ts` | [x] 15s 演示归零准时入场 | [ ] 待 Windows 实机 |
| `TC-POMO-04` | 宽限 4s（演示）/ 5min（正式）与二次霸屏升级文案 | [x] `pomodoroEngine.test.ts`、`sessionController.test.ts` | [x] 点击「再给我 4 秒」退回原位，4s 后二次霸屏显「说好了，这次要歇一会儿」 | [ ] 待 Windows 实机 |
| `TC-POMO-05` | 二次宽限拒绝、宽限中禁止直接完成、模式 2 拒绝 | [x] `pomodoroEngine.test.ts`、`breakModes.test.ts` | [x] 二次霸屏无宽限按钮；设置页模式 2 不可用 | [ ] 待 Windows 实机 |
| `TC-POMO-06` | `HIDE`/`SHOW` 冻结专注、取消休息/宽限、合并显隐不复弹 | [x] `pomodoroEngine.test.ts`、`sessionController.test.ts` | [x] 浏览器 `Ctrl+Alt+H` 隐身与恢复 | [ ] 待 Windows 实机（全局热键） |
| `TC-POMO-07` | 正式局完成计数 +1；极速/试玩不改 25/5 且不加计数；并发完成去重 | [x] `pomodoroEngine.test.ts`、`sessionController.test.ts` | [x] 15s 极速结束后气泡显「演示完成」，原 25/5 保持不变 | [ ] 待 Windows 实机 |

### 模块 B：四只内置分层角色与离线 L1 单图成宠（M1）

| 用例 ID | 测试场景 | 自动化 (Vitest) | 浏览器实检（严格断网） | Windows 实机 |
| :--- | :--- | :--- | :--- | :--- |
| `TC-PET-01` | 四只内置角色分层动画、霸屏轮廓占短边 70%–80% | [x] `petLibrary.test.ts` | [x] 实测橘猫 78.5%/77.5%、大鹅 78.6%、像素柴犬 76.4%、水豚 74.7%，橘猫敲爪/蓄力/宽限睁眼清晰 | [ ] 待 Windows 实机 |
| `TC-PET-02` | 离线纯色去背保留封闭白肚皮、保留透明 PNG Alpha、复杂背景提示原图 | [x] `petCutout.test.ts`（含 EXIF 方向 6、乱序任务丢弃） | [x] 断网导入白底含白肚皮 JPG（白肚皮保留）与透明 PNG（保留原 Alpha），0 外部请求 | [ ] 待 Windows 实机（拖放） |
| `TC-PET-03` | 羽化白边不被裁切、全透明图拦截保存 | [x] `petCutout.test.ts` | [x] 实拍贴纸白边完整无裁切，霸屏占比 73.3% | [ ] 待 Windows 实机 |
| `TC-PET-04` | IndexedDB `paw-pause-v2` 原子持久化、刷新保留、删除回退橘猫、v1 迁移与失败重试 | [x] `petRepository.test.ts`（`fake-indexeddb`） | [x] 导入保存 → 霸屏预览 → 刷新页面仍为自定义贴纸 → 删除后回退橘猫 | [ ] 待 Windows 实机（跨重启双窗共享） |
| `TC-PET-05` | 拦截空文件、>10 MiB、>2400 万像素、伪装后缀文件 | [x] `petLibrary.test.ts`、`petCutout.test.ts` | [x] 文本伪装 `.png` 被文件头校验拦截并提示错误 | [ ] 待 Windows 实机 |

### 模块 C：Tauri 2 双窗口协调器、托盘与安全逃生（M1）

| 用例 ID | 测试场景 | 自动化 (`cargo test` / Vitest) | 浏览器实检 | Windows 实机 |
| :--- | :--- | :--- | :--- | :--- |
| `TC-WIN-01` | 透明无边框非抢焦小窗与独立工坊（`820×580`/`980×680`/`1060×720`） | [x] `tauri.conf.json`、`tauriBridge.test.ts` | [x] 内嵌工坊 820×580 与 1060×720 排版无遮挡 | [ ] 待 Windows 实机（中文输入法不抢焦、透明无黑框） |
| `TC-WIN-02` | 全局老板键 `Ctrl+Alt+H` 按下沿触发、注册失败降级提示 | [x] `window_state.rs` 显隐与计时累计测试 | [x] 浏览器快捷键路径验证 | [ ] 待 Windows 实机（含热键冲突测试） |
| `TC-WIN-03` | 托盘左键开工坊、右键只看霸屏/穿透/紧急结束/退出 | [x] `tray.rs` 编译与 `window_state.rs` 紧急复位测试 | N/A（原生系统托盘） | [ ] 待 Windows 实机 |
| `TC-WIN-04` | 轻点/拖动/双击分流与霸屏后原位回落 | [x] `window_state.rs` 重复放大不覆盖旧位置、失败回滚、看门狗匹配 | [x] 浏览器 `dock_box` 宽限与结束后均精确回归 `(996, 401)` | [ ] 待 Windows 实机（误差 ≤ 2 物理像素） |
| `TC-WIN-05` | 多屏负坐标、左/下任务栏、100%/125%/150% DPI 与拔屏夹紧 | [x] `window_state.rs` 单元测试通过 | N/A（原生多屏） | [ ] 待 Windows 实机 |

---

## 三、后续里程碑（M2–M4，未纳入 M1 验收）

- **M2（`giant-takeover` 完整版与像素级穿透）**：`TC-MODE1-01~04` 完整弹簧物理、玻璃爪印与白雾、连续摸头解锁、温柔档、Win32 像素级命中穿透 — `[ ] M2 待实现`
- **M3（`mischief-grab` 捣蛋模式）**：`TC-MODE2-01~03` 魔性便签、温和抢鼠标、`Esc` 1.5s 安全放手与模式轮换 — `[ ] M3 待实现`
- **M4（免打扰与互动彩蛋）**：`TC-DND-01`、`TC-FUN-01~02` 全屏/会议免打扰、真实击键频率同步、窗口顶边停靠、深夜催睡 — `[ ] M4 待实现`
