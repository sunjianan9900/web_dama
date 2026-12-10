<p align="center">
  <img src="icons/icon128.png" width="96" height="96" alt="网页打码图标" />
</p>

<h1 align="center">网页打码 · Web Blur</h1>

<p align="center">演示、录屏、会议共享时，自动模糊网页上的敏感内容。</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2ea44f.svg" /></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-2563eb.svg" />
  <img alt="Chrome / Edge" src="https://img.shields.io/badge/Chrome%20%2F%20Edge-supported-4f8cff.svg" />
</p>

<p align="center">
  <a href="https://web-dama.pages.dev/"><strong>官网 · Website</strong></a>
  &nbsp;·&nbsp;
  <a href="https://web-dama.pages.dev/privacy">隐私政策 · Privacy Policy</a>
</p>

> 点一次，整列同类元素一起隐藏。刷新、滚动、翻页、动态加载，都不会再露出来。

网页打码是一个轻量的 Chrome 扩展（Manifest V3）。它把打码规则保存为 CSS 选择器，通过注入的 `filter: blur()` 让命中的元素保持模糊；规则只保存在本机，不上传任何数据。

## 官网

**[https://web-dama.pages.dev/](https://web-dama.pages.dev/)**

官网提供中文、English、日本語、한국어、العربية 五种语言，包含功能演示、邮件列表交互演示和安装说明。

隐私政策：[https://web-dama.pages.dev/privacy](https://web-dama.pages.dev/privacy)

## 功能

- **点选即打码** —— 鼠标扫过页面时高亮候选元素，点击即可选择；支持扩大到父元素或缩小一级。
- **所有同类元素一起隐藏** —— 自动识别列表行与同类结构，一处点选，整列同类内容一起模糊，并显示匹配数量。
- **动态内容自动命中** —— 规则以 CSS 注入，滚动加载、翻页、SPA 路由切换后出现的新内容也会立即模糊。
- **整站 / 单页范围** —— 规则可以作用于整个域名，也可以只在某个页面路径生效。
- **强度实时可调** —— 2–20px 模糊强度，拖动即预览，所有网站统一生效。
- **双击临时查看** —— 需要核对被遮挡的内容时，双击即可临时解除模糊，再次双击恢复。
- **本地存储与备份** —— 规则保存在 `chrome.storage.local`；支持 JSON 导出与合并导入，换电脑不丢。
- **多语言界面** —— 简体中文、English、日本語、العربية（RTL）、Français，跟随浏览器语言。

## 安装（尚未上架商店）

目前通过「加载已解压的扩展程序」安装：

1. 克隆仓库：

   ```bash
   git clone https://github.com/sunjianan9900/web_dama.git
   ```

2. 打开 `chrome://extensions`
3. 开启右上角「开发者模式」
4. 点击「加载已解压的扩展程序」，选择仓库根目录 `web_dama`
5. **刷新已经打开的网页**，让 content script 生效

> 更新插件代码后，在扩展页点击刷新，并再次刷新目标网页。

## 使用

1. 打开要处理的网站（例如邮箱），点击工具栏上的「网页打码」图标。
2. 点击「选择要打码的元素」，在页面上移动鼠标，蓝框会标出当前元素，点击选中。
3. 在面板中确认：
   - **所有同类元素**：列表里每一行的同一位置都会被模糊，面板会显示匹配数量。
   - **仅这一个**：只模糊当前元素。
   - **扩大到父元素 / 缩小**：调整选中范围，例如从「标题文字」扩大到「整行」。
   - **生效范围**：整个网站，或仅当前页面路径。
   - 面板打开时，页面上会实时预览打码效果（红色虚线框）。
4. 保存后仍停留在打码模式，可以继续点选其他元素；点「取消」放弃当前这次选择。
5. 全部选完后，点页面顶部的「退出打码模式」（或在未选中元素时按 `Esc`）。
6. 之后访问该网站就会自动打码。双击被模糊的元素可临时查看，再次双击恢复遮挡。

在插件弹窗中还可以：

- 开启 / 关闭当前网站的打码；
- 调整所有网站共用的模糊强度；
- 查看、删除当前网站的规则；
- 进入「备份 / 恢复规则」页面导出或导入 JSON。

> 安装后首次保存规则时，页面底部会显示一次「双击可临时查看」的提示。

## 界面语言

插件弹窗、备份页面以及网页上的点选面板会跟随浏览器界面语言，目前提供：

- 简体中文（默认，浏览器语言不在下列列表时也显示中文）
- English
- 日本語
- العربية（阿拉伯语，从右到左排版）
- Français

## 工作原理

- 规则保存为 CSS 选择器，content script 在 `document_start` 注入 `<style>`，通过 `filter: blur()` 命中元素。文字、图片、视频都能模糊，页面新出现的元素会立即被样式命中，无需逐个处理。
- 「同类元素」的识别方式：从选中的元素往上找到兄弟节点最多的一层（通常是列表的行），只保留所有行都有的 class，因此「已读 / 未读」「选中 / 未选中」这类状态差异不会漏掉某一行。
- 规则保存在本机 `chrome.storage.local`，插件不含任何上传通道。

## 项目结构

```text
web_dama/
├── manifest.json         # Manifest V3 配置
├── content.js            # 规则注入、元素拾取器、双击临时查看
├── popup.html/.css/.js   # 工具栏弹窗
├── options.html/.js      # 备份 / 恢复页面
├── i18n.js               # 扩展页面的国际化工具
├── _locales/             # zh_CN / en / ja / ar / fr 文案
└── icons/                # 16 / 48 / 128 图标
```

## 隐私与权限

- 无账号、无服务器、无遥测。
- 规则和模糊强度只写入本机 `chrome.storage.local`。
- 代码完全开源，可自行审计。
- 卸载扩展会清除规则，建议定期导出备份。
- 完整隐私政策：[https://web-dama.pages.dev/privacy](https://web-dama.pages.dev/privacy)

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存网站规则与模糊强度 |
| `activeTab` / `scripting` | 点击插件时与当前标签页通信；为未注入 content script 的旧标签页补注入 |
| `http://*/*`、`https://*/*` | content script 在所有网页尽早运行，避免内容先露出再被模糊；只读取本机规则并应用样式 |

## 已知限制

- 只处理网页内容。浏览器标签页标题、地址栏、鼠标悬停时出现的 `title` 提示不会被模糊。
- iframe 内的内容（例如部分网页编辑器）不在处理范围内。
- 网站改版后 class 名可能变化，导致规则失效，需要重新点选。
- 打码模式会临时拦截页面点击，避免选择元素时误触。

## 开发

纯 HTML / CSS / JavaScript，无构建步骤。修改代码后：

1. 在 `chrome://extensions` 点击插件卡片上的刷新按钮；
2. 刷新已打开的目标网页；
3. 重新点选验证规则。

欢迎提交 Issue 和 Pull Request。提交前请说明复现步骤、浏览器版本与影响范围。

## License

[MIT](LICENSE) © 2026 sunjianan9900
