// 扩展页面（popup / options）共用的国际化工具
// 1) msg(): chrome.i18n.getMessage 的封装，缺失时回退到键名
// 2) localizePage(): 替换带 data-i18n 的静态文案，并设置 <html lang/dir>
const msg = (key, subs) => {
  try {
    return chrome.i18n.getMessage(key, subs) || key;
  } catch {
    return key;
  }
};

const isRTL = msg('@@bidi_dir') === 'rtl';

function localizePage(root = document) {
  document.documentElement.lang = (msg('@@ui_locale') || 'zh_CN').replace('_', '-');
  if (isRTL) document.documentElement.dir = 'rtl';
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = msg(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = msg(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = msg(el.dataset.i18nPlaceholder);
  });
}

localizePage();
