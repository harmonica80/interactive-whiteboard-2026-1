(()=>{const a=document.querySelector("[data-board-setup]");if(!a)return;const u=BoardConnection.usesNewRules();document.querySelectorAll("[data-rules-version]").forEach(e=>{e.hidden=e.dataset.rulesVersion==="new"!==u}),a.innerHTML=`
    <h3 class="board-substep-title"><span class="board-substep-marker">B</span>建立修正版白板連結</h3>
    <form>
      <div class="board-mode-row">
        <label class="board-mode-select">連線方式<select name="mode">
          <option value="simple" selected>簡易模式（只貼資料庫網址）</option>
          <option value="secure">安全模式（專案匿名登入）</option>
        </select></label>
        <div class="board-mode-summary">
        <p><strong>簡易模式</strong>　只需資料庫網址，約 3 分鐘完成，適合研習、體驗與一般課堂互動。知道資料庫網址的人，都可能讀取、修改或刪除資料。</p>
        <p><strong>安全模式</strong>　多兩個步驟：啟用匿名登入、貼上 Firebase 網頁應用程式設定。${u?"可擋下只知道資料庫網址的人；老師密碼由資料庫檢查，同學只能新增或修改自己的內容。":"可擋下只知道資料庫網址的人；但拿到白板連結的人仍能讀寫，資料庫不區分老師與同學。"}</p>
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
    </section>`;const w=Array.from(document.querySelectorAll(".board-step-disclosure"));w.forEach(e=>{e.setAttribute("name","board-setup-steps"),e.addEventListener("toggle",()=>{e.open&&w.forEach(s=>{s!==e&&(s.open=!1)})});const t=e.querySelector(".board-collapse-btn");t&&t.addEventListener("click",()=>{e.open=!1;const s=e.querySelector("summary");s.focus({preventScroll:!0}),s.scrollIntoView({behavior:"smooth",block:"start"})})});const h=a.querySelector("form"),{mode:n,config:d,database:C}=h.elements,f=a.querySelector("[data-result]"),o=a.querySelector("[data-status]"),c=a.querySelector("[data-short-url]"),p=a.querySelector("[data-copy-short]"),i=a.querySelector("[data-short-status]"),m=a.querySelector("[data-short-qr]"),v=new Map;let b=0;function q(e,t){e.replaceChildren();try{new QRCode(e,{text:t,width:160,height:160,correctLevel:QRCode.CorrectLevel.L})}catch{e.textContent="無法顯示 QR Code，請使用連結。"}}async function S(e){if(v.has(e))return v.get(e);const t=await fetch("https://is.gd/create.php?format=json&url="+encodeURIComponent(e));if(!t.ok)throw new Error("無法建立短網址");const s=await t.json(),r=new URL(s.shorturl);if(r.protocol!=="https:"||r.hostname!=="is.gd")throw new Error("短網址格式有誤");const l=await fetch("https://is.gd/forward.php?format=json&shorturl="+encodeURIComponent(r.href));if(!l.ok)throw new Error("無法核對短網址");const g=await l.json();if(!g.url||new URL(g.url).href!==new URL(e).href)throw new Error("短網址的目標不一致");return v.set(e,r.href),r.href}async function k(e){const t=a.querySelector("[data-rules]"),s=a.querySelector("[data-copy-rules]"),r=e?"auth != null":!0;if(!e||!u){delete t.dataset.secure,t.value=JSON.stringify({rules:{$node:{".read":r,".write":r}}},null,2),s.disabled=!1;return}if(t.dataset.secure)return;s.disabled=!0,t.value="正在讀取規則…";let l="";try{l=await BoardConnection.loadSecureRules()}catch(g){n.value==="secure"&&(t.value=g.message)}n.value!=="secure"||!l||(t.value=l,t.dataset.secure="true",s.disabled=!1)}function y(){const e=n.value==="secure";a.querySelectorAll("[data-secure-step]").forEach(t=>{t.hidden=!e}),a.querySelector("[data-guide-secure-rule]").hidden=!e,d.required=e,d.disabled=!e,e||a.querySelectorAll("[data-secure-guide]").forEach(t=>{t.open=!1}),a.querySelector("[data-step-rules]").textContent=e?"4":"2",a.querySelector("[data-step-generate]").textContent=e?"5":"3",a.querySelector("[data-step-done]").textContent=e?"步驟 1～4":"步驟 1、2",a.querySelectorAll("[data-new-rules]").forEach(t=>{t.hidden=!(e&&u)}),k(e),b+=1,o.textContent="",i.textContent="",c.value="",p.disabled=!0,m.replaceChildren(),f.hidden=!0}h.addEventListener("input",y),n.addEventListener("change",y),y(),h.addEventListener("submit",async e=>{e.preventDefault();try{const t=BoardConnection.makeLink(n.value,C.value,d.value);a.querySelector("[data-url]").value=t,a.querySelector("[data-open]").href=t,f.hidden=!1,o.textContent="已產生連結。請開啟白板驗證連線。",q(a.querySelector("[data-qr]"),t);const s=++b;c.value="",p.disabled=!0,m.replaceChildren(),i.textContent="正在透過 is.gd 產生短網址…";try{const r=await S(t);if(s!==b)return;c.value=r,p.disabled=!1,i.textContent="",q(m,r)}catch{if(s!==b)return;i.textContent="短網址產生或驗證失敗，請使用上方完整連結。"}}catch(t){f.hidden=!0,o.textContent=t.message}}),a.querySelectorAll("[data-back-config]").forEach(e=>e.addEventListener("click",()=>{d.focus({preventScroll:!0}),d.closest("section").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"start"})})),a.querySelector("[data-copy-rules]").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(a.querySelector("[data-rules]").value),o.textContent="已複製資料庫規則。"}catch{o.textContent="複製失敗，請手動選取上方規則。"}}),p.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(c.value),i.textContent="已複製短網址。"}catch{c.select(),i.textContent="已選取短網址，請使用裝置的複製功能。"}}),a.querySelector("[data-copy]").addEventListener("click",async()=>{const e=a.querySelector("[data-url]");try{await navigator.clipboard.writeText(e.value),o.textContent="已複製白板連結。"}catch{e.select(),o.textContent="已選取連結，請使用裝置的複製功能。"}})})();
