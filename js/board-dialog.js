/**
 * 白板風格彈出訊息（取代瀏覽器預設的 alert / confirm / prompt）
 *
 * window.boardDialog.alert(message, options)   → Promise<void>
 * window.boardDialog.confirm(message, options) → Promise<boolean>
 * window.boardDialog.prompt(message, defaultValue, options) → Promise<string|null>
 * window.boardDialog.choose(message, choices, options) → Promise<value|null>（choices: [{ label, value, primary }]，關閉視窗回傳 null）
 *
 * options: { title, icon, okText, cancelText, danger, placeholder, maxLength }
 * 使用原生 <dialog>.showModal()，一定顯示在最上層（含課堂計時器等原生 dialog 與全螢幕簡報）。
 */
(() => {
  if (window.boardDialog) return;

  const nativeAlert = window.alert ? window.alert.bind(window) : null;
  let queue = Promise.resolve();

  function ensureDialog() {
    let dialog = document.getElementById('boardDialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'boardDialog';
    dialog.className = 'board-dialog';
    dialog.setAttribute('aria-labelledby', 'boardDialogTitle');
    dialog.innerHTML = `
      <form method="dialog" class="board-dialog-body">
        <div class="board-dialog-icon" aria-hidden="true"></div>
        <div class="board-dialog-title" id="boardDialogTitle"></div>
        <div class="board-dialog-message"></div>
        <input class="board-dialog-input" type="text" autocomplete="off" hidden>
        <div class="board-dialog-actions"></div>
      </form>`;
    (document.body || document.documentElement).appendChild(dialog);
    return dialog;
  }

  function hostFor(dialog) {
    // 全螢幕時，dialog 需在全螢幕元素內才看得到
    const fsEl = document.fullscreenElement;
    const host = fsEl && fsEl !== document.documentElement ? fsEl : document.body;
    if (host && dialog.parentElement !== host) host.appendChild(dialog);
  }

  function open(kind, message, options = {}) {
    const run = () => new Promise(resolve => {
      if (!document.body) { if (kind === 'alert' && nativeAlert) nativeAlert(String(message ?? '')); resolve(kind === 'confirm' ? false : kind === 'prompt' || kind === 'choose' ? null : undefined); return; }
      const dialog = ensureDialog();
      hostFor(dialog);
      const text = String(message ?? '');
      const icon = options.icon || (kind === 'confirm' || kind === 'choose' ? (options.danger ? '🗑️' : '⚠️') : kind === 'prompt' ? '✏️' : 'ℹ️');
      let title = options.title || '';
      let body = text;
      // 未指定標題：短訊息直接當標題；長訊息或多行時，第一行當標題、其餘放內文
      if (!title) {
        const lines = text.split('\n');
        if (lines.length > 1 && lines[0].length <= 40) { title = lines[0]; body = lines.slice(1).join('\n').replace(/^\n+/, ''); }
        else if (text.length <= 40) { title = text; body = ''; }
      }
      dialog.querySelector('.board-dialog-icon').textContent = icon;
      const titleEl = dialog.querySelector('.board-dialog-title');
      titleEl.textContent = title; titleEl.hidden = !title;
      const msgEl = dialog.querySelector('.board-dialog-message');
      msgEl.textContent = body; msgEl.hidden = !body;
      const input = dialog.querySelector('.board-dialog-input');
      input.hidden = kind !== 'prompt';
      input.value = kind === 'prompt' ? String(options.defaultValue ?? '') : '';
      input.placeholder = options.placeholder || '';
      if (options.maxLength) input.maxLength = options.maxLength; else input.removeAttribute('maxlength');
      const actions = dialog.querySelector('.board-dialog-actions');
      actions.replaceChildren();
      actions.classList.toggle('is-stacked', kind === 'choose');
      const makeBtn = (label, cls, type = 'button') => {
        const btn = document.createElement('button'); btn.type = type; btn.className = `board-dialog-btn ${cls}`; btn.textContent = label; actions.append(btn); return btn;
      };
      let okBtn = null;
      const choiceBtns = [];
      if (kind === 'choose') {
        (options.choices || []).forEach(choice => {
          const btn = makeBtn(choice.label, choice.primary ? 'confirm' : 'cancel');
          if (choice.danger) btn.classList.add('danger');
          btn.addEventListener('click', () => finish(true, choice.value));
          choiceBtns.push(btn); if (choice.primary && !okBtn) okBtn = btn;
        });
        makeBtn(options.cancelText || '取消', 'cancel subtle').addEventListener('click', () => finish(false));
        okBtn = okBtn || choiceBtns[0];
      } else {
        if (kind !== 'alert') makeBtn(options.cancelText || '取消', 'cancel').addEventListener('click', () => finish(false));
        okBtn = makeBtn(options.okText || (kind === 'alert' ? '我知道了' : '確定'), 'confirm', 'submit');
        okBtn.classList.toggle('danger', Boolean(options.danger));
      }

      let settled = false;
      const finish = (ok, value) => {
        if (settled) return; settled = true;
        dialog.removeEventListener('close', onClose);
        dialog.removeEventListener('cancel', onCancel);
        dialog.removeEventListener('click', onBackdrop);
        dialog.querySelector('form').onsubmit = null;
        if (dialog.open) dialog.close();
        if (kind === 'confirm') resolve(ok);
        else if (kind === 'prompt') resolve(ok ? input.value : null);
        else if (kind === 'choose') resolve(ok ? value : null);
        else resolve();
      };
      // 前一個對話框關閉的 close 事件可能延遲送達，此時本對話框已開啟，需忽略
      const onClose = () => { if (!dialog.open) finish(false); };
      const onCancel = event => { event.preventDefault(); finish(kind === 'alert'); };
      const onBackdrop = event => {
        if (event.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) finish(kind === 'alert');
      };
      dialog.querySelector('form').onsubmit = event => { event.preventDefault(); if (kind !== 'choose') finish(true); };
      dialog.addEventListener('close', onClose);
      dialog.addEventListener('cancel', onCancel);
      dialog.addEventListener('click', onBackdrop);

      try { dialog.showModal(); }
      catch (_) {
        // 極少數環境不支援 showModal：退回瀏覽器預設對話框，確保流程不中斷
        settled = true;
        if (kind === 'confirm') resolve(window.confirm(text));
        else if (kind === 'choose') { const list = options.choices || []; resolve(list.length ? (window.confirm(text) ? list[0].value : (list[1] ? list[1].value : null)) : null); }
        else if (kind === 'prompt') resolve(window.prompt(text, options.defaultValue ?? ''));
        else { if (nativeAlert) nativeAlert(text); resolve(); }
        return;
      }
      setTimeout(() => { if (kind === 'prompt') { input.focus(); input.select(); } else if (okBtn) okBtn.focus(); }, 0);
    });
    const p = queue.then(run, run);
    queue = p.then(() => {}, () => {});
    return p;
  }

  window.boardDialog = {
    alert: (message, options) => open('alert', message, options),
    confirm: (message, options) => open('confirm', message, options),
    prompt: (message, defaultValue = '', options = {}) => open('prompt', message, { ...options, defaultValue }),
    choose: (message, choices = [], options = {}) => open('choose', message, { ...options, choices })
  };

  // 所有 alert() 一律改用白板風格（alert 不需回傳值，可安全替換）
  window.alert = message => { window.boardDialog.alert(message); };
})();
