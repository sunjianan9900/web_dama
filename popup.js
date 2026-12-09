const $ = (s) => document.querySelector(s);
const DEFAULT_BLUR = 8;
let tab = null;
let host = '';

// 让 URL 路径在 RTL 界面里保持从左到右显示
const ltr = (s) => '\u2066' + s + '\u2069';

async function getSites() {
  const { sites = {} } = await chrome.storage.local.get('sites');
  return sites;
}

async function updateSite(fn) {
  const sites = await getSites();
  const site = sites[host] || { enabled: false, rules: [] };
  fn(site);
  sites[host] = site;
  await chrome.storage.local.set({ sites });
}

function ruleTitle(r) {
  const name = r.label || r.selector;
  if (r.kind === 'similar') return `${name} · ${msg('ruleKindSimilar')}`;
  if (r.kind === 'single') return `${name} · ${msg('ruleKindSingle')}`;
  return name; // 旧版本保存的规则，label 里已含类型
}

async function render() {
  const { sites = {}, blur = DEFAULT_BLUR } = await chrome.storage.local.get(['sites', 'blur']);
  const site = sites[host] || { enabled: false, rules: [] };
  $('#enabled').checked = !!site.enabled;
  $('#blur').value = blur;
  $('#blurVal').textContent = blur + 'px';
  $('#count').textContent = site.rules.length ? `(${site.rules.length})` : '';
  $('#empty').hidden = site.rules.length > 0;

  const list = $('#rules');
  list.replaceChildren(
    ...site.rules.map((r) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      info.className = 'info';
      const title = document.createElement('div');
      title.textContent = ruleTitle(r);
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = r.scope === 'page' ? msg('tagPage', [ltr(r.path)]) : msg('tagSite');
      title.append(tag);
      const code = document.createElement('code');
      code.textContent = r.selector;
      info.append(title, code);
      const del = document.createElement('button');
      del.textContent = msg('delete');
      del.addEventListener('click', () =>
        updateSite((s) => {
          s.rules = s.rules.filter((x) => x.id !== r.id);
        })
      );
      li.append(info, del);
      return li;
    })
  );
}

async function startPicker() {
  const message = { type: 'pageDm:startPicker' };
  try {
    await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  } catch {
    // 插件安装/更新前就已打开的页面没有 content script，补注入一次
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  }
}

async function init() {
  $('#backup').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try {
    url = new URL(tab.url);
  } catch {
    // tab.url 不可用
  }
  if (!url || !/^https?:$/.test(url.protocol)) {
    $('#unsupported').hidden = false;
    return;
  }
  host = url.hostname;
  $('#host').textContent = host;
  $('#main').hidden = false;

  $('#enabled').addEventListener('change', (e) =>
    updateSite((s) => {
      s.enabled = e.target.checked;
    })
  );
  $('#blur').addEventListener('input', (e) => {
    const blur = Number(e.target.value);
    $('#blurVal').textContent = blur + 'px';
    chrome.storage.local.set({ blur });
  });
  $('#pick').addEventListener('click', async () => {
    try {
      await startPicker();
      window.close();
    } catch (err) {
      $('#error').hidden = false;
      $('#error').textContent =
        `${msg('pickErrorPrefix')} ${err && err.message ? err.message : err}`;
    }
  });
  chrome.storage.onChanged.addListener(render);
  await render();
}

init();
