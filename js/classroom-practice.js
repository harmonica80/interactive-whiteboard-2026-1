(() => {
  const key = 'classroom_practice_presets_v1';
  const initialPresets = [1,2,3,5,10,20,30].map(n=>({name:n+' 分鐘',seconds:n*60}));
  const animations = {hourglass:'images/timer/hourglass.gif',clock:'images/timer/clock.gif',candle:'images/timer/candle.gif'};
  const allowed = () => Boolean(window.app && window.app.isAdmin);
  const store = () => window.boardStorage.local;
  const read = name => { try {
    const raw=store().getItem(name); let items=raw ? JSON.parse(raw) : (name===key ? initialPresets.map(v=>({...v})) : []);
    if(name===key && raw && !store().getItem('classroom_timer_defaults_added_v1')) {
      items=[...items,...initialPresets.filter(p=>!items.some(item=>item.seconds===p.seconds))];
      store().setItem(key,JSON.stringify(items));store().setItem('classroom_timer_defaults_added_v1','1');
    }
    return items;
  } catch (_) { return []; } };
  const write = (name, data) => { try { store().setItem(name, JSON.stringify(data)); return true; } catch (_) { alert('無法儲存，請檢查瀏覽器儲存空間。'); return false; } };
  let end = 0, remaining = 0, interval = null, lastSecond = null, audio = null, pip = null, mode = 'idle', configured = 300;
  const $ = id => document.getElementById(id);
  function display(seconds) { seconds = Math.max(0, seconds); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
  function beep(final = false) {
    if (!audio) return;
    try { const osc = audio.createOscillator(), gain = audio.createGain(); osc.type = 'sine'; osc.frequency.value = final ? 880 : 660; gain.gain.setValueAtTime(0.08, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (final ? 0.5 : 0.12)); osc.connect(gain); gain.connect(audio.destination); osc.start(); osc.stop(audio.currentTime + (final ? 0.5 : 0.12)); } catch (_) {}
  }
  function update() {
    if (!allowed()) { stop(); remaining=0; mode='idle'; if ($('practiceTimerFloating')) $('practiceTimerFloating').hidden=true; if (pip && !pip.closed) pip.close(); if ($('practiceTimerModal')?.open) $('practiceTimerModal').close(); return; }
    let seconds = end ? Math.max(0, Math.ceil((end - Date.now()) / 1000)) : (mode==='paused' ? remaining : (mode==='finished' ? 0 : configured));
    if (end && seconds !== lastSecond) { if (seconds <= 10) beep(seconds === 0); lastSecond = seconds; }
    if (end && seconds === 0) { end=0; remaining=0; clearInterval(interval); interval=null; mode='finished'; $('practiceTimerState').textContent='時間到'; if($('practiceTimerFloating'))$('practiceTimerFloating').hidden=true; broadcastTimer(); }
    const text=display(seconds), active=mode==='running'||mode==='paused';
    if(mode!=='idle') { $('practiceTimerMinutes').value=String(Math.floor(seconds/60)).padStart(2,'0'); $('practiceTimerSeconds').value=String(seconds%60).padStart(2,'0'); }
    $('practiceTimerMinutes').readOnly=active; $('practiceTimerSeconds').readOnly=active; $('practiceTimerPresets')?.querySelectorAll('button').forEach(btn=>{btn.disabled=active;});
    const label=mode==='running'?'暫停':mode==='paused'?'繼續':'開始', icon=mode==='running'?'⏸':mode==='paused'?'⏵':'▶';
    const main=$('practiceTimerToggle');if(main)main.textContent=label;
    if ($('practiceTimerFloatingTime')) $('practiceTimerFloatingTime').textContent=text;
    if(pip && !pip.closed) { const t=pip.document.getElementById('pipTime'),btn=pip.document.getElementById('pipToggle');if(t)t.textContent=text;if(btn){btn.textContent=icon;btn.title=label;btn.setAttribute('aria-label',label);} }
  }
  function stop() { clearInterval(interval); interval = null; end = 0; }
  function broadcastTimer() {
    if(!allowed() || !window.app?.db)return;
    const data={mode, endTime:end||0, remaining:mode==='paused'?remaining:0, updatedAt:Date.now()};
    window.app.db.ref('settings/classroomPracticeTimer').set(data).catch(()=>window.app?.showNotification('計時器同步失敗','請檢查網路及資料庫權限，同學可能無法看到倒數。'));
  }
  function attachStudentTimer() {
    if(!window.app?.db)return;
    const ref=window.app.db.ref('settings/classroomPracticeTimer');let state=null, ticker=null;
    const draw=()=>{const box=$('studentPracticeTimer');if(!box)return;const secs=state?.mode==='running'?Math.max(0,Math.ceil((state.endTime-Date.now())/1000)):state?.mode==='paused'?Math.max(0,Number(state.remaining)||0):0;box.hidden=!!window.app?.isAdmin || !state || !['running','paused'].includes(state.mode) || secs<=0;if(!box.hidden)$('studentPracticeTimerText').textContent=display(secs);if(secs<=0 && ticker){clearInterval(ticker);ticker=null;}};
    const listener=ref.on('value',snap=>{state=snap.val();if(ticker){clearInterval(ticker);ticker=null;}draw();if(state?.mode==='running' && state.endTime>Date.now())ticker=setInterval(draw,250);},()=>{const box=$('studentPracticeTimer');if(box)box.hidden=true;});
    window.addEventListener('pagehide',()=>{ref.off('value',listener);if(ticker)clearInterval(ticker);},{once:true});
  }

  let selectedPreset = -1;
  // 常用時間雲端同步：存放於 teachers/<教師代號>/timerPresets，同一位老師在任何裝置登入後台都能使用
  const cloudRef = () => {
    const tid = window.teacherAuthManager?.getActiveTeacherId?.();
    return tid && typeof window.rawRef === 'function' ? window.rawRef(`teachers/${tid}/timerPresets`) : null;
  };
  const normalizePresets = value => (Array.isArray(value) ? value : Object.values(value || {}))
    .filter(item => item && typeof item.name === 'string' && Number.isInteger(Number(item.seconds)) && Number(item.seconds) > 0)
    .map(item => ({ name: item.name.slice(0, 40), seconds: Number(item.seconds) }));
  async function pushCloud(items) {
    const ref = cloudRef(); if (!ref) return;
    try { await ref.set(items); }
    catch (_) { window.app?.showNotification?.('常用時間雲端同步失敗', '已先儲存在此瀏覽器，請檢查網路後再試一次。'); }
  }
  async function pullCloud() {
    const ref = cloudRef(); if (!ref) return;
    try {
      const snap = await ref.once('value');
      if (snap.exists()) {
        const items = normalizePresets(snap.val());
        try { store().setItem(key, JSON.stringify(items)); store().setItem('classroom_timer_defaults_added_v1', '1'); } catch (_) {}
        syncPresets();
      } else {
        // 雲端尚無資料：把此瀏覽器現有的常用時間搬上雲端，之後各裝置共用
        await pushCloud(read(key));
      }
    } catch (_) { /* 離線時沿用此瀏覽器的常用時間 */ }
  }
  function syncPresets() {
    const bar = $('practiceTimerPresets'); if (!bar) return;
    const items = read(key);
    if (selectedPreset >= items.length) selectedPreset = -1;
    bar.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('span'); empty.className = 'practice-preset-empty';
      empty.textContent = '尚無常用時間，可在下方輸入名稱後儲存。'; bar.append(empty); return;
    }
    const active = mode === 'running' || mode === 'paused';
    items.forEach((entry, i) => {
      const chip = document.createElement('span'); chip.className = 'practice-preset-chip' + (i === selectedPreset ? ' is-selected' : '');
      const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'practice-preset-apply'; apply.disabled = active;
      apply.title = `套用「${entry.name}」${display(entry.seconds)}`; apply.setAttribute('aria-pressed', String(i === selectedPreset));
      const name = document.createElement('span'); name.textContent = entry.name;
      const time = document.createElement('small'); time.textContent = display(entry.seconds);
      apply.append(name); if (!/^\s*\d+\s*(分鐘|分|秒)\s*$/.test(entry.name)) apply.append(time); apply.addEventListener('click', () => timer.select(i));
      const del = document.createElement('button'); del.type = 'button'; del.className = 'practice-preset-remove'; del.disabled = active;
      del.textContent = '✕'; del.title = `刪除常用時間「${entry.name}」`; del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => timer.remove(i));
      chip.append(apply, del); bar.append(chip);
    });
  }
  const timer = {
    open() { if (!allowed()) return; syncPresets(); pullCloud(); try { timer.setAnimation(store().getItem('classroom_timer_animation') || 'none'); } catch (_) {} const dialog=$('practiceTimerModal'); if (!dialog.open) dialog.showModal(); update(); },
    setAnimation(value) {
      if (!allowed()) return; const path=animations[value]; const img=$('practiceTimerAnimationImage'); if(img){img.hidden=!path;if(path)img.src=path;}
      const select=$('practiceTimerAnimation');if(select)select.value=path?value:'none';
      try { store().setItem('classroom_timer_animation',path?value:'none'); } catch (_) {}
      if(pip && !pip.closed){const image=pip.document.getElementById('pipAnimation');if(image){image.hidden=!path;if(path)image.src=new URL(path,location.href).href;}}
    },
    toggle() { if (!allowed()) return; if(mode==='running')this.pause();else if(mode==='paused')this.resume();else this.start(); },
    start() {
      if (!allowed()) return; if(mode==='finished'){ $('practiceTimerMinutes').value=Math.floor(configured/60); $('practiceTimerSeconds').value=configured%60; } const m = Number($('practiceTimerMinutes').value), s = Number($('practiceTimerSeconds').value);
      if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || m > 180 || s < 0 || s > 59 || m * 60 + s === 0) { alert('請輸入有效時間：0 至 180 分鐘、0 至 59 秒，且總時間大於 0。'); return; }
      try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (_) {}
      stop(); configured = m * 60 + s; remaining = configured; mode='running'; end = Date.now() + remaining * 1000; lastSecond = null;
      $('practiceTimerState').textContent = '計時中'; $('practiceTimerFloating').hidden = false; broadcastTimer(); update(); interval = setInterval(update, 250);
    },
    pause() { if (!allowed() || !end) return; remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000)); stop(); mode='paused'; $('practiceTimerState').textContent = '已暫停'; broadcastTimer(); update(); },
    resume() { if (!allowed() || end || !remaining) return; if (audio) audio.resume(); mode='running'; end = Date.now() + remaining * 1000; lastSecond = null; $('practiceTimerState').textContent = '計時中'; broadcastTimer(); update(); interval = setInterval(update, 250); },
    reset() { if (!allowed()) return; stop(); remaining = 0; mode='idle'; if($('practiceTimerFloating'))$('practiceTimerFloating').hidden=true; lastSecond = null; $('practiceTimerMinutes').value=String(Math.floor(configured/60)).padStart(2,'0'); $('practiceTimerSeconds').value=String(configured%60).padStart(2,'0'); $('practiceTimerState').textContent = '尚未開始'; broadcastTimer(); update(); },
    save() { if (!allowed()) return; const m = Number($('practiceTimerMinutes').value), s = Number($('practiceTimerSeconds').value), name = $('practiceTimerName').value.trim(); if (!name || !Number.isInteger(m) || !Number.isInteger(s) || m < 0 || m > 180 || s < 0 || s > 59 || !(m * 60 + s)) { alert('請輸入名稱與有效的時間。'); return; } const items = read(key); const idx = items.findIndex(x => x.name === name); if (idx >= 0) items[idx] = {name, seconds:m * 60 + s}; else items.push({name, seconds:m * 60 + s}); selectedPreset = idx >= 0 ? idx : items.length - 1; if (write(key, items)) { syncPresets(); pushCloud(items); } },
    select(index) { if (!allowed() || mode === 'running' || mode === 'paused') return; const item = read(key)[Number(index)]; if (!item) return; selectedPreset = Number(index); $('practiceTimerName').value = item.name; $('practiceTimerMinutes').value = Math.floor(item.seconds / 60); $('practiceTimerSeconds').value = String(item.seconds % 60).padStart(2,'0'); $('practiceTimerMinutes').value=String(Math.floor(item.seconds/60)).padStart(2,'0'); configured=item.seconds; mode='idle'; $('practiceTimerState').textContent='尚未開始'; update(); syncPresets(); },
    remove(index) {
      if (!allowed()) return; const i = Number(index); const target = read(key)[i]; if (!target) return;
      const doRemove = () => {
        const items = read(key); const at = items.findIndex(item => item.name === target.name && item.seconds === target.seconds); if (at < 0) return;
        items.splice(at, 1); if (selectedPreset === at) selectedPreset = -1; else if (selectedPreset > at) selectedPreset -= 1;
        if (write(key, items)) { syncPresets(); pushCloud(items); }
      };
      if (typeof window.app?.showConfirmModal === 'function') {
        window.app.showConfirmModal('🗑️', `刪除常用時間「${target.name}」？`, `時間 ${display(target.seconds)}。刪除後，其他裝置也會一併移除。`, doRemove);
      } else window.boardDialog.confirm(`刪除常用時間「${target.name}」？`, { danger: true }).then(ok => { if (ok) doRemove(); });
    },
    async popout() {
      if (!allowed()) return;
      if (!window.documentPictureInPicture) { alert('此瀏覽器不支援獨立置頂視窗；請使用 Chrome 或 Edge，或使用頁面上的浮動計時器。'); return; }
      try {
        pip = await window.documentPictureInPicture.requestWindow({width: 340, height: 168, preferInitialWindowPlacement: true});
        const d = pip.document; d.title = '課堂計時器'; const style = d.createElement('style');
        const c = getComputedStyle(document.documentElement); for (const name of ['--bg-card','--bg-input','--text-primary','--accent-color','--border-color']) d.documentElement.style.setProperty(name, c.getPropertyValue(name));
        style.textContent = `
          body {
            box-sizing: border-box; margin: 0; min-height: 100vh; padding: 8px;
            display: grid; place-items: center; text-align: center;
            background: var(--bg-card); color: var(--text-primary); font-family: system-ui;
          }
          .timer { display: grid; justify-items: center; gap: 5px; }
          .readout { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 76px; }
          strong { font-size: 58px; line-height: 1; font-variant-numeric: tabular-nums; color: var(--accent-color); }
          p { font-size: 16px; line-height: 1.25; margin: 0; }
          img { width: 72px; height: 72px; object-fit: contain; }
          img[hidden] { display: none; }
          .controls { display: flex; justify-content: center; gap: 6px; }
          button {
            padding: 7px 10px; border: 1px solid var(--border-color); border-radius: 8px;
            background: var(--bg-input); color: var(--text-primary);
            font: 600 14px system-ui; white-space: nowrap; cursor: pointer;
          }
          .mini-toggle { position: fixed; top: 6px; right: 6px; padding: 2px 8px; line-height: 1.2; z-index: 2; }
          /* 最小化：只保留剩餘時間與還原按鈕，視窗縮小後仍維持置頂 */
          body.is-mini { padding: 4px 44px 4px 8px; }
          body.is-mini .timer > p, body.is-mini .controls, body.is-mini img { display: none; }
          body.is-mini .readout { min-height: 0; }
          body.is-mini strong { font-size: 34px; }
          body.is-mini .mini-toggle { top: 50%; transform: translateY(-50%); }
        `;
        d.head.appendChild(style);
        const box=d.createElement('div'), label=d.createElement('p'), value=d.createElement('strong'), settings=d.createElement('button'), picture=d.createElement('img'), controls=d.createElement('div'); label.textContent='⏱️ 課堂計時器'; value.id='pipTime'; picture.id='pipAnimation';picture.alt='計時動畫';picture.hidden=true; controls.className='controls';
        for(const [text,title,method] of [['▶','開始','toggle'],['↺','重設','reset']]){const btn=d.createElement('button');btn.type='button';if(method==='toggle')btn.id='pipToggle';btn.textContent=text;btn.title=title;btn.setAttribute('aria-label',title);btn.addEventListener('click',()=>timer[method]());controls.appendChild(btn);}
        settings.type = 'button';
        settings.textContent = '開啟計時器設定';
        settings.addEventListener('click', () => {
          if (!allowed()) return;
          window.focus();
          timer.open();
        });
        controls.append(settings);
        const readout = d.createElement('div');
        readout.className = 'readout';
        readout.append(picture, value);
        box.className = 'timer';
        box.append(label, readout, controls);
        d.body.appendChild(box);
        // 最小化／還原：縮成小長條暫時讓出畫面，需要時一鍵還原（皆維持置頂）
        const fullSize = { width: pip.outerWidth || 340, height: pip.outerHeight || 200 };
        const miniBtn = d.createElement('button');
        miniBtn.type = 'button';
        miniBtn.className = 'mini-toggle';
        const syncMiniBtn = () => {
          const mini = d.body.classList.contains('is-mini');
          miniBtn.textContent = mini ? '⤢' : '—';
          miniBtn.title = mini ? '還原計時器' : '最小化計時器';
          miniBtn.setAttribute('aria-label', miniBtn.title);
        };
        miniBtn.addEventListener('click', () => {
          const toMini = !d.body.classList.contains('is-mini');
          // resizeTo 以含瀏覽器標題列的外框尺寸計算，因此記錄與還原都用 outerWidth／outerHeight
          if (toMini) { fullSize.width = pip.outerWidth || fullSize.width; fullSize.height = pip.outerHeight || fullSize.height; }
          d.body.classList.toggle('is-mini', toMini);
          syncMiniBtn();
          try { pip.resizeTo(toMini ? 250 : fullSize.width, toMini ? 100 : fullSize.height); } catch (_) {}
        });
        syncMiniBtn();
        d.body.appendChild(miniBtn);
        timer.setAnimation($('practiceTimerAnimation')?.value || 'none');
        update();
      } catch (_) { alert('無法開啟置頂視窗，請確認瀏覽器允許畫中畫視窗。'); }
    }
  };
  window.classroomPracticeTimer=timer;
  document.addEventListener('board-ready', () => {
    syncPresets(); attachStudentTimer();
    for(const id of ['practiceTimerMinutes','practiceTimerSeconds']) { const field=$(id); field.addEventListener('input',()=>{if(mode!=='idle' && mode!=='finished')return; mode='idle'; const m=Number($('practiceTimerMinutes').value),sec=Number($('practiceTimerSeconds').value);if(m>=0&&m<=180&&sec>=0&&sec<=59){configured=m*60+sec; $('practiceTimerState').textContent='尚未開始'; update();}});field.addEventListener('blur',()=>{if(field.value!=='')field.value=String(Number(field.value)).padStart(2,'0');}); }
    try { const value=store().getItem('classroom_timer_animation'); if(value && allowed())timer.setAnimation(value); } catch (_) {}
    const dialog=$('practiceTimerModal');
    dialog.addEventListener('click',event=>{ if(event.target!==dialog)return; const rect=dialog.getBoundingClientRect(); if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) dialog.close(); });
  });
})();
