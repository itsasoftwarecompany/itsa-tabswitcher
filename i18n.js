// Fills data-i18n attributes from the browser's language. Chrome does not translate an extension on its own.
function msg(key, subs) {
  try {
    const text = chrome.i18n.getMessage(key, subs || []);
    return text || '';
  } catch {
    return '';
  }
}

function applyI18n() {
  const lang = chrome.i18n.getUILanguage();
  if (lang) document.documentElement.lang = lang;
  const titleKey = document.documentElement.getAttribute('data-i18n-doc-title');
  if (titleKey && msg(titleKey)) document.title = msg(titleKey);
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const text = msg(el.getAttribute('data-i18n'));
    if (text) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) {
    const text = msg(el.getAttribute('data-i18n-aria'));
    if (text) el.setAttribute('aria-label', text);
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    const text = msg(el.getAttribute('data-i18n-placeholder'));
    if (text) el.placeholder = text;
  }
  for (const el of document.querySelectorAll('[data-i18n-title]')) {
    const text = msg(el.getAttribute('data-i18n-title'));
    if (text) el.title = text;
  }
}

applyI18n();
