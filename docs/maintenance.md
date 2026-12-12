# 维护与排错

源码开发需要 Windows 和 Node.js 24+，不需要 npm 依赖。以下命令在仓库根目录运行；发布包可把 `node` 换成 `tools\node\node.exe`。

```powershell
$env:CODEX_THEMES_HOME = Join-Path (Get-Location) 'library'
node --experimental-transform-types library/themes/gem-purple-stage-v3.1/build-theme.ts
node --experimental-transform-types runtime/validate-theme.ts library/themes/gem-purple-stage-v3.1
node --experimental-transform-types --test runtime/injection-session.test.ts runtime/repair-renderer.test.ts
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-window-restore.ps1
node --experimental-transform-types scripts/test-home-cards.ts
node --experimental-transform-types scripts/test-desktop-surfaces.ts
node --experimental-transform-types scripts/test-home-interactions.ts
node --experimental-transform-types scripts/test-sidebar-peek.ts
node --experimental-transform-types scripts/test-qa-probes.ts
node --experimental-transform-types scripts/check-public-source.ts
node --experimental-transform-types runtime/apply-theme.ts status
node --experimental-transform-types runtime/qa-contrast.ts
node --experimental-transform-types runtime/qa-layout.ts
```

每个 PowerShell 会话都要设置 `CODEX_THEMES_HOME`。状态应为 `active`，主题 ID 为 `gem-purple-stage-v3-1`，watcher 为 `active`。调试地址可能是 `127.0.0.1:9335` 或 `[::1]:9335`。不要让源码目录和安装目录同时运行主题 watcher；切换前在旧目录执行 `restore`。

布局检查仅覆盖实际打开的页面。升级 Codex 后，应分别检查聊天、工作和 Codex 首页、含正文的对话、通知列表、设置、终端、首页选项及收起侧栏的悬浮列表，并在宽窄窗口中实际滚动。相关计数为 0 表示该组件尚未被检查，不能据此判定通过。适配要点见 [兼容性说明](compatibility.md)。

对话页查看 `threadFooters`、`wrappedThreadFooters`、`conversationTranscripts` 和 `conversationEditors`。滚到底部后检查最后一条消息是否完整。单行响应式布局查看 `responsiveComposers` 和 `responsiveControlGroups`，多行布局查看 `multilineComposers` 和 `composerActionGroups`。新版以底部按钮所在行的 `data-composer-rows` 为准，外层编辑器的布局属性可能仍是多行。首页展开编辑器应计入 `homeExpandedEditors`，收起后核对草稿与快捷入口。

`test-desktop-surfaces.ts` 在隔离 Chromium 中组合两种底栏层级、三种按钮布局和四组窗口尺寸，检查页面恢复、滚动、输入、多行通知和 PR 摘要。另在同一面板下缓存两个对话，切换并调整窗口宽度后检查输入框居中和左端点击。实机复核时也要切到第二个对话，确认侧栏不会遮住输入框。真实侧栏摘要分别计入 `sidebarActivityRows` 和 `sidebarPullRequestRows`。双屏恢复仍需在缩放率不同的屏幕分别最小化和恢复，确认普通窗口尺寸保持，并检查最大化和手动调整窗口仍正常。

首页卡片诊断计数为 `homeShortcutGroups` 和 `homeShortcutButtons`，正常可见组应含 4 个完整按钮。`test-home-cards.ts` 使用本机 Chrome/Edge，在隔离页面运行真实主题和 DOM 适配代码，覆盖两种模式、宽窄窗口、侧栏宽度和右面板，并检查点击插入提示词。可用 `--browser` 指定浏览器；不安装软件，不读取聊天内容。原生客户端首页副本的本机检查与 CI 的隔离夹具检查分别记录，不能视为所有原生页面的端到端验收。

图片检查在截图中临时隐藏文字后采样：左侧应有照片纹理，原始照片边缘应连续，文字所在背景需满足至少 4.5:1 对比度。`--image-report` 可输出测量值，`--screenshots` 可保存预览。这些像素检查补充人工视觉检查，不能单独证明图片构图自然。

`test-home-interactions.ts` 验证首页多级选项和图片模板。检查返回后附件和草稿仍在、焦点回到输入区，隐藏的选项卡或缓存页面不会收到输入。`test-sidebar-peek.ts` 检查鼠标、键盘、触摸、菜单和原生侧栏接管。`test-qa-probes.ts` 用故意遮挡的输入区等反例验证诊断工具。

对比度报告中的 `verifiedCount` 和 `pixelSampled` 分别统计可确认背景的样本与像素样本。两者都为零会返回 `incomplete`，应在页面完整显示后复查。报告仅含元素路径和颜色测量，不输出对话文字。

主区域空白时，先运行诊断，再按需恢复。

```powershell
node --experimental-transform-types runtime/repair-renderer.ts
node --experimental-transform-types runtime/repair-renderer.ts --reload-empty
```

恢复工具仅在唯一主页面确实空白且所有编辑器没有草稿时重新加载一次。文字、附件、已选文件或缓存页中的未发内容都会阻止重新加载。健康页面不重载，有草稿则返回 `blocked`。它不修改客户端安装文件或数据库。

## 构建发布包

```powershell
powershell.exe -NoProfile -File scripts/build-release.ps1
powershell.exe -NoProfile -File scripts/test-release.ps1
```

构建脚本从 Node.js 官方站点下载固定版本的 `node.exe`，从 Node.js 官方仓库下载完整许可，分别校验固定 SHA-256。若本机 Node.js 与固定版本完全相同，可加 `-UseLocalNode` 复用本机二进制。编译使用 Windows 自带的 .NET Framework C# 编译器，不安装全局工具。

输出目录为 `dist/v<版本号>/`，包括安装 EXE、便携 ZIP 和 `SHA256SUMS.txt`。构建临时目录位于 `.tmp/`，退出时自动清理。源照片、原始人物 PNG、历史报告、测试文件和运行状态通过发布白名单排除；必要的运行代码、CSS、字体、WebP 与许可保留。

版本以 `packaging/release.json` 为发布配置，并与 `theme.json` 保持一致。同版本构建不会覆盖已有文件；重新构建前只删除自己确认过的 `dist/` 输出。CI 执行单元测试、主题构建和完整的打包安装卸载测试；CI 不能证明某个 Codex 客户端界面已经完成视觉验收。

在 GitHub 发布对应版本。

```powershell
gh release create v1.2.4 dist/v1.2.4/* --verify-tag --title 'G.E.M. Purple Stage 1.2.4' --notes-file docs/releases/v1.2.4.md
```

先提交、同步代码并推送对应 tag，再执行发布。构建产物只上传 Release，不提交 Git。构建 EXE 未做商业代码签名；保留 Release 校验文件供接收者核对，不建议关闭系统安全功能。
