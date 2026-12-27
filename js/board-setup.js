(() => {
  const host = document.querySelector('[data-board-setup]');
  if (!host) return;
  const newRules = BoardConnection.usesNewRules();
  // 說明文件依目前提供的規則顯示對應內容
  document.querySelectorAll('[data-rules-version]').forEach(el => { el.hidden = (el.dataset.rulesVersion === 'new') !== newRules; });
  host.innerHTML = `
    <h3 class="board-substep-title"><span class="board-substep-marker">B</span>建立修正版白板連結</h3>
    <form>
      <div class="board-mode-row">
        <label class="board-mode-select">連線方式<select name="mode">
          <option value="simple" selected>簡易模式（只貼資料庫網址）</option>
          <option value="secure">安全模式（專案匿名登入）</option>
        </select></label>
        <div class="board-mode-summary">
        <p><strong>簡易模式</strong>　只需資料庫網址，約 3 分鐘完成，適合研習、體驗與一般課堂互動。知道資料庫網址的人，都可能讀取、修改或刪除資料。</p>
        <p><strong>安全模式</strong>　多兩個步驟：啟用匿名登入、貼上 Firebase 網頁應用程式設定。${newRules ? '可擋下只知道資料庫網址的人；老師密碼由資料庫檢查，同學只能新增或修改自己的內容。' : '可擋下只知道資料庫網址的人；但拿到白板連結的人仍能讀寫，資料庫不區分老師與同學。'}</p>
        </div>
      </div>
      <div class="board-data-notice" role="note">
        <strong>⚠️ 兩種模式都請留意</strong>
        <ul>
          <li>請勿存放身分證字號、電話、地址、成績等敏感資料。</li>
          <li>白板連結只提供給自己的學生，不要公開張貼。</li>
          <li>重要的班級資料請定期匯出備份。</li>
        </ul>
      </div>
      <section class="board-step-block">
      <h4 class="board-step-heading"><span class="board-step-num">1</span>貼上 Realtime Database 網址</h4>
      <p class="board-step-desc">在 Firebase 主控台的 Realtime Database 頁面上方，複製以 <code>https://</code> 開頭、<code>firebasedatabase.app</code> 結尾的資料庫網址，貼到下方欄位。</p>
      <label>Realtime Database 網址<input required type="url" name="database" placeholder="https://…firebasedatabase.app"></label>
      </section>
      <section class="board-step-block" data-secure-step hidden>
      <h4 class="board-step-heading"><span class="board-step-num">2</span>請在自己的專案啟用 Authentication 的匿名登入</h4>
      <p class="board-step-desc">在建立好 Realtime Database 的同一個 Firebase 專案中，開啟 Authentication，並啟用「匿名」登入方式。</p>
      <details class="board-guide" data-secure-guide>
        <summary>查看設定啟用匿名登入的操作畫面</summary>
        <div class="board-guide-content">
            <figure><figcaption>1. 在左側選單點選「安全性」，再選擇「Authentication」。</figcaption><img src="images/guide/board-setup-2.webp" alt="在安全性選單中選擇 Authentication" loading="lazy"></figure>
            <figure><figcaption>2. 第一次設定時，點選「開始使用」。若已設定過，請到「登入方式」頁籤。</figcaption><img src="images/guide/board-setup-3.webp" alt="Authentication 首次設定的開始使用按鈕" loading="lazy"></figure>
            <figure><figcaption>3. 在登入資訊提供者中選擇「匿名」。</figcaption><img src="images/guide/board-setup-4.webp" alt="在登入資訊提供者選擇匿名" loading="lazy"></figure>
            <figure><figcaption>4. 開啟「啟用」，再點選「儲存」。</figcaption><img src="images/guide/board-setup-5.webp" alt="啟用匿名登入並儲存" loading="lazy"></figure>
        </div>
      </details>
      </section>
      <section class="board-step-block" data-secure-step hidden>
      <h4 class="board-step-heading"><span class="board-step-num">3</span>貼上 Firebase Web App 網頁應用程式設定</h4>
      <label data-config>Firebase Web App 網頁應用程式設定
        <textarea name="config" rows="6" required placeholder="貼上 Firebase 控制台的 firebaseConfig 物件"></textarea>
      </label>
      <details class="board-guide" data-secure-guide>
        <summary>查看如何取得 Firebase Web App 設定</summary>
        <div class="board-guide-content">
            <figure><figcaption>1. 點選左側「設定」，再進入「專案設定」的「一般」。</figcaption><img src="images/guide/board-setup-6.webp" alt="在設定選單中開啟專案設定一般頁面" loading="lazy"></figure>
            <figure><figcaption>2. 往下找到「您的應用程式」。若尚未新增網頁應用程式，點選網頁圖示 &lt;/&gt;；若已有，選擇現有的網頁應用程式。</figcaption><img src="images/guide/board-setup-7.webp" alt="在您的應用程式選擇新增網頁應用程式" loading="lazy"></figure>
            <figure><figcaption>3. 輸入方便辨識的應用程式名稱，點選「註冊應用程式」。</figcaption><img src="images/guide/board-setup-8.webp" alt="輸入應用程式名稱並註冊應用程式" loading="lazy"></figure>
            <figure><figcaption>4. 複製完整的 <code>const firebaseConfig = { … };</code>，貼到上方欄位。設定中若沒有 databaseURL，系統會使用步驟 1 填入的資料庫網址。<br><button type="button" class="presentation-tool-btn active" data-back-config>⬆️ 返回上方欄位貼上設定</button></figcaption><img src="images/guide/board-setup-config-v2.webp" alt="複製 firebaseConfig 設定物件" loading="lazy"></figure>
            <button type="button" class="presentation-tool-btn active" data-back-config>⬆️ 返回上方欄位貼上設定</button>
        </div>
      </details>
      </section>
      <section class="board-step-block">
      <h4 class="board-step-heading"><span class="board-step-num" data-step-rules>2</span>複製資料庫規則並在 Firebase 發布</h4>
      <ol class="board-step-list">
        <li>按下方「複製資料庫規則」。</li>
        <li>回到 Firebase 主控台，開啟 Realtime Database 的「規則」頁籤。</li>
        <li>刪除編輯區原本的內容，貼上剛才複製的規則，再按「發布」。</li>
      </ol>
      <details data-guide-secure-rule class="board-guide" hidden><summary>查看發布資料庫規則的操作畫面</summary><div class="board-guide-content">
        <h3>發布資料庫規則</h3>
        <p>在 Firebase 選擇 Realtime Database 的「規則」頁籤。按下方「複製資料庫規則」，貼到規則編輯區後，再點選「發布」。</p>
        <figure><figcaption>1. 請使用下方安全模式產生的規則。</figcaption><img src="images/guide/board-setup-secure-rules.webp" alt="Realtime Database 規則頁面，貼上匿名登入規則後按發布" loading="lazy"></figure>
      </div></details>
      <p class="board-step-desc" data-new-rules hidden>規則內容較長，請用下方按鈕複製，不需要逐行檢查或修改。操作畫面中的規則文字僅供參考，請以複製的內容為準。</p>
      <label>資料庫規則<textarea data-rules rows="8" readonly aria-label="資料庫規則"></textarea></label>
      <div class="board-rule-action"><button type="button" data-copy-rules class="presentation-tool-btn">📋 複製資料庫規則</button></div>
      </section>
      <section class="board-step-block">
      <h4 class="board-step-heading"><span class="board-step-num" data-step-generate>3</span>產生老師專屬的即時互動白板連結</h4>
      <p class="board-step-desc">完成<span data-step-done>步驟 1、2</span> 後按下按鈕，系統會產生你專屬的白板連結與 QR Code。請保存這個連結，之後上課都從這個連結進入。</p>
      <div class="board-generate">
        <button type="submit" class="presentation-tool-btn">🚀 產生老師專屬的即時互動白板連結</button>
      </div>
      <div class="board-data-notice" role="note" data-new-rules hidden>
        <strong>🔐 把連結提供給同學之前，請先設定老師密碼</strong>
        <ol>
          <li>開啟剛產生的白板，從右下角「💡 燈泡」進入「管理後台」。</li>
          <li>輸入 <code>1234</code>，畫面會請你設定姓名與密碼（至少 8 碼，建議 10 碼以上）。</li>
          <li>設定完成後，再把連結或 QR Code 提供給同學。</li>
        </ol>
        <p>尚未設定密碼前，拿到連結的人都可能搶先設定。每個白板由第一位設定密碼的老師管理，之後不開放新增其他老師。</p>
      </div>
      </section>
      <p role="status" data-status></p>
    </form>
    <details class="board-guide" data-new-rules hidden>
      <summary>已經有安全模式的白板，要換成新版規則</summary>
      <div class="board-guide-content">
        <p>原有的白板連結可以繼續使用，不需要重新產生。請不要直接貼上新版規則，先在白板內整理資料：</p>
        <ol class="board-step-list">
          <li>開啟原本的白板，登入「管理後台」。</li>
          <li>進入「系統設定」的「教師身分與密碼安全設定」，找到「更新資料庫規則」。</li>
          <li>依畫面順序完成檢查、備份、整理資料與發布。</li>
        </ol>
      </div>
    </details>
    <section class="board-link-result" data-result hidden>
      <div class="board-qr-grid">
        <div class="board-qr-card">
          <div class="board-qr-title">🌐 原始長連結 QR Code</div>
          <div class="board-qr-image" data-qr></div>
        </div>
        <div class="board-qr-card board-qr-card-accent">
          <div class="board-qr-title">⚡ 專屬短網址 QR Code</div>
          <div class="board-qr-image" data-short-qr></div>
        </div>
      </div>
      <label class="board-link-label">🌐 原始長連結</label>
      <div class="board-link-row">
        <input readonly data-url aria-label="原始長連結">
        <button type="button" data-copy class="presentation-tool-btn">📋 複製長連結</button>
      </div>
      <label class="board-link-label board-link-label-accent">⚡ 專屬短網址（推薦手機輸入或掃描）</label>
      <div class="board-link-row">
        <input readonly data-short-url aria-label="專屬短網址" placeholder="正在產生短網址…">
        <button type="button" data-copy-short class="presentation-tool-btn active" disabled>📋 複製短網址</button>
      </div>
      <p data-short-status role="status"></p>
      <a data-open class="presentation-tool-btn">開啟修正版白板</a>
    </section>`;
  const steps = Array.from(document.querySelectorAll('.board-step-disclosure'));
  steps.forEach((step) => {
    step.setAttribute('name', 'board-setup-steps');
    step.addEventListener('toggle', () => {
      if (step.open) steps.forEach(other => { if (other !== step) other.open = false; });
    });
    const button = step.querySelector('.board-collapse-btn');
    if (!button) return;
    button.addEventListener('click', () => {
      step.open = false;
      const summary = step.querySelector('summary');
      summary.focus({ preventScroll: true });
      summary.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  const form = host.querySelector('form');
  const { mode, config, database } = form.elements;
  const result = host.querySelector('[data-result]');
  const status = host.querySelector('[data-status]');
  const shortInput = host.querySelector('[data-short-url]');
  const shortButton = host.querySelector('[data-copy-short]');
  const shortStatus = host.querySelector('[data-short-status]');
  const shortQr = host.querySelector('[data-short-qr]');
  const shortCache = new Map();
  let generation = 0;

  function drawQr(container, text) {
    container.replaceChildren();
    try {
      new QRCode(container, { text, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.L });
    } catch {
      container.textContent = '無法顯示 QR Code，請使用連結。';
    }
  }

  async function createShortUrl(url) {
    if (shortCache.has(url)) return shortCache.get(url);
    const response = await fetch('https://is.gd/create.php?format=json&url=' + encodeURIComponent(url));
    if (!response.ok) throw new Error('無法建立短網址');
    const data = await response.json();
    const shortUrl = new URL(data.shorturl);
    if (shortUrl.protocol !== 'https:' || shortUrl.hostname !== 'is.gd') throw new Error('短網址格式有誤');
    const lookup = await fetch('https://is.gd/forward.php?format=json&shorturl=' + encodeURIComponent(shortUrl.href));
    if (!lookup.ok) throw new Error('無法核對短網址');
    const resolved = await lookup.json();
    if (!resolved.url || new URL(resolved.url).href !== new URL(url).href) throw new Error('短網址的目標不一致');
    shortCache.set(url, shortUrl.href);
    return shortUrl.href;
  }
  // 簡易模式與舊版安全模式的規則很短，直接產生；新版規則較長，選擇安全模式時才下載
  async function showRules(secure) {
    const field = host.querySelector('[data-rules]'), copy = host.querySelector('[data-copy-rules]');
    const access = secure ? 'auth != null' : true;
    if (!secure || !newRules) {
      delete field.dataset.secure;
      field.value = JSON.stringify({ rules: { '$node': { '.read': access, '.write': access } } }, null, 2);
      copy.disabled = false;
      return;
    }
    if (field.dataset.secure) return;
    copy.disabled = true;
    field.value = '正在讀取規則…';
    let text = '';
    try { text = await BoardConnection.loadSecureRules(); } catch (error) { if (mode.value === 'secure') field.value = error.message; }
    if (mode.value !== 'secure' || !text) return;
    field.value = text;
    field.dataset.secure = 'true';
    copy.disabled = false;
  }

  function refresh() {
    const secure = mode.value === 'secure';
    host.querySelectorAll('[data-secure-step]').forEach(el => { el.hidden = !secure; });
    host.querySelector('[data-guide-secure-rule]').hidden = !secure;
    config.required = secure;
    config.disabled = !secure;
    if (!secure) host.querySelectorAll('[data-secure-guide]').forEach(el => { el.open = false; });
    host.querySelector('[data-step-rules]').textContent = secure ? '4' : '2';
    host.querySelector('[data-step-generate]').textContent = secure ? '5' : '3';
    host.querySelector('[data-step-done]').textContent = secure ? '步驟 1～4' : '步驟 1、2';
    host.querySelectorAll('[data-new-rules]').forEach(el => { el.hidden = !(secure && newRules); });
    showRules(secure);
    generation += 1;
    status.textContent = '';
    shortStatus.textContent = '';
    shortInput.value = '';
    shortButton.disabled = true;
    shortQr.replaceChildren();
    result.hidden = true;
  }
  form.addEventListener('input', refresh);
  mode.addEventListener('change', refresh);
  refresh();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const url = BoardConnection.makeLink(mode.value, database.value, config.value);
      host.querySelector('[data-url]').value = url;
      host.querySelector('[data-open]').href = url;
      result.hidden = false;
      status.textContent = '已產生連結。請開啟白板驗證連線。';
      drawQr(host.querySelector('[data-qr]'), url);
      const requestId = ++generation;
      shortInput.value = '';
      shortButton.disabled = true;
      shortQr.replaceChildren();
      shortStatus.textContent = '正在透過 is.gd 產生短網址…';
      try {
        const shortUrl = await createShortUrl(url);
        if (requestId !== generation) return;
        shortInput.value = shortUrl;
        shortButton.disabled = false;
        shortStatus.textContent = '';
        drawQr(shortQr, shortUrl);
      } catch (error) {
        if (requestId !== generation) return;
        shortStatus.textContent = '短網址產生或驗證失敗，請使用上方完整連結。';
      }
    } catch (error) { result.hidden = true; status.textContent = error.message; }
  });
  // 看完取得設定的說明後，回到上方欄位並直接可以貼上
  host.querySelectorAll('[data-back-config]').forEach(button => button.addEventListener('click', () => {
    config.focus({ preventScroll: true });
    config.closest('section').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
  host.querySelector('[data-copy-rules]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(host.querySelector('[data-rules]').value);
      status.textContent = '已複製資料庫規則。';
    } catch {
      status.textContent = '複製失敗，請手動選取上方規則。';
    }
  });
  shortButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shortInput.value);
      shortStatus.textContent = '已複製短網址。';
    } catch {
      shortInput.select();
      shortStatus.textContent = '已選取短網址，請使用裝置的複製功能。';
    }
  });
  host.querySelector('[data-copy]').addEventListener('click', async () => {
    const input = host.querySelector('[data-url]');
    try {
      await navigator.clipboard.writeText(input.value);
      status.textContent = '已複製白板連結。';
    } catch {
      input.select();
      status.textContent = '已選取連結，請使用裝置的複製功能。';
    }
  });
})();