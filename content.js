// 网页打码 - content script
// 1) 按存储的规则注入 CSS（filter: blur），刷新 / 滚动 / 动态加载的新元素都会自动命中
// 2) 元素拾取器：点选页面元素，自动生成“同类元素”或“仅此一个”的选择器
(() => {
  // 重复注入时（例如插件更新后从 popup 补注入）先清理旧实例
  if (window.__pageDmTeardown) window.__pageDmTeardown();

  const HOST = location.hostname;
  const DEFAULT_BLUR = 8;
  // content script 里无法加载 i18n.js，这里做同样的 getMessage 封装
  const t = (key, subs) => {
    try {
      return chrome.i18n.getMessage(key, subs) || key;
    } catch {
      return key;
    }
  };
  const RTL = t('@@bidi_dir') === 'rtl';
  const state = { site: null, blur: DEFAULT_BLUR, preview: null };
  let lastPath = location.pathname;

  // 双击临时查看：标记属性 + 被覆盖前的行内 filter
  const REVEAL_ATTR = 'data-page-dm-revealed';
  const revealOriginal = new WeakMap();
  // 首次打码提示只检查并展示一次
  const HINT_FLAG = 'revealHintShown';
  let hintChecked = false;
  let hintEl = null;
  let hintTimer = null;
  let disposed = false;

  // ---------------- 规则应用 ----------------

  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-page-dm', '');

  function mount() {
    if (!styleEl.isConnected) document.documentElement.appendChild(styleEl);
  }

  function isSafeSelector(sel) {
    if (typeof sel !== 'string' || !sel || /[{}]/.test(sel)) return false;
    try {
      document.createDocumentFragment().querySelector(sel);
      return true;
    } catch {
      return false;
    }
  }

  function activeRules() {
    const site = state.site;
    if (!site || !site.enabled || !Array.isArray(site.rules)) return [];
    return site.rules.filter(
      (r) => isSafeSelector(r.selector) && (r.scope !== 'page' || r.path === location.pathname)
    );
  }

  // ---------------- 双击临时查看 ----------------

  // 目标自身及祖先里所有被当前规则命中的元素（处理规则嵌套的情况）
  function matchingBlurTargets(target) {
    const rules = activeRules();
    if (!rules.length) return [];
    const targets = [];
    for (let n = target; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      for (const r of rules) {
        try {
          if (n.matches(r.selector)) {
            targets.push(n);
            break;
          }
        } catch {
          // 忽略失效选择器
        }
      }
    }
    return targets;
  }

  function toggleRevealed(target) {
    const targets = matchingBlurTargets(target);
    if (!targets.length) return false;
    const reveal = !targets.some((n) => n.hasAttribute(REVEAL_ATTR));
    for (const el of targets) {
      if (reveal) {
        if (!revealOriginal.has(el)) {
          revealOriginal.set(el, {
            value: el.style.getPropertyValue('filter'),
            priority: el.style.getPropertyPriority('filter'),
          });
        }
        // 行内 !important 优先级高于注入样式表里的规则
        el.style.setProperty('filter', 'none', 'important');
        el.setAttribute(REVEAL_ATTR, '');
      } else {
        const prev = revealOriginal.get(el);
        if (prev && prev.value) el.style.setProperty('filter', prev.value, prev.priority);
        else el.style.removeProperty('filter');
        revealOriginal.delete(el);
        el.removeAttribute(REVEAL_ATTR);
      }
    }
    // 双击会顺带选中文字，临时查看时清掉这层高亮
    if (reveal) {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) selection.removeAllRanges();
    }
    return true;
  }

  function dismissHint() {
    clearTimeout(hintTimer);
    hintTimer = null;
    if (hintEl) hintEl.remove();
    hintEl = null;
  }

  function showRevealHint() {
    if (hintEl) return;
    const host = document.createElement('page-dm-hint');
    // 提示本身不拦截页面点击，只有气泡可以点击关闭
    host.style.cssText = `all: initial; position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 2147483647; direction: ${RTL ? 'rtl' : 'ltr'}; pointer-events: none;`;
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .hint { box-sizing: border-box; width: max-content; max-width: min(480px, calc(100vw - 32px)); background: #111827; color: #fff; font: 13px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", "Yu Gothic UI", "Microsoft YaHei", "Noto Sans Arabic", sans-serif; padding: 10px 14px; border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.3); cursor: pointer; pointer-events: auto; }
    `;
    const box = document.createElement('div');
    box.className = 'hint';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.textContent = t('revealHint');
    box.addEventListener('click', dismissHint);
    root.append(style, box);
    (document.body || document.documentElement).appendChild(host);
    hintEl = host;
    hintTimer = setTimeout(dismissHint, 10000);
  }

  // 打码模式的底部分栏会遮住提示，拾取期间先收起，退出后再显示
  function hideHintForPicker() {
    if (!hintEl) return;
    clearTimeout(hintTimer);
    hintTimer = null;
    hintEl.style.display = 'none';
  }

  function showHintAfterPicker() {
    if (!hintEl) return;
    hintEl.style.display = '';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(dismissHint, 10000);
  }

  function maybeShowRevealHint() {
    if (disposed || hintChecked || picker || !activeRules().length) return;
    hintChecked = true;
    chrome.storage.local.get([HINT_FLAG], (data) => {
      if (data[HINT_FLAG]) return;
      chrome.storage.local.set({ [HINT_FLAG]: true });
      // document_start 时 body 可能还不存在，等页面结构就绪再显示
      if (document.body) showRevealHint();
      else window.addEventListener('DOMContentLoaded', showRevealHint, { once: true });
    });
  }

  function render() {
    const decl = `filter: blur(${state.blur}px) !important;`;
    // 每条规则单独一行，避免一个选择器失效连累其它规则
    const lines = activeRules().map((r) => `${r.selector} { ${decl} }`);
    if (state.preview) {
      lines.push(
        `${state.preview} { ${decl} outline: 2px dashed #ef4444 !important; outline-offset: 1px !important; }`
      );
    }
    styleEl.textContent = lines.join('\n');
    mount();
    maybeShowRevealHint();
  }

  function load() {
    chrome.storage.local.get(['sites', 'blur'], (data) => {
      state.site = (data.sites || {})[HOST] || null;
      state.blur = Number(data.blur) || DEFAULT_BLUR;
      render();
    });
  }

  const onStorage = (changes, area) => {
    if (area === 'local' && (changes.sites || changes.blur)) load();
  };
  chrome.storage.onChanged.addListener(onStorage);

  // SPA 切换路由时重新匹配“仅当前页面”规则；同时防止 <style> 被页面移除
  const timer = setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      render();
    } else {
      mount();
    }
  }, 300);

  const onMessage = (msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'pageDm:ping') {
      sendResponse({ ok: true });
    } else if (msg.type === 'pageDm:startPicker') {
      startPicker();
      sendResponse({ ok: true });
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);

  // ---------------- 选择器生成 ----------------

  const esc = (s) => CSS.escape(s);
  // 交互状态类（悬停、选中、已读等常见命名），生成选择器时忽略
  const STATE_RE =
    /^(is-|has-)?(active|hover|hovered|focus|focused|focus-visible|selected|checked|open|opened|expanded|collapsed|visible|hidden|disabled|current|highlight|highlighted|loading|loaded)$/i;

  // 框架自动生成、每次刷新可能变化的 class，生成选择器时忽略
  const DYNAMIC_RES = [
    /^_ng(content|host)-/, // Angular 样式隔离，例如 _ngcontent-iay-47
    /^ng-(tns-|trigger|star-inserted|animating|untouched|touched|pristine|dirty|valid|invalid|pending|submitted)/, // Angular 运行时状态
    /^jss\d+$/, // JSS
    /-\d+$/, // 以计数器结尾，例如 makeStyles-root-12、item-3
    /[-_](?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{5,}$/i, // 以哈希结尾，例如 css-1xdhyk6、title__a8f3k
  ];
  const isDynamicClass = (c) => DYNAMIC_RES.some((re) => re.test(c));

  function classesOf(el) {
    return (el.getAttribute('class') || '')
      .trim()
      .split(/\s+/)
      .filter((c) => c && c.length < 60 && !STATE_RE.test(c) && !isDynamicClass(c));
  }

  // 只信任不含数字的 id（含数字的多半是自增或随机生成的）
  function stableId(el) {
    const id = el.id;
    return id && id.length < 40 && /^[A-Za-z][A-Za-z_-]*$/.test(id) ? id : null;
  }

  // 从目标元素向上到 body（或遇到稳定 id 的祖先为止），自下而上
  function ancestorChain(el) {
    const chain = [];
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      chain.push(n);
      if (n !== el && stableId(n)) break;
    }
    return chain;
  }

  const isAnchor = (chain, i) => i === chain.length - 1 && i > 0 && !!stableId(chain[i]);

  // 目标在 ancestor 内部的相对标签路径，例如 "td > div > span"
  function relTagPath(ancestor, target) {
    const tags = [];
    for (let n = target; n && n !== ancestor; n = n.parentElement) tags.unshift(esc(n.localName));
    return tags.join(' > ');
  }

  // node 的“同类兄弟”：同标签、（有 class 时）至少共享一个 class、内部有同样结构
  function peersOf(node, rel) {
    const parent = node.parentElement;
    if (!parent) return [];
    const mine = classesOf(node);
    const peers = [];
    const sibs = parent.children;
    for (let i = 0; i < sibs.length && i < 1000; i++) {
      const sib = sibs[i];
      if (sib === node || sib.localName !== node.localName) continue;
      if (mine.length && !classesOf(sib).some((c) => mine.includes(c))) continue;
      if (rel && !sib.querySelector(':scope > ' + rel)) continue;
      peers.push(sib);
    }
    return peers;
  }

  // 生成泛化后的路径片段（自上而下）。
  // 找到“重复层”（同类兄弟最多的那一层祖先，例如列表的行），
  // 在该层只保留所有兄弟共有的 class，在该层内部只保留每个兄弟里都存在的 class，
  // 这样“已读/未读”“选中/未选中”这类差异不会导致漏掉部分行。
  function buildSegments(target) {
    const chain = ancestorChain(target);
    let rIdx = -1;
    let peers = [];
    for (let i = 0; i < chain.length && i < 15; i++) {
      if (isAnchor(chain, i)) break;
      const p = peersOf(chain[i], i === 0 ? '' : relTagPath(chain[i], target));
      if (p.length > peers.length) {
        peers = p;
        rIdx = i;
      }
    }
    const segs = chain.map((node, i) => {
      if (isAnchor(chain, i)) return '#' + esc(node.id);
      let cls = classesOf(node);
      if (i === rIdx) {
        cls = cls.filter((c) => peers.every((p) => p.classList.contains(c)));
      } else if (i < rIdx) {
        cls = cls.filter((c) => peers.every((p) => p.querySelector('.' + esc(c))));
      }
      return esc(node.localName) + cls.map((c) => '.' + esc(c)).join('');
    });
    return { chain, segs: segs.reverse() };
  }

  function countOf(sel) {
    try {
      return document.querySelectorAll(sel).length;
    } catch {
      return -1;
    }
  }

  // 取能匹配到同样数量元素的最短后缀，更短的选择器对页面结构变化更稳定。
  // 后缀至少含一个 class 或 id，避免出现 "span" 这种过于宽泛的规则。
  function shorten(segs, total) {
    for (let k = 1; k <= segs.length; k++) {
      const part = segs.slice(segs.length - k);
      if (!part.some((s) => /[.#]/.test(s))) continue;
      const sel = part.join(' > ');
      if (countOf(sel) === total) return sel;
    }
    return segs.join(' > ');
  }

  function buildSimilar(target) {
    const { segs } = buildSegments(target);
    return shorten(segs, countOf(segs.join(' > ')));
  }

  function nthOfType(node) {
    let i = 1;
    for (let s = node.previousElementSibling; s; s = s.previousElementSibling) {
      if (s.localName === node.localName) i++;
    }
    return `:nth-of-type(${i})`;
  }

  function buildSingle(target) {
    if (stableId(target)) return '#' + esc(target.id);
    const { chain, segs } = buildSegments(target);
    const n = chain.length;
    const withIndex = segs.map((s, j) => (s.startsWith('#') ? s : s + nthOfType(chain[n - 1 - j])));
    return shorten(withIndex, 1);
  }

  function describe(el) {
    const c = classesOf(el)[0];
    return el.localName + (c ? '.' + c : '');
  }

  // ---------------- 元素拾取器 ----------------

  let picker = null;

  // 双击被规则命中的元素：临时撤掉模糊，再次双击恢复
  const onDblClick = (e) => {
    if (picker) return; // 打码模式下的双击交给拾取器处理
    if (toggleRevealed(e.target)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  window.addEventListener('dblclick', onDblClick, true);

  const UI_CSS = `
    :host { all: initial; direction: ${RTL ? 'rtl' : 'ltr'}; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", "Yu Gothic UI", "Microsoft YaHei", "Noto Sans Arabic", sans-serif; }
    .box { position: fixed; display: none; pointer-events: none; border: 2px solid #3b82f6; background: rgba(59,130,246,.15); border-radius: 2px; }
    .box span { position: absolute; inset-inline-start: -2px; top: -22px; background: #3b82f6; color: #fff; font: 11px/18px ui-monospace, Menlo, monospace; padding: 0 6px; border-radius: 3px; white-space: nowrap; }
    .box.below span { top: auto; bottom: -22px; }
    .bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; background: #111827; color: #fff; padding-block: 6px; padding-inline: 14px 6px; border-radius: 10px; font-size: 13px; box-shadow: 0 6px 20px rgba(0,0,0,.25); width: max-content; max-width: calc(100vw - 24px); }
    .bar button { flex: none; white-space: nowrap; background: #ef4444; border-color: #ef4444; color: #fff; padding: 4px 12px; }
    .bar button:hover:not(:disabled) { background: #dc2626; }
    .panel { position: fixed; right: 16px; bottom: 16px; width: min(320px, calc(100vw - 32px)); display: none; background: #fff; color: #111827; border-radius: 12px; padding: 14px; font-size: 13px; line-height: 1.5; box-shadow: 0 12px 36px rgba(0,0,0,.28); }
    .panel.left { right: auto; left: 16px; }
    .title { font-weight: 600; font-size: 14px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; }
    .title code { direction: ltr; font: 12px ui-monospace, Menlo, monospace; color: #2563eb; background: #eff6ff; padding: 1px 6px; border-radius: 4px; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .label { color: #6b7280; font-size: 12px; margin: 10px 0 4px; }
    label { display: flex; align-items: center; gap: 6px; cursor: pointer; padding: 2px 0; }
    label small { color: #6b7280; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    b { color: #dc2626; }
    .row { display: flex; gap: 8px; }
    button { flex: 1; border: 1px solid #d1d5db; background: #fff; color: #111827; border-radius: 8px; padding: 6px 8px; font-size: 13px; cursor: pointer; }
    button:hover:not(:disabled) { background: #f3f4f6; }
    button:disabled { opacity: .4; cursor: default; }
    button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
    button.primary:hover { background: #1d4ed8; }
    .sel { display: block; margin: 10px 0; padding: 6px 8px; background: #f9fafb; border-radius: 6px; direction: ltr; text-align: left; font: 11px/1.4 ui-monospace, Menlo, monospace; color: #374151; word-break: break-all; max-height: 60px; overflow: auto; }
  `;

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const c of children) el.append(c);
    return el;
  }

  function radio(name, value, onChange, ...text) {
    const input = h('input', { type: 'radio', name, value, onchange: onChange });
    return { input, label: h('label', {}, input, ...text) };
  }

  function startPicker() {
    if (picker) return;
    hideHintForPicker();
    const host = h('page-dm-ui');
    host.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;';
    const root = host.attachShadow({ mode: 'closed' });

    const boxLabel = h('span');
    const box = h('div', { class: 'box' }, boxLabel);
    const barMsg = h('span', {}, t('pickerHint'));
    const bar = h('div', { class: 'bar' }, barMsg, h('button', { onclick: stopPicker }, t('exitPicker')));

    const p = {
      host,
      phase: 'hover',
      hover: null,
      target: null,
      history: [],
      mode: 'similar',
      scope: 'site',
      similar: '',
      single: '',
      saved: 0,
    };

    const descEl = h('code');
    const cntSimilar = h('b');
    const selEl = h('code', { class: 'sel' });
    const upBtn = h('button', { onclick: () => moveTarget(1) }, t('expandParent'));
    const downBtn = h('button', { onclick: () => moveTarget(-1) }, t('shrink'));
    const mSimilar = radio('mode', 'similar', () => setMode('similar'), t('modeSimilar') + ' ', cntSimilar);
    const mSingle = radio('mode', 'single', () => setMode('single'), t('modeSingle'));
    const sSite = radio('scope', 'site', () => (p.scope = 'site'), t('scopeSite') + ' ', h('small', { dir: 'ltr' }, HOST));
    const sPage = radio('scope', 'page', () => (p.scope = 'page'), t('scopePage') + ' ', h('small', { dir: 'ltr' }, location.pathname));
    mSimilar.input.checked = true;
    sSite.input.checked = true;

    const panel = h(
      'div',
      { class: 'panel' },
      h('div', { class: 'title' }, t('extName'), descEl),
      h('div', { class: 'row' }, upBtn, downBtn),
      h('div', { class: 'label' }, t('matchMode')),
      mSimilar.label,
      mSingle.label,
      h('div', { class: 'label' }, t('scopeLabel')),
      sSite.label,
      sPage.label,
      selEl,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'primary', onclick: save }, t('save')),
        h('button', { onclick: repick }, t('cancel'))
      )
    );

    root.append(h('style', {}, UI_CSS), box, bar, panel);
    document.documentElement.appendChild(host);

    const isOurs = (e) => e.composedPath().includes(host);

    function drawBox(el) {
      const r = el.getBoundingClientRect();
      Object.assign(box.style, {
        display: 'block',
        left: r.left + 'px',
        top: r.top + 'px',
        width: r.width + 'px',
        height: r.height + 'px',
      });
      box.classList.toggle('below', r.top < 24);
      boxLabel.textContent = describe(el);
    }

    function onMove(e) {
      if (p.phase !== 'hover' || isOurs(e)) return;
      p.hover = e.target;
      drawBox(e.target);
    }

    function onScroll() {
      if (p.phase === 'hover' && p.hover && p.hover.isConnected) drawBox(p.hover);
    }

    // 拾取期间拦截页面上的点击，避免误触打开邮件、跳转等
    function onPointer(e) {
      if (isOurs(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.type === 'click') select(e.target);
    }

    // Esc：正在确认时取消当前选择，否则退出打码模式
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (p.phase === 'confirm') repick();
        else stopPicker();
      }
    }

    function select(el) {
      if (!el || el === document.documentElement || el === document.body || el === host) return;
      p.phase = 'confirm';
      p.target = el;
      p.history = [];
      box.style.display = 'none';
      panel.style.display = 'block';
      update();
    }

    function moveTarget(dir) {
      if (dir > 0) {
        const parent = p.target.parentElement;
        if (!parent || parent === document.body || parent === document.documentElement) return;
        p.history.push(p.target);
        p.target = parent;
      } else if (p.history.length) {
        p.target = p.history.pop();
      }
      update();
    }

    function setMode(mode) {
      p.mode = mode;
      update();
    }

    function update() {
      const target = p.target;
      // 先撤掉预览样式再计算，避免影响布局判断
      state.preview = null;
      p.similar = buildSimilar(target);
      p.single = buildSingle(target);
      cntSimilar.textContent = ' ' + t('matchedCount', [String(countOf(p.similar))]);
      descEl.textContent = describe(target);
      const sel = p.mode === 'similar' ? p.similar : p.single;
      selEl.textContent = sel;
      state.preview = sel;
      render();
      const parent = target.parentElement;
      upBtn.disabled = !parent || parent === document.body || parent === document.documentElement;
      downBtn.disabled = !p.history.length;
      const r = target.getBoundingClientRect();
      panel.classList.toggle('left', r.left + r.width / 2 > innerWidth / 2);
    }

    function repick() {
      p.phase = 'hover';
      state.preview = null;
      render();
      panel.style.display = 'none';
    }

    function save() {
      const selector = p.mode === 'similar' ? p.similar : p.single;
      const rule = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        selector,
        scope: p.scope,
        label: describe(p.target),
        kind: p.mode,
      };
      if (p.scope === 'page') rule.path = location.pathname;
      chrome.storage.local.get(['sites'], (data) => {
        const sites = data.sites || {};
        const site = sites[HOST] || { enabled: true, rules: [] };
        site.enabled = true;
        const dup = site.rules.some((r) => r.selector === selector && r.scope === rule.scope && r.path === rule.path);
        if (!dup) site.rules.push(rule);
        sites[HOST] = site;
        // 先在本地生效再移除预览，避免出现一瞬间未打码；保存后继续留在打码模式
        state.site = site;
        p.saved++;
        barMsg.textContent = t('savedCount', [String(p.saved)]);
        repick();
        chrome.storage.local.set({ sites });
      });
    }

    const pointerEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'];
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey, true);
    pointerEvents.forEach((t) => window.addEventListener(t, onPointer, true));

    p.destroy = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey, true);
      pointerEvents.forEach((t) => window.removeEventListener(t, onPointer, true));
      host.remove();
    };
    picker = p;
  }

  function stopPicker() {
    if (!picker) return;
    picker.destroy();
    picker = null;
    state.preview = null;
    render();
    showHintAfterPicker();
  }

  window.__pageDmTeardown = () => {
    disposed = true;
    clearInterval(timer);
    try {
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch {
      // 旧实例所属的插件上下文可能已失效
    }
    window.removeEventListener('dblclick', onDblClick, true);
    dismissHint();
    stopPicker();
    styleEl.remove();
  };

  load();
})();
