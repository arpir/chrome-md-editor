// ==========================================
// 新用户引导 + 使用说明
// ==========================================
// 空白编辑器时展示；也可从工具栏「？」随时打开。

let onboardingOverlay = null;

/**
 * @param {{ force?: boolean, mode?: 'start' | 'guide' }} [options]
 */
export function showOnboarding(options = {}) {
  const force = Boolean(options.force);
  const mode = options.mode === 'guide' ? 'guide' : 'start';

  if (onboardingOverlay) {
    if (!force) return;
    hideOnboarding();
  }

  const container = document.createElement('div');
  container.className = 'onboarding-overlay';
  container.id = 'onboardingOverlay';

  const isGuide = mode === 'guide';
  const title = isGuide ? '使用说明' : '开始使用 Markdown Editor';
  const subtitle = isGuide
    ? '本地编辑 · 无需上传 · 数据只留在你的电脑'
    : '先打开一个文件，或先看一遍说明';

  container.innerHTML = `
    <div class="onboarding-card onboarding-card--wide">
      <div class="onboarding-logo" aria-hidden="true">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
          <polyline points="14,2 14,8 20,8"/>
        </svg>
      </div>
      <h2 class="onboarding-title">${title}</h2>
      <p class="onboarding-subtitle">${subtitle}</p>

      ${
        isGuide
          ? ''
          : `
      <div class="onboarding-actions">
        <button class="onboarding-action" type="button" data-action="drag">
          <span class="onboarding-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </span>
          <span class="onboarding-action-text">
            <strong>拖入 .md 文件</strong>
            <small>直接拖到窗口（需开启「允许访问文件网址」）</small>
          </span>
        </button>

        <button class="onboarding-action" type="button" data-action="folder">
          <span class="onboarding-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
          </span>
          <span class="onboarding-action-text">
            <strong>打开文件夹</strong>
            <small>侧边栏浏览项目；本地图片预览最稳</small>
          </span>
        </button>

        <button class="onboarding-action" type="button" data-action="example">
          <span class="onboarding-icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
          </span>
          <span class="onboarding-action-text">
            <strong>打开示例说明书</strong>
            <small>用一份可编辑的 Markdown 演示全部能力</small>
          </span>
        </button>
      </div>
      `
      }

      <div class="onboarding-manual" id="onboardingManual">
        <section class="onboarding-section">
          <h3>1. 打开与自动保存</h3>
          <ul>
            <li>侧边栏<strong>双击空白区</strong>选择项目文件夹，点击文件树中的 <code>.md</code> 打开；也可直接拖入本地 <code>.md</code>（扩展详情里开启「允许访问文件网址」）</li>
            <li>打开已有文件后<strong>编辑即自动保存</strong>，<kbd>Ctrl/⌘+Z</kbd> 回退也会同步落盘，无需手动保存按钮</li>
            <li>新建 / 拖入且无文件句柄的文档：用 <kbd>Ctrl/⌘+S</kbd> 首次指定保存路径，之后进入自动保存</li>
            <li>重开扩展会<strong>自动恢复上次的文件夹与文档</strong>；Chrome 弹权限提示时选「每次访问都允许」，之后不再弹「允许此网站修改文件？」</li>
          </ul>
        </section>
        <section class="onboarding-section">
          <h3>2. 视图与布局</h3>
          <ul>
            <li>侧边栏顶部的<strong>分栏</strong>按钮切换单栏 / 双栏，<strong>阅读翻译</strong>、<strong>主题</strong> 也在这一排；单栏下标题左侧图标在<strong>源代码</strong>与<strong>实时预览</strong>之间切换</li>
            <li>底部状态栏中间是格式化工具栏（新建、加粗、斜体、标题、列表、代码、表格等）</li>
            <li>预览区可直接点文字改（WYSIWYG），失焦后写回左侧 Markdown</li>
            <li>拖拽中间分隔条调整源代码 / 实时预览两栏比例</li>
          </ul>
        </section>
        <section class="onboarding-section">
          <h3>3. 文章导航</h3>
          <ul>
            <li>切到<strong>实时预览</strong>后，鼠标移到预览区<strong>右边缘</strong>即展开目录大纲</li>
            <li>点击目录项跳转到对应标题，滚动时自动高亮当前章节</li>
          </ul>
        </section>
        <section class="onboarding-section">
          <h3>4. 本地图片</h3>
          <ul>
            <li>先「打开文件夹」再点开 md，相对路径图片（如 <code>images/a.png</code>）才能稳定预览</li>
            <li>编辑区粘贴截图：有文件夹权限时写入 <code>images/</code>，否则嵌入 data URL</li>
          </ul>
        </section>
        <section class="onboarding-section">
          <h3>5. 快捷键与多窗口</h3>
          <ul>
            <li>底部右侧「⌨」打开快捷键设置，可自定义加粗 / 斜体 / 视图切换 / 使用说明；<kbd>Ctrl/⌘+S</kbd> 固定为手动刷盘</li>
            <li>每点一次扩展图标 = 一个新的编辑器标签，可同时改多个文件</li>
          </ul>
        </section>
      </div>

      <div class="onboarding-footer">
        ${
          isGuide
            ? `<button type="button" class="onboarding-primary" data-action="close">关闭说明</button>
               <button type="button" class="onboarding-secondary" data-action="example">打开示例说明书</button>`
            : `<button type="button" class="onboarding-secondary" data-action="guide">只看说明</button>
               <button type="button" class="onboarding-primary" data-action="close-empty">先空白开始</button>`
        }
      </div>
    </div>
  `;

  onboardingOverlay = container;

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      if (action === 'drag') {
        hideOnboarding();
      } else if (action === 'folder') {
        hideOnboarding();
        setTimeout(() => {
          document.dispatchEvent(new CustomEvent('onboarding:open-folder'));
        }, 150);
      } else if (action === 'example') {
        loadExampleFile();
      } else if (action === 'guide') {
        hideOnboarding();
        showOnboarding({ force: true, mode: 'guide' });
      } else if (action === 'close' || action === 'close-empty') {
        hideOnboarding();
      }
    });
  });

  const editorMain = document.getElementById('editorMain');
  if (editorMain) {
    editorMain.appendChild(container);
  }
}

