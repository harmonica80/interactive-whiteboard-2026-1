/**
 * rules-upgrade.js - 把使用中的安全模式白板換成新版資料庫規則
 * 只在老師開啟「教師身分與密碼安全設定」時載入。規則由老師自行到 Firebase 發布，這裡負責檢查與整理資料。
 */
(function (window) {
  'use strict';

  const auth = window.teacherAuthManager;
  const ONLINE_MS = 2 * 60 * 1000;
  const requireTeacher = () => { if (!window.app?.isAdmin) throw new Error('請先登入教師管理後台。'); };
  const read = async path => (await window.rawRef(path).once('value')).val();
  const isOthersOnline = (person, now) => person && now - person.timestamp < ONLINE_MS && person.userId !== window.app.getUserId();

  const rulesUpgrade = {
    /** 檢查更新前的狀態，只讀取、不修改 */
    async check() {
      requireTeacher();
      const me = auth.getActiveTeacherId();
      const [active, classes, teachers] = await Promise.all([auth.dbAuth.isActive(true), read('registered_classes'), auth.loadTeachers()]);
      const codes = Object.keys(classes || {});
      const owner = code => classes[code]?.ownerTeacherId || '';
      const state = {
        active,
        hasPassword: auth.isCustomPasswordProfile(teachers[me]),
        classCount: codes.length,
        unowned: codes.filter(code => owner(code) !== me && auth.canManageOwner(owner(code), teachers))
      };
      if (active) return state;
      const now = Date.now(), prepared = async id => Boolean(teachers[id]?.passwordSalt && await read(`teacher_secrets/${id}`));
      const others = Object.keys(teachers).filter(id => id !== me && auth.isCustomPasswordProfile(teachers[id]));
      const ready = await Promise.all(others.map(prepared));
      state.waitingTeachers = others.filter((id, index) => !ready[index]).map(id => teachers[id].name || '未命名的老師');
      state.prepared = await prepared(me);
      const rooms = await Promise.all(['', ...codes].map(code => read(code ? `classes/${code}/quiz/presence` : 'quiz/presence')));
      state.online = rooms.reduce((total, room) => total + Object.values(room || {}).filter(person => isOthersOnline(person, now)).length, 0);
      return state;
    },

    /** 把尚未綁定老師的班級設為自己的班級 */
    async claimClasses(codes) {
      requireTeacher();
      const teachers = await auth.loadTeachers(), me = auth.getActiveTeacherId(), updates = {};
      for (const code of codes) {
        const owner = await read(`registered_classes/${code}/ownerTeacherId`);
        if (owner !== me && auth.canManageOwner(owner, teachers)) updates[`registered_classes/${code}/ownerTeacherId`] = me;
      }
      if (Object.keys(updates).length) await window.rawRef('/').update(updates);
      return Object.keys(updates).length;
    },

    /** 建立密碼證明，並把各班的真實姓名與備註移到只有老師能讀的位置；可重複執行 */
    async prepare(password, onProgress = () => {}) {
      requireTeacher();
      const me = await auth.dbAuth.prepare(password);
      const classes = await read('registered_classes') || {}, teachers = await auth.loadTeachers();
      const codes = ['', ...Object.keys(classes).filter(code => auth.canManageOwner(classes[code]?.ownerTeacherId, teachers) || classes[code]?.ownerTeacherId === me)];
      let moved = 0;
      for (const [index, code] of codes.entries()) {
        onProgress(index + 1, codes.length);
        moved += await window.app.migrateStudentPrivacy(code);
      }
      return { classes: codes.length - 1, moved };
    },

    async render(host) {
      if (host.dataset.ready) return this.refresh(host);
      window.BoardConnection.loadSecureRules().catch(() => {}); // 先下載，按下複製時才能立即寫入剪貼簿
      host.dataset.ready = 'true';
      const projectId = window.boardTarget?.config?.projectId || '';
      host.innerHTML = `
        <h4>🔒 更新資料庫規則</h4>
        <p>新版規則會由資料庫檢查老師密碼，同學只能新增或修改自己的內容。請在課後進行，約需 10 分鐘。</p>
        <p class="rules-upgrade-status" role="status" data-state>正在檢查…</p>
        <ol data-steps hidden>
          <li><strong>更新前檢查</strong><ul data-checks></ul>
            <button type="button" class="presentation-tool-btn" data-claim hidden></button>
            <button type="button" class="presentation-tool-btn" data-recheck>重新檢查</button></li>
          <li><strong>備份</strong>
            <p>在 <a href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase 主控台</a>開啟這個白板的專案${projectId ? `（專案 ID：<strong>${window.app.escapeHtml(projectId)}</strong>）` : ''}，從左側選單進入 Realtime Database，分別存成兩個檔案：</p>
            <details class="board-guide"><summary>匯出資料</summary><ol>
              <li>停在上方的「資料」頁籤，確認清單最上層是資料庫網址，沒有點進某個項目。</li>
              <li>按清單右上角的「⋮」（三個點），選擇「匯出 JSON」，位置如下圖。
                <div class="board-guide-content"><img src="images/guide/board-setup-export-json.webp" width="670" height="250" loading="lazy" alt="Realtime Database 資料頁籤：先按右上角的三個點，再選擇選單第一項「匯出 JSON」"></div></li>
              <li>把下載的檔案改成好認的名稱，例如「白板資料備份」加上日期。</li></ol>
              <p>檔案內有同學的真實姓名，請存在自己的電腦，不要分享。只有資料遺失或損壞時才需要匯入，匯入會覆蓋整個資料庫。</p></details>
            <details class="board-guide"><summary>儲存目前的規則</summary><ol>
              <li>按上方的「規則」頁籤，在規則文字框內按一下。</li>
              <li>按 Ctrl＋A 全選、Ctrl＋C 複製（Mac 請按 ⌘＋A、⌘＋C）。</li>
              <li>開啟記事本，貼上後存檔。需要還原時，貼回這份規則即可。</li></ol></details>
            <label><input type="checkbox" data-backup> 已備份資料與目前的規則</label></li>
          <li><strong>整理資料</strong>
            <p>輸入目前的老師密碼。系統會準備新的密碼檢查方式，並把各班同學的真實姓名與備註移到只有老師能讀的位置，內容不會改變。</p>
            <form data-prepare><input type="password" class="question-input" autocomplete="current-password" aria-label="目前的老師密碼" placeholder="目前的老師密碼"><button type="submit" class="presentation-tool-btn active">開始整理</button></form>
            <p role="status" data-prepare-status></p></li>
          <li><strong>發布新版規則</strong>
            <p>複製新版規則，到 Firebase 的「規則」頁籤，按 Ctrl＋A 全選原本的內容，貼上新版規則後按「發布」。</p>
            <button type="button" class="presentation-tool-btn active" data-copy>📋 複製新版規則</button>
            <p role="status" data-copy-status></p></li>
          <li><strong>確認是否生效</strong>
            <p>發布後按下按鈕。生效後，老師與同學都要重新整理白板，老師用原本的密碼登入。</p>
            <button type="button" class="presentation-tool-btn active" data-verify>檢查是否生效</button>
            <p role="status" data-verify-status></p></li>
        </ol>
        <p data-active hidden>重新發布規則時，請先複製目前的規則存檔。<br><button type="button" class="presentation-tool-btn" data-copy>📋 複製最新規則</button> <span role="status" data-copy-status></span></p>
        <details class="board-guide"><summary>需要還原時</summary><p>到 Firebase「規則」頁籤貼回備份的舊規則並發布，再重新整理白板。資料與密碼都會保留，可以繼續上課。</p></details>`;
      const find = name => host.querySelector(`[data-${name}]`);
      const say = (name, text) => { find(name).textContent = text; };
      const busy = async (button, task, statusName) => {
        if (button.disabled) return;
        button.disabled = true;
        try { await task(); } catch (error) { console.warn('更新規則:', error); say(statusName, error.message || '處理失敗，請檢查網路後再試一次。'); } finally { button.disabled = false; this.updateButtons(host); }
      };
      find('recheck').addEventListener('click', () => this.refresh(host));
      find('backup').addEventListener('change', () => this.updateButtons(host));
      find('claim').addEventListener('click', event => busy(event.currentTarget, async () => { await this.claimClasses(host.upgradeState.unowned); await this.refresh(host); }, 'state'));
      find('prepare').addEventListener('submit', event => {
        event.preventDefault();
        const input = event.currentTarget.querySelector('input');
        const password = input.value.trim();
        if (!password) { say('prepare-status', '請輸入目前的老師密碼。'); input.focus(); return; }
        busy(event.currentTarget.querySelector('button'), async () => {
          say('prepare-status', '正在確認密碼…');
          const result = await this.prepare(password, (done, total) => say('prepare-status', `正在整理資料（${done}／${total}）…`));
          input.value = '';
          await this.refresh(host);
          say('prepare-status', `整理完成：已檢查 ${result.classes} 個班級${result.moved ? `，移動 ${result.moved} 位同學的資料` : '，沒有需要移動的資料'}。`);
        }, 'prepare-status');
      });
      host.querySelectorAll('[data-copy]').forEach(button => button.addEventListener('click', () => {
        const status = button.parentElement.querySelector('[data-copy-status]');
        button.disabled = true;
        window.BoardConnection.copySecureRules().then(() => { status.textContent = '已複製，請到 Firebase 貼上並發布。'; }, error => { status.textContent = error.message; }).finally(() => { button.disabled = false; this.updateButtons(host); });
      }));
      find('verify').addEventListener('click', event => busy(event.currentTarget, async () => {
        say('verify-status', '正在檢查…');
        if (!(await auth.dbAuth.isActive(true))) { say('verify-status', '目前仍是舊規則。請確認已按下「發布」，再檢查一次。'); return; }
        say('verify-status', '新版規則已生效，正在重新整理頁面，請用原本的密碼登入。');
        window.setTimeout(() => window.location.reload(), 2500);
      }, 'verify-status'));
      await this.refresh(host);
    },

    async refresh(host) {
      const find = name => host.querySelector(`[data-${name}]`);
      const status = find('state');
      try {
        const state = host.upgradeState = await this.check();
        status.textContent = state.active ? '✅ 這個白板已使用新版規則。' : '目前使用舊規則：拿到白板連結的人都能讀寫資料，資料庫不區分老師與同學。';
        find('steps').hidden = state.active;
        find('active').hidden = !state.active;
        if (!state.active) {
          const checks = [
            [state.hasPassword, state.hasPassword ? '已設定老師專屬密碼' : '請先在上方設定老師專屬密碼'],
            [!state.unowned.length, state.unowned.length ? `${state.unowned.length} 個班級尚未綁定老師：${state.unowned.join('、')}` : `${state.classCount} 個班級都有所屬老師`],
            [!state.online, state.online ? `目前還有 ${state.online} 台裝置在線上，請在課後更新` : '目前沒有其他人在線上']
          ];
          if (state.waitingTeachers.length) checks.push([false, `還有其他老師未完成整理：${state.waitingTeachers.join('、')}。請他們先登入並完成步驟 3，更新後才能用原本的密碼登入`]);
          find('checks').replaceChildren(...checks.map(([ok, text]) => Object.assign(document.createElement('li'), { textContent: `${ok ? '✅' : '⚠️'} ${text}` })));
          find('claim').hidden = !state.unowned.length;
          find('claim').textContent = `將 ${state.unowned.length} 個班級設為我的班級`;
          if (state.prepared) find('prepare-status').textContent = '✅ 已整理過。之後若有匯入名冊或新增班級，請再執行一次。';
        }
      } catch (error) {
        console.warn('檢查資料庫規則失敗:', error);
        host.upgradeState = null;
        status.textContent = '目前無法檢查，請檢查網路後再試一次。';
      }
      this.updateButtons(host);
    },

    // 依序完成前面的步驟，才能複製規則
    updateButtons(host) {
      const state = host.upgradeState, backup = host.querySelector('[data-backup]').checked;
      host.querySelector('[data-prepare] button').disabled = !(state?.hasPassword && backup);
      host.querySelector('[data-steps] [data-copy]').disabled = !(state?.prepared && backup);
    }
  };

  window.rulesUpgrade = rulesUpgrade;
})(window);
