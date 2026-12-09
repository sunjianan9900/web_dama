const $ = (s) => document.querySelector(s);
const DEFAULT_BLUR = 8;

async function render() {
  const { sites = {} } = await chrome.storage.local.get('sites');
  const hosts = Object.keys(sites).filter((h) => sites[h].rules && sites[h].rules.length);
  const total = hosts.reduce((n, h) => n + sites[h].rules.length, 0);
  $('#summary').textContent = total
    ? msg('summary', [String(hosts.length), String(total)])
    : '';
  $('#empty').hidden = total > 0;
  $('#sites').replaceChildren(
    ...hosts.map((h) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      info.className = 'info';
      info.textContent = h;
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = sites[h].enabled ? msg('statusEnabled') : msg('statusDisabled');
      info.append(tag);
      const count = document.createElement('span');
      count.className = 'muted';
      count.textContent = msg('ruleCount', [String(sites[h].rules.length)]);
      li.append(info, count);
      return li;
    })
  );
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function exportBackup() {
  const { sites = {}, blur = DEFAULT_BLUR } = await chrome.storage.local.get(['sites', 'blur']);
  const data = { app: 'page-dm', version: 1, exportedAt: new Date().toISOString(), blur, sites };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = msg('backupFilename', [stamp()]);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function validRule(r) {
  if (!r || typeof r.selector !== 'string' || !r.selector || /[{}]/.test(r.selector)) return false;
  try {
    document.createDocumentFragment().querySelector(r.selector);
  } catch {
    return false;
  }
  if (r.scope === 'page') return typeof r.path === 'string' && r.path.startsWith('/');
  return r.scope === 'site';
}

// 合并导入：按 选择器 + 范围 + 路径 去重，不删除现有规则
async function importBackup(text) {
  const data = JSON.parse(text);
  if (!data || data.app !== 'page-dm' || typeof data.sites !== 'object' || !data.sites) {
    throw new Error(msg('notBackup'));
  }
  const { sites = {} } = await chrome.storage.local.get('sites');
  let added = 0;
  let skipped = 0;
  for (const [host, incoming] of Object.entries(data.sites)) {
    if (!incoming || !Array.isArray(incoming.rules)) continue;
    const site = sites[host] || { enabled: !!incoming.enabled, rules: [] };
    for (const r of incoming.rules) {
      const dup = site.rules.some((x) => x.selector === r.selector && x.scope === r.scope && x.path === r.path);
      if (!validRule(r) || dup) {
        skipped++;
        continue;
      }
      const rule = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        selector: r.selector,
        scope: r.scope,
        label: typeof r.label === 'string' ? r.label : r.selector,
      };
      if (r.kind === 'similar' || r.kind === 'single') rule.kind = r.kind;
      if (r.scope === 'page') rule.path = r.path;
      site.rules.push(rule);
      added++;
    }
    if (site.rules.length) sites[host] = site;
  }
  await chrome.storage.local.set({ sites });
  return { added, skipped };
}

function showResult(text, ok) {
  const el = $('#result');
  el.hidden = false;
  el.className = 'notice ' + (ok ? 'ok' : 'error');
  el.textContent = text;
}

$('#export').addEventListener('click', exportBackup);
$('#import').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const { added, skipped } = await importBackup(await file.text());
    showResult(
      msg('importResult', [String(added)]) + (skipped ? msg('importSkipped', [String(skipped)]) : ''),
      true
    );
  } catch (err) {
    const reason =
      err instanceof SyntaxError ? msg('invalidJson') : err && err.message ? err.message : String(err);
    showResult(`${msg('importFailed')} ${reason}`, false);
  }
});
chrome.storage.onChanged.addListener(render);
render();