export function hideOnboarding() {
  if (!onboardingOverlay) return;
  onboardingOverlay.remove();
  onboardingOverlay = null;
}

/**
 * 内置「说明书」示例：可直接当教程读，也可当 md 编辑。
 */
function loadExampleFile() {
  const exampleContent = `# Markdown Editor 使用说明书

> 本地编辑 · 文件不上传 · 适合边改边预览。

## 一分钟上手

1. **打开文件**：侧边栏双击空白区选择项目文件夹，再点击文件树中的 \`.md\`；也可直接把 \`.md\` 拖进 Chrome（需开启扩展的「允许访问文件网址」）。
2. **自动保存**：打开已有文件后编辑即自动保存，Ctrl+Z 回退也会同步落盘，没有保存按钮需要惦记。
3. **新建文档**：新建或拖入的文档没有磁盘句柄，用 \`Ctrl/⌘ + S\` 首次指定保存路径（另存为），之后同样进入自动保存。
4. **下次打开**：文件夹与文件句柄存在 IndexedDB 里，重开扩展会自动恢复上次的文件树和文档。Chrome 弹「允许此网站修改文件？」时选<strong>每次访问都允许</strong>，之后连这个确认框也不会再出现；若选了「本次允许」，关闭全部标签后下次点一下页面即可重新授权。

## 界面布局

| 区域 | 内容 |
|------|------|
| 侧边栏顶部 | 分栏 / 阅读翻译 / 翻译设置 / 主题；右侧刷新、收起侧边栏 |
| 面板标题栏 | 双栏只显示「源代码」「实时预览」文字；单栏多一个标题左侧图标，点它互切两种单栏 |
| 侧边栏主体 | 文件树；双击任意空白区可随时打开或更换项目文件夹 |
| 底部状态栏 | 左侧修改标记与字数统计；中间格式化工具栏；右侧快捷键、GitHub 反馈 |

拖拽源代码 / 实时预览之间的分隔条可调整比例；预览区可直接点文字改（WYSIWYG），失焦后写回左侧源码。

## 视图模式

- **分栏**：侧边栏分栏按钮在单栏与双栏之间切换；双栏左写 Markdown，右看渲染。
- **源代码 / 实时预览**：单栏模式下点标题左侧的图标互切，或按 <kbd>Ctrl/⌘+Shift+E</kbd>（可在快捷键设置里改）。
- **实时预览 + 文章导航**：鼠标移到预览区右边缘即展开目录大纲；点击条目跳转对应标题，滚动时自动高亮当前章节。

## 日常编辑

| 你想做 | 怎么做 |
|--------|--------|
| 加粗 / 斜体 | \`**粗**\` / \`*斜*\`，或底部工具栏 B / I |
| 标题 | 行首 \`# \` \`## \` \`### \`，或工具栏 H1–H3 |
| 列表 | \`- 项目\` 或 \`1. 项目\` |
| 链接 | \`[文字](https://example.com)\` |
| 代码 | 行内 \\\`code\\\` 或围栏代码块 |
| 高亮 | 在预览区选中文字 → 工具栏荧光笔，或右键「高亮」；再点一次取消，写回左侧 \`<mark>\` |

## 阅读翻译

侧边栏顶部的翻译图标开启预览双语对照，右键图标或齿轮打开设置。

- **Base URL** 支持四类地址：预设服务商（OpenAI / DeepSeek / MiniMax 等）、本机服务（\`http://localhost:11434/v1\`、\`http://127.0.0.1:3000/v1\`，Ollama、LM Studio、本地 OneAPI）、局域网服务（\`http://192.168.5.40:3425/v1\`）、任意自定义 https 中转域名
- 非预设地址在**保存时**会弹 Chrome 授权框，请求该主机的访问权限（覆盖该主机所有端口），拒绝则不保存
- 请求统一走扩展的 service worker 代理：只允许 POST、只转发白名单或已授权主机、禁止重定向与 Cookie，API Key 不出现在 URL 里
- \`http://\` 内容只在本机或局域网明文传输，公网中转请选 https

## 本地图片（重要）

相对路径示例：

\`\`\`md
![示意图](images/demo.png)
\`\`\`

**推荐流程**：先「打开文件夹」→ 在侧边栏点开 md → 图片才能按相对路径加载。

在编辑区 **粘贴截图**：

- 已打开文件夹：写入同级 \`images/\` 并插入相对路径
- 仅打开单个文件：退化为 data URL 嵌入

## 多标签

每点一次浏览器工具栏上的扩展图标，会打开一个**新的**编辑器标签，可同时改多个文件。\n\n同一个文件同一时刻只允许一个标签自动写盘：另一个标签打开它时会提示「正在另一个标签编辑」并进入只读（改动不落盘），关掉持有写权的标签后即可接管。

## 再次打开时

句柄存在扩展自己的 IndexedDB 里，重开时会**自动恢复上次的文件夹、文件树和文档**。
- Chrome 提示「允许此网站修改文件？」时选 **每次访问都允许**，之后连这个确认框都不再出现
- 若选了「本次允许」，关掉全部标签后需重新授权一次：点一下页面即可
- 新建 / 拖入 / 从 \`file://\` 打开的文档没有磁盘句柄，仍按正文恢复，保存时用 \`Ctrl/⌘+S\` 选位置

## Mermaid 图

\`\`\`mermaid
graph LR
  A[打开 md] --> B[编辑]
  B --> C[预览]
  C --> D[保存到本地]
\`\`\`

## 快捷键

- 打开文件后自动保存；\`Ctrl/⌘ + S\` 手动刷盘（固定，不可自定义）
- \`Ctrl/⌘ + B\` 加粗 · \`Ctrl/⌘ + I\` 斜体 · \`Ctrl/⌘ + Shift + E\` 源代码 / 实时预览切换（均可在底部「⌨」设置面板自定义）
- \`Ctrl/⌘ + Shift + /\`（即 \`Ctrl+?\`）随时打开或关闭使用说明
- 侧边栏双击空白区打开项目文件夹，点击文件树打开 \`.md\`

---

*这份示例本身就是 Markdown，你可以随意改。*
`;

  document.dispatchEvent(
    new CustomEvent('onboarding:load-example', {
      detail: { content: exampleContent },
    })
  );

  hideOnboarding();
}

export default { showOnboarding, hideOnboarding, loadExampleFile };
