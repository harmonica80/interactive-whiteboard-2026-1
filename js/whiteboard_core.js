/**
 * 同步共編白板核心引擎 (Collaborative Whiteboard Engine)
 * 支援多白板、分頁、學生編輯權限控管、他人物件移動保護、作者姓名標籤、剪貼簿貼上文字便利貼/圖片、PDF 頁面解析選取插入與整齊排版。
 */

(function () {
  'use strict';

  // ===== 使用者身分與角色 =====
  const urlParams = new URLSearchParams(window.location.search);
  let isTeacherOverride = null;

  function isTeacherUser() {
    // 老師身分只以管理後台的登入狀態為準，不採用網址參數
    const parentApp = window.parent !== window ? window.parent.app : null;
    if (parentApp) return Boolean(parentApp.isAdmin);
    if (isTeacherOverride !== null) return isTeacherOverride;
    // 單獨開啟白板：沿用本分頁保留的老師登入記錄
    try {
      const session = JSON.parse(window.boardStorage.session.getItem('wb_admin_session_v1') || 'null');
      return Boolean(session?.isAdmin && Date.now() - session.lastActiveAt < 90 * 60 * 1000);
    } catch (e) { return false; }
  }

  let persistentUid = (
    (window.parent && window.parent.app && typeof window.parent.app.getUserId === 'function' && window.parent.app.getUserId()) ||
    urlParams.get('uid') ||
    window.boardStorage.local.getItem('whiteboard_uid') ||
    window.boardStorage.session.getItem('whiteboard_uid') ||
    ('u_' + Math.random().toString(36).substring(2, 9))
  );
  try {
    window.boardStorage.local.setItem('whiteboard_uid', persistentUid);
    window.boardStorage.session.setItem('whiteboard_uid', persistentUid);
  } catch (e) {}

  let myClientId = persistentUid;
  let myPresenceKey = 'u_' + persistentUid;

  // 同學在主頁面用座號或原本名稱登入後，白板同步換成同一個代號，作品才會算在同一位同學名下
  function changeIdentity(uid) {
    if (!uid || uid === persistentUid) return;
    persistentUid = myClientId = uid;
    try {
      window.boardStorage.local.setItem('whiteboard_uid', uid);
      window.boardStorage.session.setItem('whiteboard_uid', uid);
    } catch (e) {}
    if (myPresenceRef) {
      myPresenceRef.onDisconnect().cancel();
      myPresenceRef.remove().catch(() => {});
    }
    myPresenceKey = 'u_' + uid;
    if (roomRef) {
      myPresenceRef = roomRef.child('presence').child(myPresenceKey);
      myPresenceRef.onDisconnect().remove();
    }
    checkMyLockStatus();
  }

  let myName = (
    urlParams.get('name') ||
    (window.parent && window.parent.app && typeof window.parent.app.getCurrentUserName === 'function' && window.parent.app.getCurrentUserName()) ||
    window.boardStorage.local.getItem('user_nickname') ||
    window.boardStorage.local.getItem('user_name') ||
    (isTeacherUser() ? '老師' : '同學')
  ).trim();

  // 監聽來自母頁面的身分與權限更新
  window.addEventListener('message', (e) => {
    // 只接受同源父頁面的狀態通知；實際資料權限仍由資料庫規則控制。
    if (window.parent === window || e.source !== window.parent || e.origin !== window.location.origin || !e.data) return;
    if (e.data.type === 'UPDATE_ADMIN_STATUS') {
      isTeacherOverride = !!e.data.isAdmin;
      if (e.data.userName) {
        myName = e.data.userName;
      }
      changeIdentity(e.data.userId);
      applySettingsUI();
      checkMyLockStatus();
      if (state.canvases) { renderCanvasSelector(); renderPagesTabs(); }
      renderParticipantsList();
      if (typeof updateMyPresence === 'function') {
        updateMyPresence();
      }
    }
  });

  // ===== 狀態管理 =====
  const state = {
    activeCanvasId: 'main',
    activePageId: 'page_1',
    canvases: {
      main: { id: 'main', name: '主白板', pages: ['page_1'] }
    },
    objects: {}, // 當前頁面物件: { [id]: obj }
    settings: {
      studentCanEdit: true,
      canMoveOthers: true,
      followTeacher: true,
      showAuthorBadge: true,
      studentCanManagePages: false, // 學生增減畫布與頁數權限 (Item 7，預設為否)
      activeCanvasId: 'main',
      activePageId: 'page_1'
    },
    currentTool: 'select', // select, pen, highlighter, rect, circle, line, arrow, text, sticky, hand, eraser
    currentColor: '#2563eb', // 工具列預設顏色改為藍色 (Item 4)
    highlighterColor: '#eab308', // 螢光筆獨立記住顏色，預設黃色
    currentStrokeWidth: 4,
    showAuthorBadge: true,
    view: { x: 0, y: 0, zoom: 1 },
    selectedObjIds: [],
    get selectedObjId() {
      return (this.selectedObjIds && this.selectedObjIds[0]) || null;
    },
    set selectedObjId(id) {
      this.selectedObjIds = id ? [id] : [];
    },
    isPanning: false,
    panStart: { x: 0, y: 0 },
    isMarqueeSelecting: false,
    marqueeStart: { x: 0, y: 0 },
    activeDrawing: null,
    onlineUsers: {},
    lockedStudents: {}, // 遭個別鎖定編輯之學生名單 (Item 8)
    isIndividuallyLocked: false,
    individualLockUntil: null
  };

  // ===== DOM 參照 =====
  const els = {
    canvasViewport: document.getElementById('canvasViewport'),
    canvasWorld: document.getElementById('canvasWorld'),
    svgLayer: document.getElementById('svgLayer'),
    htmlLayer: document.getElementById('htmlLayer'),
    floatingToolbar: document.getElementById('floatingToolbar'),
    canvasSelect: document.getElementById('canvasSelect'),
    pagesTabs: document.getElementById('pagesTabs'),
    btnAddCanvas: document.getElementById('btnAddCanvas'),
    btnRenameCanvas: document.getElementById('btnRenameCanvas'),
    btnDeleteCanvas: document.getElementById('btnDeleteCanvas'),
    btnAddPage: document.getElementById('btnAddPage'),
    btnTemplates: document.getElementById('btnTemplates'),
    templateMenu: document.getElementById('templateMenu'),
    templateList: document.getElementById('templateList'),
    btnRemoveTemplate: document.getElementById('btnRemoveTemplate'),
    btnCloseTemplates: document.getElementById('btnCloseTemplates'),
    templateLayer: document.getElementById('templateLayer'),
    templateEditable: document.getElementById('templateEditable'),
    templateEditableRow: document.getElementById('templateEditableRow'),
    btnToggleStudentPages: document.getElementById('btnToggleStudentPages'),
    btnUndo: document.getElementById('btnUndo'),
    btnRedo: document.getElementById('btnRedo'),
    // 右下角縮放與白板小地圖導航 (Item 5)
    canvasMinimapWidget: document.getElementById('canvasMinimapWidget'),
    btnZoomIn: document.getElementById('btnZoomIn'),
    btnZoomOut: document.getElementById('btnZoomOut'),
    btnZoomReset: document.getElementById('btnZoomReset'),
    zoomVal: document.getElementById('zoomVal'),
    btnToggleMinimap: document.getElementById('btnToggleMinimap'),
    minimapBody: document.getElementById('minimapBody'),
    minimapCanvas: document.getElementById('minimapCanvas'),
    minimapViewportRect: document.getElementById('minimapViewportRect'),
    btnToggleStudentEdit: document.getElementById('btnToggleStudentEdit'),
    btnToggleMoveOthers: document.getElementById('btnToggleMoveOthers'),
    btnFollowMode: document.getElementById('btnFollowMode'),
    btnSummonAll: document.getElementById('btnSummonAll'),
    btnExport: document.getElementById('btnExport'),
    btnToggleDrawer: document.getElementById('btnToggleDrawer'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    btnClearOrEnd: document.getElementById('btnClearOrEnd'),
    btnCloseWhiteboard: document.getElementById('btnCloseWhiteboard'),
    btnToggleAuthorBadge: document.getElementById('btnToggleAuthorBadge'),
    colorCurrentDot: document.getElementById('colorCurrentDot'),
    colorPalette: document.getElementById('colorPalette'),
    strokeSizeSelect: document.getElementById('strokeSizeSelect'),
    participantsDrawer: document.getElementById('participantsDrawer'),
    userCount: document.getElementById('userCount'),
    userList: document.getElementById('userList'),
    readonlyBanner: document.getElementById('readonlyBanner'),
    offlineBanner: document.getElementById('offlineBanner'),
    // Guide Modal
    btnHelpGuide: document.getElementById('btnHelpGuide'),
    guideModal: document.getElementById('guideModal'),
    btnCloseGuideModal: document.getElementById('btnCloseGuideModal'),
    btnConfirmGuide: document.getElementById('btnConfirmGuide'),
    // PDF Modal
    pdfModal: document.getElementById('pdfModal'),
    btnClosePdfModal: document.getElementById('btnClosePdfModal'),
    btnCancelPdf: document.getElementById('btnCancelPdf'),
    btnConfirmInsertPdf: document.getElementById('btnConfirmInsertPdf'),
    pdfTotalPages: document.getElementById('pdfTotalPages'),
    pdfSelectAll: document.getElementById('pdfSelectAll'),
    pdfResolution: document.getElementById('pdfResolution'),
    pdfCustomWidth: document.getElementById('pdfCustomWidth'),
    pdfCustomWidthWrap: document.getElementById('pdfCustomWidthWrap'),
    // Student Lock Modal (Item 8)
    studentLockModal: document.getElementById('studentLockModal'),
    lockStudentTargetName: document.getElementById('lockStudentTargetName'),
    btnCloseStudentLockModal: document.getElementById('btnCloseStudentLockModal'),
    btnCancelStudentLockModal: document.getElementById('btnCancelStudentLockModal'),
    lockStudentStatusBox: document.getElementById('lockStudentStatusBox'),
    lockStudentStatusText: document.getElementById('lockStudentStatusText'),
    btnUnlockStudentDirect: document.getElementById('btnUnlockStudentDirect'),
    pdfSelectedBadge: document.getElementById('pdfSelectedBadge'),
    pdfThumbnailGrid: document.getElementById('pdfThumbnailGrid'),
    btnInsertPdf: document.getElementById('btnInsertPdf'),
    btnInsertImage: document.getElementById('btnInsertImage'),
    btnTrashCanvas: document.getElementById('btnTrashCanvas'),
    imageFileInput: document.getElementById('imageFileInput'),
    pdfFileInput: document.getElementById('pdfFileInput'),
    // Selection Marquee & Floating Action Bar
    selectionMarquee: document.getElementById('selectionMarquee'),
    wbTransformOverlay: document.getElementById('wbTransformOverlay'),
    wbHoverBox: document.getElementById('wbHoverBox'),
    selectionActionBar: document.getElementById('selectionActionBar'),
    groupMultiAlign: document.getElementById('groupMultiAlign'),
    btnResetRotation: document.getElementById('btnResetRotation'),
    btnResetCrop: document.getElementById('btnResetCrop'),
    btnLayerFront: document.getElementById('btnLayerFront'),
    btnLayerForward: document.getElementById('btnLayerForward'),
    btnLayerBackward: document.getElementById('btnLayerBackward'),
    btnLayerBack: document.getElementById('btnLayerBack'),
    btnAlignLeft: document.getElementById('btnAlignLeft'),
    btnAlignCenter: document.getElementById('btnAlignCenter'),
    btnAlignRight: document.getElementById('btnAlignRight'),
    btnAlignTop: document.getElementById('btnAlignTop'),
    btnAlignMiddle: document.getElementById('btnAlignMiddle'),
    btnAlignBottom: document.getElementById('btnAlignBottom'),
    btnDistributeH: document.getElementById('btnDistributeH'),
    btnDistributeV: document.getElementById('btnDistributeV'),
    btnActionCopy: document.getElementById('btnActionCopy'),
    btnActionDelete: document.getElementById('btnActionDelete'),
    // Export Modal (Item 6, 如圖 5)
    exportModal: document.getElementById('exportModal'),
    btnCloseExportModal: document.getElementById('btnCloseExportModal'),
    btnCancelExportModal: document.getElementById('btnCancelExportModal'),
    btnExportPdf: document.getElementById('btnExportPdf'),
    btnExportPng: document.getElementById('btnExportPng'),
    btnExportZip: document.getElementById('btnExportZip'),
    btnExportFullZip: document.getElementById('btnExportFullZip'),
    btnExportJson: document.getElementById('btnExportJson'),
    btnImportJson: document.getElementById('btnImportJson'),
    jsonFileInput: document.getElementById('jsonFileInput'),
    // 白板雲端歷程檔案庫
    btnCloudArchive: document.getElementById('btnCloudArchive'),
    btnOpenCloudArchiveFromExport: document.getElementById('btnOpenCloudArchiveFromExport'),
    whiteboardArchiveModal: document.getElementById('whiteboardArchiveModal'),
    btnCloseWbArchiveModal: document.getElementById('btnCloseWbArchiveModal'),
    btnSaveCurrentWbToCloud: document.getElementById('btnSaveCurrentWbToCloud'),
    btnArchiveExportJson: document.getElementById('btnArchiveExportJson'),
    btnArchiveImportJson: document.getElementById('btnArchiveImportJson'),
    btnRefreshWbArchives: document.getElementById('btnRefreshWbArchives'),
    wbArchiveCountBadge: document.getElementById('wbArchiveCountBadge'),
    wbArchiveSearchInput: document.getElementById('wbArchiveSearchInput'),
    wbArchiveListContainer: document.getElementById('wbArchiveListContainer'),
    wbArchiveLoadChoiceModal: document.getElementById('wbArchiveLoadChoiceModal'),
    btnCloseWbLoadChoiceModal: document.getElementById('btnCloseWbLoadChoiceModal'),
    wbLoadChoiceArchiveTitle: document.getElementById('wbLoadChoiceArchiveTitle'),
    btnConfirmLoadEdit: document.getElementById('btnConfirmLoadEdit'),
    btnConfirmLoadReadonly: document.getElementById('btnConfirmLoadReadonly'),
    btnCancelLoadChoice: document.getElementById('btnCancelLoadChoice')
  };

  // ===== 班級代碼同步 =====
  if (!window.currentClassCode) {
    if (window.parent && window.parent.currentClassCode) {
      window.currentClassCode = window.parent.currentClassCode;
    } else if (window.ClassRoomManager && typeof window.ClassRoomManager.getActiveClassCode === 'function') {
      window.currentClassCode = window.ClassRoomManager.getActiveClassCode();
    }
  }

  // ===== Firebase 資料庫參照 =====
  let db = window.db;
  let roomRef = null;
  let objectsRef = null;
  let myPresenceRef = null;
  let archivesRef = null;

  // ===== 老師筆跡即時預覽 =====
  // 只有老師的鉛筆與螢光筆邊寫邊送，每 0.3 秒送一次新增線段；同學畫完一筆才送出，以節省流量
  const LIVE_STROKE_INTERVAL_MS = 300;
  const liveStrokeKey = 't_' + Math.random().toString(36).slice(2, 10); // 每個分頁獨立，老師的投影端也看得到平板端筆跡
  let liveRef = null;
  let liveTimer = null;
  let liveSentCount = 0;
  let liveSegmentIndex = 0;
  let liveDisconnectArmed = false;

  // ===== 連線狀態與待送出的內容 =====
  let isBoardConnected = false;
  let hasConnectedOnce = false;
  let offlineBannerTimer = null;
  let pendingWrites = 0;
  const archiveBank = {};
  window.whiteboardArchives = archiveBank;
  if (window.parent) {
    window.parent.whiteboardArchives = archiveBank;
  }
  let teacherPageShared = false;
  let archiveSearchQuery = '';
  let pendingLoadArchiveId = null;

  function getArchivesRef() {
    if (db) {
      return db.ref('whiteboard_archives');
    }
    if (window.parent && window.parent.db) {
      return window.parent.db.ref('whiteboard_archives');
    }
    return null;
  }

  function updateMyPresence() {
    if (!myPresenceRef) return;
    myPresenceRef.set({
      id: myPresenceKey,
      uid: persistentUid,
      name: myName,
      role: isTeacherUser() ? 'teacher' : 'student',
      canvasId: state.activeCanvasId,
      pageId: state.activePageId,
      // 記下寫入的裝置：同一台裝置換成另一位同學時，才能移除原本的線上記錄
      device: window.boardTarget?.mode === 'secure' ? window.firebaseAuth?.currentUser?.uid || null : null,
      lastActive: firebase.database.ServerValue.TIMESTAMP
    });
  }

  function initFirebase() {
    if (!db) {
      console.warn('Firebase DB not available. Operating in local mode.');
      return;
    }

    roomRef = db.ref('whiteboard_v2');

    // 雲端歷程檔案庫改為按需抓取 (On-Demand)，不再於初始載入時無條件全量監聽，節省巨量頻寬
    archivesRef = getArchivesRef();

    // 學生端動態同步至老師當前畫布與分頁
    function syncStudentToTeacherView() {
      if (isTeacherUser() || !state.settings.followTeacher) return;

      let targetCanvasId = null;
      let targetPageId = null;

      // 優先跟隨在線活躍老師的 Presence (最即時精確)
      if (state.onlineUsers) {
        const now = Date.now();
        const onlineTeacher = Object.values(state.onlineUsers).find(u => 
          u && u.role === 'teacher' && u.canvasId && (now - (u.lastActive || 0) < 60000)
        );
        if (onlineTeacher) {
          targetCanvasId = onlineTeacher.canvasId;
          targetPageId = onlineTeacher.pageId || 'page_1';
        }
      }

      // 若無活躍在線老師，以 settings.activeCanvasId 與 activePageId 為備用
      if (!targetCanvasId) {
        targetCanvasId = state.settings.activeCanvasId || 'main';
        targetPageId = state.settings.activePageId || 'page_1';
      }

      // 防呆檢查：確認目標畫布存在於 state.canvases 中，不存在則退回主白板
      if (state.canvases && Object.keys(state.canvases).length > 0) {
        if (!state.canvases[targetCanvasId]) {
          targetCanvasId = state.canvases['main'] ? 'main' : Object.keys(state.canvases)[0];
          targetPageId = (state.canvases[targetCanvasId]?.pages?.[0]) || 'page_1';
        }
      }

      if (targetCanvasId && (state.activeCanvasId !== targetCanvasId || state.activePageId !== targetPageId)) {
        switchCanvasAndPage(targetCanvasId, targetPageId, false);
      }
    }

    // 1. 同步全域設定 (權限、當前畫布、頁面)
    roomRef.child('settings').on('value', (snap) => {
      const val = snap.val();
      if (!val) return;
      Object.assign(state.settings, val);
      state.showAuthorBadge = state.settings.showAuthorBadge !== false;
      applySettingsUI();
      renderCanvasSelector();
      renderPagesTabs();

      // 老師端進入若開啟全班跟隨，將目前畫布與分頁同步至 settings；
      // 只在進入時做一次，否則老師的兩台裝置停在不同頁面時會不斷互相覆寫
      if (isTeacherUser() && state.settings.followTeacher && !teacherPageShared) {
        teacherPageShared = true;
        if (state.activeCanvasId && state.activePageId) {
          roomRef.child('settings').update({
            activeCanvasId: state.activeCanvasId,
            activePageId: state.activePageId
          });
        }
      }

      // 學生端執行跟隨同步
      syncStudentToTeacherView();
    });

    // 2. 同步畫布清單
    roomRef.child('canvases').on('value', (snap) => {
      const val = snap.val();
      if (!val) return;
      state.canvases = val;
      renderCanvasSelector();
      renderPagesTabs();
      syncStudentToTeacherView();
    });

    // 3. 同步一鍵召集全班事件
    roomRef.child('summon').on('value', (snap) => {
      const val = snap.val();
      if (!val || !val.ts) return;
      if (!isTeacherUser() && (Date.now() - val.ts < 5000)) {
        switchCanvasAndPage(val.canvasId, val.pageId, false);
      }
    });

    // 4. 個別學生鎖定名單監聽 (Item 8)
    roomRef.child('lockedStudents').on('value', (snap) => {
      state.lockedStudents = snap.val() || {};
      checkMyLockStatus();
      renderParticipantsList();
    });

    // 單獨開啟白板時，自行登記「這台裝置＝這位同學」；嵌在主頁面時由主頁面登記
    const device = window.parent === window && window.boardTarget?.mode === 'secure' && window.firebaseAuth?.currentUser?.uid;
    if (device) db.ref('device_links').child(device).set({ uid: persistentUid, at: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});

    // 5. 線上參與者 (Presence)
    myPresenceRef = roomRef.child('presence').child(myPresenceKey);
    updateMyPresence();
    myPresenceRef.onDisconnect().remove();
    setupConnectionNotice();

    // 每 40 秒定時發送心跳維護在線狀態
    setInterval(() => {
      if (roomRef) {
        myPresenceRef.child('lastActive').set(firebase.database.ServerValue.TIMESTAMP);
      }
    }, 40000);

    roomRef.child('presence').on('value', (snap) => {
      state.onlineUsers = snap.val() || {};
      renderParticipantsList();
      syncStudentToTeacherView();
    });

    // 綁定當前畫布頁面的即時物件監聽
    bindCurrentPageObjects();
  }

  // ===== 斷線提示 =====
  function trackWrite(promise) {
    pendingWrites++;
    renderOfflineBanner();
    return promise.catch(err => {
      console.error('Firebase object sync error:', err);
      flashToast(/permission/i.test(String(err?.code || err?.message || err))
        ? '🔒 老師目前沒有開放這項操作，內容沒有儲存' : '⚠️ 有內容沒有儲存成功，請檢查網路後再試一次');
    }).finally(() => {
      pendingWrites = Math.max(0, pendingWrites - 1);
      renderOfflineBanner();
    });
  }

  function renderOfflineBanner() {
    const banner = els.offlineBanner;
    if (!banner || banner.style.display !== 'block') return;
    banner.textContent = pendingWrites > 0
      ? `📡 網路中斷，有 ${pendingWrites} 項內容還沒送出。請不要關閉或重新整理頁面，連線後會自動送出。`
      : '📡 網路中斷，正在重新連線。可以繼續書寫，連線後會自動送出。';
  }

  function setupConnectionNotice() {
    const showBanner = () => {
      if (!els.offlineBanner || isBoardConnected) return;
      els.offlineBanner.style.display = 'block';
      renderOfflineBanner();
    };
    // 開啟後 10 秒仍未連上才提示，避免正常連線過程閃爍
    offlineBannerTimer = setTimeout(showBanner, 10000);
    db.ref('.info/connected').on('value', (snap) => {
      isBoardConnected = snap.val() === true;
      clearTimeout(offlineBannerTimer);
      if (!isBoardConnected) {
        liveDisconnectArmed = false;
        // 短暫斷線（2.5 秒內恢復）不打擾
        if (hasConnectedOnce) offlineBannerTimer = setTimeout(showBanner, 2500);
        else offlineBannerTimer = setTimeout(showBanner, 10000);
        return;
      }
      const wasShown = els.offlineBanner && els.offlineBanner.style.display === 'block';
      if (els.offlineBanner) els.offlineBanner.style.display = 'none';
      if (wasShown) flashToast('✅ 已重新連線，內容會自動送出');
      if (hasConnectedOnce) {
        // 斷線時伺服器已移除線上記錄，重新連線後補回，跟隨老師視角才能繼續
        updateMyPresence();
        myPresenceRef.onDisconnect().remove();
      }
      hasConnectedOnce = true;
    });
    window.addEventListener('beforeunload', (e) => {
      if (pendingWrites > 0 && !isBoardConnected) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  function getPageKey(canvasId, pageId) {
    return `${canvasId || state.activeCanvasId}_${pageId || state.activePageId}`;
  }

  // 筆跡只保留線條路徑 d；舊資料另存的 points 內容相同，讀入時去除，之後修改該筆時一併從雲端清掉
  const legacyPointIds = new Set();
  function slimPenObject(obj) {
    if (!obj || obj.type !== 'pen' || !obj.points) return obj;
    if (!obj.d) obj.d = pointsToSvgPath(Object.values(obj.points));
    delete obj.points;
    legacyPointIds.add(obj.id);
    return obj;
  }

  // 去除肉眼看不出差異的多餘座標（Douglas-Peucker，誤差以畫面像素計）
  function simplifyPoints(pts, tolerance) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let maxDist = 0, index = -1;
      for (let i = a + 1; i < b; i++) {
        const dist = distanceToSegment(pts[i].x, pts[i].y, pts[a].x, pts[a].y, pts[b].x, pts[b].y);
        if (dist > maxDist) { maxDist = dist; index = i; }
      }
      if (index > 0 && maxDist > tolerance) { keep[index] = 1; stack.push([a, index], [index, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  function distanceToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  const strokeTolerance = () => 0.35 / (state.view.zoom || 1);

  function bindLiveStrokes(pageKey) {
    clearTimeout(liveTimer);
    liveTimer = null;
    if (liveRef) {
      liveRef.off();
      if (liveSegmentIndex > 0) liveRef.child(liveStrokeKey).remove().catch(() => {});
    }
    liveSentCount = liveSegmentIndex = 0;
    liveDisconnectArmed = false;
    liveRef = roomRef.child('live').child(pageKey);
    const show = (snap) => { if (snap.key !== liveStrokeKey) renderLivePreview(snap.key, snap.val()); };
    liveRef.on('child_added', show);
    liveRef.on('child_changed', show);
    liveRef.on('child_removed', (snap) => document.getElementById(`live_${snap.key}`)?.remove());
  }

  function renderLivePreview(key, stroke) {
    if (!stroke || !stroke.i || state.objects[stroke.i]) return;
    const pairs = Object.values(stroke.s || {}).join(' ').split(' ');
    if (pairs.length < 2) return;
    let d = '';
    for (let i = 0; i + 1 < pairs.length; i += 2) d += `${i ? ' L' : 'M'} ${pairs[i]} ${pairs[i + 1]}`;
    let el = document.getElementById(`live_${key}`);
    if (!el) {
      el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      el.id = `live_${key}`;
      els.svgLayer.appendChild(el);
    }
    el.dataset.stroke = stroke.i;
    applyPenStyle(el, { d, color: stroke.c, strokeWidth: stroke.w, highlighter: stroke.h });
    el.style.pointerEvents = 'none';
  }

  function removeLivePreviewByStroke(strokeId) {
    els.svgLayer.querySelectorAll('path[data-stroke]').forEach(el => { if (el.dataset.stroke === strokeId) el.remove(); });
  }

  function queueLiveStroke() {
    if (liveTimer || !liveRef || !isBoardConnected || !isTeacherUser()) return;
    liveTimer = setTimeout(flushLiveStroke, LIVE_STROKE_INTERVAL_MS);
  }

  function flushLiveStroke() {
    liveTimer = null;
    const d = state.activeDrawing;
    if (!d || d.type !== 'pen' || !liveRef || !isBoardConnected) return;
    const fresh = d.points.slice(liveSentCount);
    if (!fresh.length) return;
    const segment = simplifyPoints(fresh, strokeTolerance()).map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const ref = liveRef.child(liveStrokeKey);
    if (!liveDisconnectArmed) {
      ref.onDisconnect().remove();
      liveDisconnectArmed = true;
    }
    if (liveSegmentIndex === 0) {
      ref.set({ i: d.id, c: d.color, w: d.strokeWidth, h: d.highlighter ? 1 : null, s: { 0: segment } }).catch(() => {});
    } else {
      ref.child('s').child(String(liveSegmentIndex)).set(segment).catch(() => {});
    }
    liveSentCount = d.points.length;
    liveSegmentIndex++;
  }

  function bindCurrentPageObjects() {
    if (!roomRef) return;
    if (objectsRef) {
      objectsRef.off();
    }
    const pageKey = getPageKey();
    bindLiveStrokes(pageKey);
    bindPageTemplate(pageKey);
    objectsRef = roomRef.child('pages').child(pageKey).child('objects');

    // 監聽單一物件新增/變更 (增量同步，極致省流)
    objectsRef.on('child_added', (snap) => {
      const obj = slimPenObject(snap.val());
      if (!obj || !obj.id) return;
      removeLivePreviewByStroke(obj.id);
      state.objects[obj.id] = obj;
      renderObject(obj);
    });

    objectsRef.on('child_changed', (snap) => {
      const obj = slimPenObject(snap.val());
      if (!obj || !obj.id) return;
      removeLivePreviewByStroke(obj.id);
      state.objects[obj.id] = obj;
      renderObject(obj);
    });

    objectsRef.on('child_removed', (snap) => {
      const obj = snap.val();
      const id = snap.key || (obj && obj.id);
      if (id && state.objects[id]) {
        delete state.objects[id];
        removeObjectDOM(id);
      }
    });
  }

  // ===== 頁面範本 =====
  // 方格紙與國字注音格是固定底圖，資料庫只存種類（pages/{頁}/template）。
  // 其他範本的文字與區塊是帶有 tpl 標記的物件：老師可修改，同學能否修改由 template.editable 決定；橡皮擦與框選都會略過。
  let templateRef = null;
  let pageTemplate = null;

  function bindPageTemplate(pageKey) {
    if (templateRef) templateRef.off();
    renderPageTemplate(null);
    templateRef = roomRef.child('pages').child(pageKey).child('template');
    templateRef.on('value', (snap) => renderPageTemplate(snap.val()));
  }

  function renderPageTemplate(value) {
    const next = WhiteboardTemplates.normalize(value);
    if (JSON.stringify(next) === JSON.stringify(pageTemplate)) return;
    const sameSheet = Boolean(next && pageTemplate) && JSON.stringify({ ...next, editable: 0 }) === JSON.stringify({ ...pageTemplate, editable: 0 });
    pageTemplate = next;
    refreshTemplateObjectAccess();
    if (sameSheet) {
      updateTemplateMenuState();
      return;
    }
    els.templateLayer.innerHTML = next ? WhiteboardTemplates.svg(next) : '';
    updateTemplateMenuState();
    // 正在書寫時不移動畫面
    if (next && !state.activeDrawing) fitTemplateToView();
  }

  function fitTemplateToView() {
    const rect = els.canvasViewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // 寬螢幕讓出左側工具列的位置，避免蓋住範本
    const left = rect.width >= 700 ? 146 : 10;
    const width = rect.width - left - 10;
    const height = rect.height - 20;
    const zoom = Math.max(0.15, Math.min(1.5, width / WhiteboardTemplates.width, height / WhiteboardTemplates.height));
    state.view.zoom = zoom;
    state.view.x = left + (width - WhiteboardTemplates.width * zoom) / 2;
    state.view.y = 10 + (height - WhiteboardTemplates.height * zoom) / 2;
    updateWorldTransform();
  }

  const templateObjectList = () => Object.values(state.objects).filter(obj => obj && obj.tpl);

  // 同學不能修改時，範本物件不接收點擊，可直接在上面書寫與框選
  function refreshTemplateObjectAccess() {
    templateObjectList().forEach(setTemplateObjectAccess);
    if (state.selectedObjIds.some(id => state.objects[id] && !canModifyObject(state.objects[id]))) deselectAll();
  }

  function setTemplateObjectAccess(obj) {
    const el = document.getElementById(`svg_obj_${obj.id}`) || document.getElementById(`html_obj_${obj.id}`);
    if (el) el.style.pointerEvents = canModifyObject(obj) ? 'auto' : 'none';
  }

  // ===== 圖層順序 =====
  // 筆跡、圖形、圖片、文字與便利貼放在同一層依序疊放：沒有調整過的物件依建立時間，調整過的以 z 為準。
  // 範本固定在最下面，依編號排列，區塊與線條在文字下方。
  const HTML_OBJECT_TYPES = ['sticky', 'text', 'image'];

  function stackKey(obj) {
    if (obj.tpl) return { layer: 0, z: HTML_OBJECT_TYPES.includes(obj.type) ? 1 : 0, id: obj.id };
    return { layer: 1, z: typeof obj.z === 'number' ? obj.z : Number(/^obj_(\d{12,})/.exec(obj.id)?.[1]) || 0, id: obj.id };
  }

  const compareStackKeys = (a, b) => a.layer - b.layer || a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const compareStack = (a, b) => compareStackKeys(stackKey(a), stackKey(b));

  function placeInStack(node, obj) {
    const key = node.stackKey = stackKey(obj), layer = els.htmlLayer;
    const previous = node.previousElementSibling, next = node.nextElementSibling;
    if (node.parentElement === layer && (!previous || compareStackKeys(previous.stackKey, key) <= 0) && (!next || compareStackKeys(key, next.stackKey) <= 0)) return;
    let below = layer.lastElementChild;
    while (below && (below === node || compareStackKeys(below.stackKey, key) > 0)) below = below.previousElementSibling;
    if (below) below.after(node);
    else layer.prepend(node);
  }

  // 新物件一律在最上層；各裝置的時鐘可能不同，時間較舊時改用明確的順序
  function stackOnTop(obj) {
    const top = Math.max(0, ...Object.values(state.objects).filter(item => item && !item.tpl && item.id !== obj.id).map(item => stackKey(item).z));
    if (stackKey(obj).z <= top) obj.z = top + 1;
  }

  function isTemplateChanged() {
    if (!pageTemplate || !pageTemplate.objects) return false;
    const originals = WhiteboardTemplates.objects(pageTemplate, '');
    const current = templateObjectList();
    const keys = ['x', 'y', 'width', 'text', 'cx', 'cy', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'fontSize', 'rotation'];
    return current.length !== originals.length || current.some(obj => {
      const original = originals.find(item => obj.id.endsWith(item.id));
      return !original || keys.some(key => obj[key] !== original[key]);
    });
  }

  function applyPageTemplate(value) {
    if (!canManagePages()) {
      flashToast('⚠️ 老師未開放學生更換範本');
      return;
    }
    if (!templateRef) {
      flashToast('⚠️ 白板尚未連線，請稍候再試');
      return;
    }
    closeTemplateMenu();
    if (isTemplateChanged()) {
      showWhiteboardConfirm('📋 更換範本', '這一頁的範本已經修改過，更換或移除後，修改過的範本文字與區塊會消失；其他書寫內容會保留。確定要繼續嗎？', () => writePageTemplate(value));
    } else {
      writePageTemplate(value);
    }
  }

  function writePageTemplate(value) {
    const base = `pages/${getPageKey()}`;
    const updates = {};
    templateObjectList().forEach(obj => { updates[`${base}/objects/${obj.id}`] = null; });
    let next = value;
    const objects = value ? WhiteboardTemplates.objects(value, `tpl_${Date.now().toString(36)}_`) : [];
    if (objects.length) {
      next = { ...value, objects: true, editable: isTeacherUser() ? els.templateEditable.checked : false };
      objects.forEach(obj => { updates[`${base}/objects/${obj.id}`] = obj; });
    }
    updates[`${base}/template`] = next;
    trackWrite(roomRef.update(updates));
    if (value) {
      fitTemplateToView();
      const name = WhiteboardTemplates.list.find(item => item.type === value.type).name;
      flashToast(!objects.length ? `✅ 已套用「${name}」`
        : next.editable ? `✅ 已套用「${name}」，同學可以修改範本` : `✅ 已套用「${name}」，只有老師可以修改範本`);
    } else {
      flashToast('已移除範本，書寫內容保留');
    }
  }

  // 套用後仍可隨時切換，只更新一個設定值
  els.templateEditable.onchange = () => {
    if (!isTeacherUser() || !pageTemplate || !pageTemplate.objects || !templateRef) return;
    const editable = els.templateEditable.checked;
    trackWrite(templateRef.child('editable').set(editable));
    flashToast(editable ? '🔓 同學可以修改這一頁的範本' : '🔒 只有老師可以修改這一頁的範本');
  };

  function currentPageData() {
    return pageTemplate ? { objects: state.objects, template: pageTemplate } : { objects: state.objects };
  }

  function buildTemplateMenu() {
    if (els.templateList.childElementCount) return;
    WhiteboardTemplates.list.forEach(item => {
      const card = document.createElement('div');
      card.className = 'template-card';
      card.dataset.type = item.type;
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'template-card-main';
      main.innerHTML = `${WhiteboardTemplates.svg({ type: item.type })}<strong>${item.name}</strong><span>${item.note}</span>`;
      main.onclick = () => applyPageTemplate(WhiteboardTemplates.normalize({ type: item.type }));
      card.appendChild(main);
      if (item.options) {
        const row = document.createElement('div');
        row.className = 'template-options';
        item.options.forEach(([option, label]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.option = option;
          button.textContent = label;
          button.setAttribute('aria-label', `${item.name} ${label}`);
          button.onclick = () => applyPageTemplate({ type: item.type, option });
          row.appendChild(button);
        });
        card.appendChild(row);
      }
      els.templateList.appendChild(card);
    });
  }

  function updateTemplateMenuState() {
    els.templateEditableRow.style.display = isTeacherUser() ? '' : 'none';
    if (pageTemplate && pageTemplate.objects) els.templateEditable.checked = pageTemplate.editable;
    els.btnRemoveTemplate.disabled = !pageTemplate;
    els.templateList.querySelectorAll('.template-card').forEach(card => {
      const isCurrent = Boolean(pageTemplate) && card.dataset.type === pageTemplate.type;
      card.classList.toggle('is-current', isCurrent);
      card.querySelectorAll('[data-option]').forEach(button => {
        button.classList.toggle('is-current', isCurrent && button.dataset.option === String(pageTemplate.option));
      });
    });
  }

  function openTemplateMenu() {
    if (!canManagePages()) return;
    buildTemplateMenu();
    updateTemplateMenuState();
    els.templateMenu.hidden = false;
    const button = els.btnTemplates.getBoundingClientRect();
    els.templateMenu.style.top = `${button.bottom + 8}px`;
    els.templateMenu.style.maxHeight = `${window.innerHeight - button.bottom - 18}px`;
    els.templateMenu.style.left = `${Math.max(10, Math.min(button.left, window.innerWidth - els.templateMenu.offsetWidth - 10))}px`;
    els.btnTemplates.setAttribute('aria-expanded', 'true');
  }

  function closeTemplateMenu() {
    els.templateMenu.hidden = true;
    els.btnTemplates.setAttribute('aria-expanded', 'false');
  }

  els.btnTemplates.onclick = () => (els.templateMenu.hidden ? openTemplateMenu() : closeTemplateMenu());
  els.btnCloseTemplates.onclick = closeTemplateMenu;
  els.btnRemoveTemplate.onclick = () => applyPageTemplate(null);
  window.addEventListener('resize', closeTemplateMenu);
  document.addEventListener('pointerdown', (e) => {
    if (!els.templateMenu.hidden && !els.templateMenu.contains(e.target) && !els.btnTemplates.contains(e.target)) closeTemplateMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.templateMenu.hidden) closeTemplateMenu();
  });

  // ===== UI 控制與權限套用 =====
  let lockCountdownTimer = null;

  function canManagePages() {
    return isTeacherUser() || (Boolean(state.settings.studentCanManagePages) && !state.isIndividuallyLocked);
  }

  function isStudentAllowedToEdit() {
    if (isTeacherUser()) return true;
    if (state.isIndividuallyLocked) return false;
    return Boolean(state.settings.studentCanEdit);
  }

  const lockKey = value => String(value || '').replace(/[.$#\[\]\/]/g, '_');
  const isLockActive = lock => Boolean(lock && (lock.until === -1 || lock.until > Date.now()));
  // 名單中的一位同學（同名的裝置合併顯示）目前的鎖定記錄
  function findStudentLock(student) {
    return Object.entries(state.lockedStudents || {}).filter(([key, lock]) => isLockActive(lock)
      && (lock.uid ? student.uids.includes(lock.uid) : lock.name === student.name || key === lockKey(student.name))).map(([, lock]) => lock)[0] || null;
  }

  function checkMyLockStatus() {
    if (isTeacherUser()) {
      state.isIndividuallyLocked = false;
      state.individualLockUntil = null;
      if (lockCountdownTimer) {
        clearInterval(lockCountdownTimer);
        lockCountdownTimer = null;
      }
      return;
    }
    const lockedMap = state.lockedStudents || {};
    let activeLock = null;
    const now = Date.now();

    for (const [key, lock] of Object.entries(lockedMap)) {
      if (!lock) continue;
      // 以同學代號比對；沒有代號的舊記錄才比對姓名
      const matched = lock.uid ? lock.uid === persistentUid
        : key === persistentUid || (myName && (key === lockKey(myName) || (lock.name || '').trim().toLowerCase() === myName.trim().toLowerCase()));
      if (matched) {
        if (lock.until === -1 || lock.until > now) {
          activeLock = lock;
          break;
        }
      }
    }

    if (activeLock) {
      state.isIndividuallyLocked = true;
      state.individualLockUntil = activeLock.until;
      updateLockCountdownBanner();
      if (!lockCountdownTimer) {
        lockCountdownTimer = setInterval(updateLockCountdownBanner, 1000);
      }
    } else {
      const wasLocked = state.isIndividuallyLocked;
      state.isIndividuallyLocked = false;
      state.individualLockUntil = null;
      if (lockCountdownTimer) {
        clearInterval(lockCountdownTimer);
        lockCountdownTimer = null;
      }
      if (wasLocked) {
        flashToast('🎉 您的編輯限制已被解除，已恢復編輯！');
      }
      applySettingsUI();
    }
    renderCanvasSelector();
    renderPagesTabs();
  }

  function updateLockCountdownBanner() {
    if (!state.isIndividuallyLocked) {
      if (lockCountdownTimer) {
        clearInterval(lockCountdownTimer);
        lockCountdownTimer = null;
      }
      applySettingsUI();
      return;
    }
    const until = state.individualLockUntil;
    if (until === -1) {
      els.readonlyBanner.textContent = '🔒 您已被老師個別限制編輯白板（永久鎖定，直到老師解除）';
      els.readonlyBanner.style.display = 'block';
      disableDrawingTools(true);
    } else {
      const remainingSec = Math.ceil((until - Date.now()) / 1000);
      if (remainingSec <= 0) {
        state.isIndividuallyLocked = false;
        state.individualLockUntil = null;
        if (lockCountdownTimer) {
          clearInterval(lockCountdownTimer);
          lockCountdownTimer = null;
        }
        flashToast('🎉 編輯限制時間已結束，已恢復白板編輯權限！');
        applySettingsUI();
        renderCanvasSelector();
        renderPagesTabs();
        return;
      }
      const min = Math.floor(remainingSec / 60);
      const sec = remainingSec % 60;
      const timeStr = min > 0 ? `${min} 分 ${sec} 秒` : `${sec} 秒`;
      els.readonlyBanner.textContent = `⏱️ 您已被老師個別限制編輯白板（剩餘禁言時間：${timeStr}）`;
      els.readonlyBanner.style.display = 'block';
      disableDrawingTools(true);
    }
  }

  function applySettingsUI() {
    // 學生可編輯開關
    if (els.btnToggleStudentEdit) {
      if (state.settings.studentCanEdit) {
        els.btnToggleStudentEdit.classList.add('is-active');
        els.btnToggleStudentEdit.classList.remove('is-inactive');
        els.btnToggleStudentEdit.innerHTML = '<span>🔒 學生可編輯</span>';
      } else {
        els.btnToggleStudentEdit.classList.remove('is-active');
        els.btnToggleStudentEdit.classList.add('is-inactive');
        els.btnToggleStudentEdit.innerHTML = '<span>🚫 學生唯讀</span>';
      }
    }

    // 可動他人物件開關
    if (els.btnToggleMoveOthers) {
      if (state.settings.canMoveOthers) {
        els.btnToggleMoveOthers.classList.add('is-active');
        els.btnToggleMoveOthers.classList.remove('is-inactive');
        els.btnToggleMoveOthers.innerHTML = '<span>👥 可動他人物件</span>';
      } else {
        els.btnToggleMoveOthers.classList.remove('is-active');
        els.btnToggleMoveOthers.classList.add('is-inactive');
        els.btnToggleMoveOthers.innerHTML = '<span>👤 僅限自己物件</span>';
      }
    }

    // 學生增減頁面權限開關 (Item 7, 如圖 6)
    if (els.btnToggleStudentPages) {
      if (state.settings.studentCanManagePages) {
        els.btnToggleStudentPages.classList.add('is-active');
        els.btnToggleStudentPages.classList.remove('is-inactive');
        els.btnToggleStudentPages.innerHTML = '<span>🔓 學生可管頁面</span>';
      } else {
        els.btnToggleStudentPages.classList.remove('is-active');
        els.btnToggleStudentPages.classList.add('is-inactive');
        els.btnToggleStudentPages.innerHTML = '<span>🔒 僅老師管頁面</span>';
      }
    }

    const teacher = isTeacherUser();

    // 跟隨老師模式
    if (els.btnFollowMode) {
      if (state.settings.followTeacher) {
        els.btnFollowMode.innerHTML = '<span>🎯 全班跟隨</span>';
        els.btnFollowMode.classList.add('active');
        if (els.btnSummonAll) els.btnSummonAll.style.display = 'none';
      } else {
        els.btnFollowMode.innerHTML = '<span>🕊️ 自由分組</span>';
        els.btnFollowMode.classList.remove('active');
        if (els.btnSummonAll && teacher) els.btnSummonAll.style.display = 'inline-flex';
      }
    }

    // 教師控場開關顯示與權限套用
    if (!teacher) {
      if (els.btnToggleStudentEdit) {
        els.btnToggleStudentEdit.style.display = 'inline-flex';
        els.btnToggleStudentEdit.classList.add('is-student-readonly');
        els.btnToggleStudentEdit.title = '目前畫布編輯權限狀態（僅供老師修改）';
      }
      if (els.btnToggleMoveOthers) {
        els.btnToggleMoveOthers.style.display = 'inline-flex';
        els.btnToggleMoveOthers.classList.add('is-student-readonly');
        els.btnToggleMoveOthers.title = '目前物件移動權限狀態（僅供老師修改）';
      }
      if (els.btnToggleStudentPages) {
        els.btnToggleStudentPages.style.display = 'inline-flex';
        els.btnToggleStudentPages.classList.add('is-student-readonly');
        els.btnToggleStudentPages.title = '目前頁面管理權限狀態（僅供老師修改）';
      }
      if (els.btnFollowMode) els.btnFollowMode.style.display = 'none';
      if (els.btnSummonAll) els.btnSummonAll.style.display = 'none';
      if (els.btnClearOrEnd) els.btnClearOrEnd.style.display = 'none';
      if (els.btnCloudArchive) els.btnCloudArchive.style.display = 'none';
      if (els.btnSaveCurrentWbToCloud) els.btnSaveCurrentWbToCloud.style.display = 'none';

      // 畫布增減控制 (學生端依據老師設定開放或隱藏)
      if (els.btnAddCanvas) els.btnAddCanvas.style.display = state.settings.studentCanManagePages ? 'inline-flex' : 'none';
      if (els.btnRenameCanvas) els.btnRenameCanvas.style.display = state.settings.studentCanManagePages ? 'inline-flex' : 'none';
      if (els.btnAddPage) els.btnAddPage.style.display = state.settings.studentCanManagePages ? 'inline-flex' : 'none';

      // 唯讀提示 Banner (個別鎖定優先，否則全班唯讀)
      if (state.isIndividuallyLocked) {
        updateLockCountdownBanner();
      } else if (!state.settings.studentCanEdit) {
        els.readonlyBanner.textContent = '🔒 老師目前設定白板為唯讀狀態，僅能檢視內容';
        els.readonlyBanner.style.display = 'block';
        disableDrawingTools(true);
      } else {
        els.readonlyBanner.style.display = 'none';
        disableDrawingTools(false);
      }
    } else {
      if (els.btnToggleStudentEdit) {
        els.btnToggleStudentEdit.style.display = 'inline-flex';
        els.btnToggleStudentEdit.classList.remove('is-student-readonly');
        els.btnToggleStudentEdit.title = '設定學生是否可以編輯畫布';
      }
      if (els.btnToggleMoveOthers) {
        els.btnToggleMoveOthers.style.display = 'inline-flex';
        els.btnToggleMoveOthers.classList.remove('is-student-readonly');
        els.btnToggleMoveOthers.title = '設定學生是否可移動別人的物件';
      }
      if (els.btnToggleStudentPages) {
        els.btnToggleStudentPages.style.display = 'inline-flex';
        els.btnToggleStudentPages.classList.remove('is-student-readonly');
        els.btnToggleStudentPages.title = '設定學生是否可以增減畫布與頁數';
      }
      if (els.btnFollowMode) els.btnFollowMode.style.display = 'inline-flex';
      if (els.btnSummonAll) els.btnSummonAll.style.display = state.settings.followTeacher ? 'none' : 'inline-flex';
      if (els.btnClearOrEnd) els.btnClearOrEnd.style.display = 'inline-flex';
      if (els.btnAddCanvas) els.btnAddCanvas.style.display = 'inline-flex';
      if (els.btnRenameCanvas) els.btnRenameCanvas.style.display = 'inline-flex';
      if (els.btnAddPage) els.btnAddPage.style.display = 'inline-flex';
      if (els.btnCloudArchive) els.btnCloudArchive.style.display = 'inline-flex';
      if (els.btnSaveCurrentWbToCloud) els.btnSaveCurrentWbToCloud.style.display = 'inline-flex';

      els.readonlyBanner.style.display = 'none';
      disableDrawingTools(false);
    }

    // 匯入備份與雲端歷程檔案庫限老師
    [els.btnImportJson, els.btnOpenCloudArchiveFromExport].forEach(button => { if (button) button.style.display = teacher ? '' : 'none'; });
    if (!teacher) closeWhiteboardArchiveModal();

    // 載入範本與增頁使用相同權限
    els.btnTemplates.style.display = canManagePages() ? 'inline-flex' : 'none';
    if (!canManagePages()) closeTemplateMenu();
    refreshTemplateObjectAccess();

    // 垃圾桶清空功能 (納入「老師管理頁面」權限控制，僅老師或開放學生管頁面時可用，避免誤清空或惡意清空)
    if (els.btnTrashCanvas) {
      els.btnTrashCanvas.style.display = canManagePages() ? 'inline-flex' : 'none';
    }

    // 作者標籤切換按鈕狀態
    if (els.btnToggleAuthorBadge) {
      if (state.showAuthorBadge) {
        els.btnToggleAuthorBadge.classList.add('active');
      } else {
        els.btnToggleAuthorBadge.classList.remove('active');
      }
    }

    // 刷新畫布上所有作者標籤顯示
    updateAllAuthorBadgesVisibility();
  }

  function disableDrawingTools(disabled) {
    const tools = els.floatingToolbar.querySelectorAll('.tool-btn');
    tools.forEach(btn => {
      const tool = btn.dataset.tool;
      if (tool && tool !== 'select' && tool !== 'hand') {
        btn.disabled = disabled;
        btn.style.opacity = disabled ? '0.35' : '1';
        btn.style.pointerEvents = disabled ? 'none' : 'auto';
      }
    });
    if (disabled && state.currentTool !== 'select' && state.currentTool !== 'hand') {
      setTool('select');
    }
  }

  // ===== 畫布與頁面切換 =====
  function renderCanvasSelector() {
    els.canvasSelect.innerHTML = '';
    const canvasIds = Object.keys(state.canvases);
    canvasIds.forEach(id => {
      const c = state.canvases[id];
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = c.name || id;
      if (id === state.activeCanvasId) opt.selected = true;
      els.canvasSelect.appendChild(opt);
    });

    if (els.btnDeleteCanvas) {
      els.btnDeleteCanvas.style.display = (canvasIds.length > 1 && canManagePages()) ? 'inline-flex' : 'none';
    }
  }

  function renderPagesTabs() {
    const curCanvas = state.canvases[state.activeCanvasId] || { pages: ['page_1'] };
    els.pagesTabs.innerHTML = '';
    const pages = curCanvas.pages || ['page_1'];

    pages.forEach((pId, idx) => {
      const tab = document.createElement('div');
      tab.className = `page-tab-item ${pId === state.activePageId ? 'active' : ''}`;
      tab.dataset.page = pId;

      const label = document.createElement('span');
      label.textContent = `頁 ${idx + 1}`;
      tab.appendChild(label);

      // 當頁數大於 1 且具備管頁面權限時，提供刪除按鈕 (Item 2 & 7)
      if (pages.length > 1 && canManagePages()) {
        const delBtn = document.createElement('span');
        delBtn.className = 'page-del-btn';
        delBtn.innerHTML = '×';
        delBtn.title = `刪除頁 ${idx + 1}`;
        delBtn.onclick = (e) => {
          e.stopPropagation();
          deletePage(state.activeCanvasId, pId, idx + 1);
        };
        tab.appendChild(delBtn);
      }

      tab.onclick = () => switchCanvasAndPage(state.activeCanvasId, pId, true);
      els.pagesTabs.appendChild(tab);
    });
  }

  function deletePage(canvasId, pageId, pageNum) {
    if (!canManagePages()) return;
    if (!isStudentAllowedToEdit()) { flashToast('🔒 目前白板為唯讀狀態，無法刪除頁面'); return; }
    const curCanvas = state.canvases[canvasId];
    if (!curCanvas || !curCanvas.pages || curCanvas.pages.length <= 1) {
      flashToast('至少需保留 1 個頁面，無法刪除！');
      return;
    }
    showWhiteboardConfirm('🗑️ 刪除分頁', `確定要刪除「頁 ${pageNum}」嗎？該頁面的所有白板內容將會被移除。`, () => {
      curCanvas.pages = curCanvas.pages.filter(p => p !== pageId);
      state.canvases[canvasId] = curCanvas;

      // 清空該頁資料庫物件
      if (roomRef) {
        const pageKey = `${canvasId}_${pageId}`;
        roomRef.child('pages').child(pageKey).remove();
        roomRef.child('canvases').set(state.canvases);
      }

      flashToast(`已刪除「頁 ${pageNum}」`);

      // 若刪除的是當前頁，自動切換至第一頁
      if (state.activePageId === pageId) {
        switchCanvasAndPage(canvasId, curCanvas.pages[0], true);
      } else {
        renderPagesTabs();
      }
    });
  }

  function switchCanvasAndPage(canvasId, pageId, broadcast) {
    cancelActiveDrawing();
    state.activeCanvasId = canvasId;
    state.activePageId = pageId;

    // 清空目前畫面 DOM
    state.objects = {};
    state.selectedObjIds = [];
    if (typeof updateSelectionActionBar === 'function') updateSelectionActionBar();
    els.svgLayer.innerHTML = '';
    els.htmlLayer.innerHTML = '';

    renderCanvasSelector();
    renderPagesTabs();
    bindCurrentPageObjects();

    // 更新個人 Presence
    if (roomRef) {
      roomRef.child('presence').child(myPresenceKey).update({
        canvasId: state.activeCanvasId,
        pageId: state.activePageId,
        lastActive: firebase.database.ServerValue.TIMESTAMP
      });

      // 老師切換且開啟跟隨模式時，廣播給全班
      if (isTeacherUser() && broadcast && state.settings.followTeacher) {
        roomRef.child('settings').update({
          activeCanvasId: state.activeCanvasId,
          activePageId: state.activePageId
        });
      }
    }
  }

  // ===== 學生個別鎖定彈窗控制 (Item 8) =====
  let currentLockTarget = null; // { name, uid }

  function unlockStudent(student) {
    if (!isTeacherUser()) return;
    const updates = {};
    [...student.uids, student.name].filter(Boolean).forEach(value => { updates[lockKey(value)] = null; });
    Object.entries(state.lockedStudents || {}).forEach(([key, lock]) => {
      if (lock && (lock.uid ? student.uids.includes(lock.uid) : lock.name === student.name)) updates[key] = null;
    });
    Object.keys(updates).forEach(key => delete state.lockedStudents[key]);
    if (roomRef) trackWrite(roomRef.child('lockedStudents').update(updates));

    flashToast(`🔓 已解除 ${student.name} 的編輯限制`);
    renderParticipantsList();
  }

  function openStudentLockModal(student) {
    currentLockTarget = student;
    if (els.lockStudentTargetName) els.lockStudentTargetName.textContent = student.name;

    const existingLock = findStudentLock(student);
    const isLocked = Boolean(existingLock);

    if (els.lockStudentStatusBox) {
      if (isLocked) {
        els.lockStudentStatusBox.style.display = 'flex';
        if (existingLock.until === -1) {
          els.lockStudentStatusText.textContent = `目前狀態：永久鎖定中`;
        } else {
          const sec = Math.ceil((existingLock.until - Date.now()) / 1000);
          const min = Math.floor(sec / 60);
          const tText = min > 0 ? `${min} 分 ${sec % 60} 秒` : `${sec} 秒`;
          els.lockStudentStatusText.textContent = `目前狀態：鎖定中（剩餘 ${tText}）`;
        }
      } else {
        els.lockStudentStatusBox.style.display = 'none';
      }
    }

    if (els.studentLockModal) {
      els.studentLockModal.classList.add('open');
      els.studentLockModal.classList.add('active');
    }
  }

  function closeStudentLockModal() {
    if (els.studentLockModal) {
      els.studentLockModal.classList.remove('open');
      els.studentLockModal.classList.remove('active');
    }
    currentLockTarget = null;
  }

  // ===== 參與者名單 (依「姓名 + 角色」去重，徹底解決重複出現問題) =====
  function renderParticipantsList() {
    const rawUsers = Object.values(state.onlineUsers || {});
    const now = Date.now();

    // 1. 過濾超過 2.5 分鐘未發送心跳的過期殘留節點
    const activeUsers = rawUsers.filter(u => {
      if (!u || !u.name) return false;
      if (u.lastActive && typeof u.lastActive === 'number' && (now - u.lastActive > 150000)) {
        return false;
      }
      return true;
    });

    // 2. 嚴格依「姓名 + 角色」去重，保證同一個人永不重複顯示
    const uniqueMap = new Map();
    activeUsers.forEach(u => {
      const trimmedName = (u.name || '').trim();
      if (!trimmedName) return;
      const key = `${u.role || 'student'}_${trimmedName}`;
      const isMe = (u.id === myPresenceKey || u.uid === persistentUid || trimmedName === myName);

      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, { ...u, name: trimmedName, isMe, uids: [] });
      } else if (isMe) {
        uniqueMap.get(key).isMe = true;
      }
      if (u.uid) uniqueMap.get(key).uids.push(u.uid);
    });

    const deduplicatedUsers = Array.from(uniqueMap.values());
    els.userCount.textContent = deduplicatedUsers.length;
    els.userList.innerHTML = '';

    // 老師排在最前面，自己優先，其餘按姓名排序
    deduplicatedUsers.sort((a, b) => {
      if (a.role === 'teacher' && b.role !== 'teacher') return -1;
      if (a.role !== 'teacher' && b.role === 'teacher') return 1;
      if (a.isMe && !b.isMe) return -1;
      if (!a.isMe && b.isMe) return 1;
      return a.name.localeCompare(b.name, 'zh-Hant');
    });

    const teacher = isTeacherUser();

    deduplicatedUsers.forEach(u => {
      const item = document.createElement('div');
      item.className = 'user-list-item';
      const roleBadgeClass = u.role === 'teacher' ? 'role-teacher' : 'role-student';
      const roleText = u.role === 'teacher' ? '老師' : '同學';

      const isLocked = Boolean(findStudentLock(u));

      let lockBadgeHtml = '';
      let lockActionBtnHtml = '';

      if (isLocked) {
        lockBadgeHtml = `<span class="student-locked-tag">🚫 已鎖定</span>`;
      }

      if (teacher && u.role !== 'teacher' && !u.isMe) {
        if (isLocked) {
          lockActionBtnHtml = `<button class="btn-student-lock-action btn-student-unlock-action" data-action="unlock">解除</button>`;
        } else {
          lockActionBtnHtml = `<button class="btn-student-lock-action" data-action="lock">🔒 限制編輯</button>`;
        }
      }

      item.innerHTML = `
        <div class="user-info-left">
          <div class="user-dot"></div>
          <span style="font-weight:600;">${escapeHtml(u.name)}${u.isMe ? ' (您)' : ''}</span>
          ${lockBadgeHtml}
        </div>
        <div style="display:flex; align-items:center;">
          <span class="user-role-badge ${roleBadgeClass}">${roleText}</span>
          ${lockActionBtnHtml}
        </div>
      `;

      const actionBtn = item.querySelector('.btn-student-lock-action');
      if (actionBtn) {
        actionBtn.onclick = (e) => {
          e.stopPropagation();
          if (actionBtn.dataset.action === 'unlock') unlockStudent(u);
          else openStudentLockModal(u);
        };
      }

      els.userList.appendChild(item);
    });
  }

  // ===== 視角縮放與平移 (Pan & Zoom) =====
  function updateWorldTransform() {
    els.canvasWorld.style.transform = `translate(${state.view.x}px, ${state.view.y}px) scale(${state.view.zoom})`;
    if (els.zoomVal) els.zoomVal.textContent = Math.round(state.view.zoom * 100) + '%';
    if (typeof hideSvgHoverBox === 'function') {
      hideSvgHoverBox();
    }
    if (typeof updateSelectionActionBar === 'function') {
      updateSelectionActionBar();
    }
    if (typeof renderMinimap === 'function') {
      renderMinimap();
    }
  }

  function zoomAt(targetZoom, clientX, clientY) {
    const rect = els.canvasViewport.getBoundingClientRect();
    const cx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const cy = clientY !== undefined ? clientY - rect.top : rect.height / 2;

    const clamped = Math.max(0.2, Math.min(3.0, targetZoom));
    const factor = clamped / state.view.zoom;

    state.view.x = cx - (cx - state.view.x) * factor;
    state.view.y = cy - (cy - state.view.y) * factor;
    state.view.zoom = clamped;
    updateWorldTransform();
  }

  function resetView() {
    state.view.x = 0;
    state.view.y = 0;
    state.view.zoom = 1;
    updateWorldTransform();
  }

  // 自適應全景縮放 (Item 5, 如圖 4 - 讓所有物件完全顯示在最佳比例)
  function zoomToFitAllObjects() {
    const objKeys = Object.keys(state.objects);
    if (objKeys.length === 0 && pageTemplate) {
      fitTemplateToView();
      return;
    }
    if (objKeys.length === 0) {
      resetView();
      flashToast('畫布尚無物件，已重設視角為 100%');
      return;
    }

    let minX = pageTemplate ? 0 : Infinity;
    let minY = pageTemplate ? 0 : Infinity;
    let maxX = pageTemplate ? WhiteboardTemplates.width : -Infinity;
    let maxY = pageTemplate ? WhiteboardTemplates.height : -Infinity;

    objKeys.forEach(id => {
      const o = state.objects[id];
      if (!o) return;
      const b = getObjBounds(o);
      if (b && (b.width > 0 || b.height > 0)) {
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.width);
        maxY = Math.max(maxY, b.y + b.height);
      }
    });

    if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) {
      resetView();
      return;
    }

    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(80, maxY - minY);
    const rect = els.canvasViewport.getBoundingClientRect();
    const pad = 60;
    const availW = Math.max(100, rect.width - pad * 2);
    const availH = Math.max(100, rect.height - pad * 2);

    let targetZoom = Math.min(availW / contentW, availH / contentH);
    targetZoom = Math.max(0.15, Math.min(2.5, targetZoom));

    const contentCenterX = minX + contentW / 2;
    const contentCenterY = minY + contentH / 2;
    const vpCenterX = rect.width / 2;
    const vpCenterY = rect.height / 2;

    state.view.zoom = targetZoom;
    state.view.x = vpCenterX - contentCenterX * targetZoom;
    state.view.y = vpCenterY - contentCenterY * targetZoom;

    updateWorldTransform();
    flashToast(`🔍 已最適比例全覽畫面 (${Math.round(targetZoom * 100)}%)`);
  }

  // ===== 座標轉換 =====
  function screenToWorld(sx, sy) {
    const rect = els.canvasViewport.getBoundingClientRect();
    const vx = sx - rect.left;
    const vy = sy - rect.top;
    return {
      x: (vx - state.view.x) / state.view.zoom,
      y: (vy - state.view.y) / state.view.zoom
    };
  }

  function worldToViewport(wx, wy) {
    return {
      x: wx * state.view.zoom + state.view.x,
      y: wy * state.view.zoom + state.view.y
    };
  }

  // ===== 工具切換 =====
  function setTool(toolName) {
    state.currentTool = toolName;
    if (toolName !== 'select') {
      if (typeof deselectAll === 'function') deselectAll();
      document.querySelectorAll('.hover-target-outline').forEach(el => el.classList.remove('hover-target-outline'));
      if (typeof hideSvgHoverBox === 'function') hideSvgHoverBox();
    }

    const btns = els.floatingToolbar.querySelectorAll('.tool-btn[data-tool]');
    btns.forEach(b => {
      if (b.dataset.tool === toolName) {
        b.classList.add('active');
      } else {
        b.classList.remove('active');
      }
    });

    if (els.colorCurrentDot) els.colorCurrentDot.style.background = toolName === 'highlighter' ? state.highlighterColor : state.currentColor;

    els.canvasViewport.className = 'grid-bg';
    if (toolName === 'select') els.canvasViewport.classList.add('cursor-select');
    else if (toolName === 'hand') els.canvasViewport.classList.add('cursor-grab');
    else if (toolName === 'eraser') els.canvasViewport.classList.add('cursor-eraser');
  }

  // ===== 權限檢查：是否可動該物件 =====
  function canModifyObject(obj) {
    if (isTeacherUser()) return true;
    if (state.isIndividuallyLocked) return false;
    if (!state.settings.studentCanEdit) return false;
    if (obj.tpl) return Boolean(pageTemplate && pageTemplate.editable);
    if (state.settings.canMoveOthers) return true;
    // 嚴格模式：僅可動自己創建的物件
    return obj.authorId ? obj.authorId === myClientId : obj.author === myName;
  }

  // ===== 物件渲染引擎 =====
  function renderObject(obj) {
    if (!obj || !obj.id) return;

    if (obj.type === 'sticky') {
      renderStickyNoteDOM(obj);
    } else if (obj.type === 'text') {
      renderTextDOM(obj);
    } else if (obj.type === 'image') {
      renderImageDOM(obj);
    } else {
      renderSvgElement(obj);
    }
  }

  function removeObjectDOM(id) {
    const htmlEl = document.getElementById(`html_obj_${id}`);
    if (htmlEl) htmlEl.remove();
    const svgEl = document.getElementById(`svg_obj_${id}`);
    if (svgEl) svgEl.closest('.svg-object').remove();
    const badgeEl = document.getElementById(`badge_obj_${id}`);
    if (badgeEl) badgeEl.remove();
  }

  function updateAllAuthorBadgesVisibility() {
    const badges = document.querySelectorAll('.obj-author-badge');
    badges.forEach(b => {
      b.style.display = state.showAuthorBadge ? 'block' : 'none';
    });
  }

  // 0. 文字渲染（無底色，可直接打字）
  function renderTextDOM(obj) {
    let el = document.getElementById(`html_obj_${obj.id}`);
    if (!el) {
      el = document.createElement('div');
      el.id = `html_obj_${obj.id}`;
      el.className = 'board-text';
      el.innerHTML = `<div class="obj-author-badge" id="badge_obj_${obj.id}"></div><div class="sticky-content" contenteditable="false" spellcheck="false"></div>`;
      if (obj.tpl) el.dataset.tpl = obj.id;
      bindObjectInteraction(el, obj);
      const content = el.querySelector('.sticky-content');
      content.ondblclick = (event) => {
        const current = state.objects[obj.id];
        if (state.currentTool !== 'select' || !current || !canModifyObject(current) || event.target.closest('a')) return;
        event.stopPropagation();
        startTextEditing(current);
      };
      content.onkeydown = (event) => { if (event.key === 'Escape') { event.preventDefault(); content.blur(); } };
      content.onblur = () => finishTextEditing(obj.id);
    }
    placeInStack(el, obj);
    el.style.left = obj.x + 'px';
    el.style.top = obj.y + 'px';
    el.style.width = obj.width ? obj.width + 'px' : 'max-content';
    el.style.color = obj.color || '#1e293b';
    el.style.fontSize = (obj.fontSize || 28) + 'px';
    el.style.transform = obj.rotation ? `rotate(${obj.rotation}deg)` : '';
    el.style.transformOrigin = 'center center';
    el.style.textAlign = obj.align || '';
    el.style.background = obj.bg || '';
    el.style.borderRadius = obj.bg ? '999px' : '';
    const badge = el.querySelector('.obj-author-badge');
    if (obj.tpl) {
      if (badge) badge.remove();
      setTemplateObjectAccess(obj);
    } else {
      badge.textContent = obj.author || '同學';
      badge.style.display = state.showAuthorBadge ? 'block' : 'none';
    }
    const content = el.querySelector('.sticky-content');
    if (content.contentEditable !== 'true') {
      content.innerHTML = formatTextWithLinks(obj.text || '');
      if (el.offsetHeight) obj.height = el.offsetHeight; // 高度由文字內容決定
    }
  }

  function createTextObject(x, y) {
    const fontSize = { 2: 20, 4: 28, 8: 44 }[state.currentStrokeWidth] || 28;
    const obj = {
      id: 'obj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      type: 'text', author: myName, authorId: myClientId,
      x: Math.round(x), y: Math.round(y - fontSize * 0.7),
      text: '', color: state.currentColor, fontSize
    };
    stackOnTop(obj);
    state.objects[obj.id] = obj;
    renderTextDOM(obj);
    startTextEditing(obj);
  }

  function startTextEditing(obj) {
    const content = document.querySelector(`#html_obj_${obj.id} .sticky-content`);
    if (!content) return;
    deselectAll();
    content.innerText = obj.text || '';
    content.contentEditable = 'true';
    content.focus();
    const range = document.createRange();
    range.selectNodeContents(content);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // 離開輸入框才寫入雲端；空白文字直接移除
  function finishTextEditing(id) {
    const el = document.getElementById(`html_obj_${id}`);
    const content = el && el.querySelector('.sticky-content');
    if (!content || content.contentEditable !== 'true') return;
    const text = content.innerText.replace(/\u00a0/g, ' ').trim();
    content.contentEditable = 'false';
    const current = state.objects[id];
    if (!current) { el.remove(); return; }
    const isNew = !current.text;
    if (!text) {
      if (!isNew) pushHistoryAction({ type: 'delete', objects: [JSON.parse(JSON.stringify(current))] });
      if (isNew) { delete state.objects[id]; removeObjectDOM(id); } else deleteObject(id);
      return;
    }
    if (text === current.text || !canModifyObject(current)) { renderTextDOM(current); return; }
    const before = JSON.parse(JSON.stringify(current));
    current.text = text;
    renderTextDOM(current);
    pushObjectUpdate(current, isNew ? undefined : before);
    const after = JSON.parse(JSON.stringify(current));
    pushHistoryAction(isNew ? { type: 'create', objects: [after] } : { type: 'update', before: [before], after: [after] });
  }

  // 1. 便利貼渲染
  function renderStickyNoteDOM(obj) {
    let el = document.getElementById(`html_obj_${obj.id}`);
    if (!el) {
      el = document.createElement('div');
      el.id = `html_obj_${obj.id}`;
      el.className = 'board-sticky-note';
      bindObjectInteraction(el, obj);
    }
    placeInStack(el, obj);

    el.style.left = obj.x + 'px';
    el.style.top = obj.y + 'px';
    el.style.width = (obj.width || 200) + 'px';
    el.style.minHeight = (obj.height || 140) + 'px';
    el.style.height = (obj.height || 140) + 'px';
    if (obj.bg) el.style.background = obj.bg;

    // 支援旋轉角度 (Rotation)
    if (obj.rotation) {
      el.style.transform = `rotate(${obj.rotation}deg)`;
      el.style.transformOrigin = 'center center';
    } else {
      el.style.transform = '';
      el.style.transformOrigin = '';
    }

    // 作者標籤
    const badgeHtml = `<div class="obj-author-badge" id="badge_obj_${obj.id}" style="display:${state.showAuthorBadge ? 'block' : 'none'};">${escapeHtml(obj.author || '同學')}</div>`;

    // 內容自動連結化 (URL 自動轉超連結)
    const linkedText = formatTextWithLinks(obj.text || '');
    el.innerHTML = `
      ${badgeHtml}
      <div class="sticky-content" contenteditable="false" spellcheck="false">${linkedText}</div>
    `;

    // 綁定編輯完成即時同步
    const contentEl = el.querySelector('.sticky-content');
    contentEl.ondblclick = (event) => {
      const current = state.objects[obj.id];
      if (state.currentTool !== 'select' || !current || !canModifyObject(current) || event.target.closest('a')) return;
      event.stopPropagation();
      contentEl.contentEditable = 'true';
      contentEl.focus();
    };
    contentEl.onblur = () => {
      if (contentEl.contentEditable !== 'true') return;
      contentEl.contentEditable = 'false';
      const current = state.objects[obj.id];
      const newText = contentEl.innerText.trim();
      if (current && canModifyObject(current) && newText !== current.text) {
        current.text = newText;
        pushObjectUpdate(current);
      }
      contentEl.innerHTML = formatTextWithLinks(current ? current.text || '' : obj.text || '');
    };
  }

  // 2. 圖片與 PDF 頁面渲染
  function renderImageDOM(obj) {
    let el = document.getElementById(`html_obj_${obj.id}`);
    if (!el) {
      el = document.createElement('div');
      el.id = `html_obj_${obj.id}`;
      el.className = 'board-image-item';
      bindObjectInteraction(el, obj);
    }
    placeInStack(el, obj);

    el.style.left = obj.x + 'px';
    el.style.top = obj.y + 'px';
    el.style.width = (obj.width || 320) + 'px';
    el.style.height = (obj.height || 200) + 'px';

    // 支援旋轉角度 (Rotation)
    if (obj.rotation) {
      el.style.transform = `rotate(${obj.rotation}deg)`;
      el.style.transformOrigin = 'center center';
    } else {
      el.style.transform = '';
      el.style.transformOrigin = '';
    }

    const badgeHtml = `<div class="obj-author-badge" id="badge_obj_${obj.id}" style="display:${state.showAuthorBadge ? 'block' : 'none'};">${escapeHtml(obj.author || '同學')}</div>`;

    // 支援影像邊界裁切呈現 (Crop)
    const crop = obj.crop || { top: 0, right: 0, bottom: 0, left: 0 };
    const hasCrop = (crop.top || 0) > 0 || (crop.right || 0) > 0 || (crop.bottom || 0) > 0 || (crop.left || 0) > 0;

    let imgHtml = '';
    if (hasCrop) {
      const wRatio = Math.max(0.05, (100 - (crop.left || 0) - (crop.right || 0)) / 100);
      const hRatio = Math.max(0.05, (100 - (crop.top || 0) - (crop.bottom || 0)) / 100);
      const fullImgW = (obj.width || 320) / wRatio;
      const fullImgH = (obj.height || 200) / hRatio;
      const imgLeft = -fullImgW * ((crop.left || 0) / 100);
      const imgTop = -fullImgH * ((crop.top || 0) / 100);
      imgHtml = `
        <div class="board-image-crop-wrap" style="width: 100%; height: 100%; overflow: hidden; position: relative; border-radius: 6px;">
          <img src="${escapeHtml(obj.src)}" alt="${escapeHtml(obj.title || '圖片')}" loading="lazy" style="position: absolute; width: ${Math.round(fullImgW)}px; height: ${Math.round(fullImgH)}px; left: ${Math.round(imgLeft)}px; top: ${Math.round(imgTop)}px; max-width: none; max-height: none; pointer-events: none;" />
        </div>
      `;
    } else {
      imgHtml = `<img src="${escapeHtml(obj.src)}" alt="${escapeHtml(obj.title || '圖片')}" loading="lazy" style="width: 100%; height: 100%; border-radius: 6px; pointer-events: none; display: block;" />`;
    }

    el.innerHTML = `
      ${badgeHtml}
      ${imgHtml}
    `;
  }

  // 動態粗細漸變單色箭頭路徑計算 (Item 3, 如圖 3 - 軸身厚實漸粗、尖端倒鉤三角比例協調)
  function getArrowPathData(x1, y1, x2, y2, strokeWidth = 4) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 3) return '';

    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    // 依設定的 strokeWidth (2, 4, 8) 進行基礎縮放
    const scale = Math.max(0.65, (strokeWidth || 4) / 4);

    // 依長度決定箭頭尺寸，確保箭頭與軸身協調且短箭頭不超界
    let headLen = 30 * scale;
    if (len < headLen * 1.5) {
      headLen = Math.max(10, len * 0.4);
    }

    const neckRatio = Math.min(1.0, headLen / (30 * scale));
    // 軸身寬度 (如圖 3：尾端厚實約 6px，頸部大幅加粗至約 16px)
    const shaftStartW = Math.max(2.5, 6 * scale * (neckRatio * 0.5 + 0.5));
    const shaftEndW = Math.max(6, 16 * scale * (neckRatio * 0.5 + 0.5));

    // 箭頭頂端兩側倒鉤寬度 (僅比頸部軸身向外多延伸約 6~7px，絕不大頭娃娃)
    const headBarbFlare = Math.max(4.5, 7 * scale * neckRatio);
    const headHalfW = (shaftEndW / 2) + headBarbFlare;

    const neckX = x2 - ux * headLen;
    const neckY = y2 - uy * headLen;

    // 1. 尾端起點兩翼 (厚實 ~6px)
    const tLx = x1 - nx * (shaftStartW / 2);
    const tLy = y1 - ny * (shaftStartW / 2);
    const tRx = x1 + nx * (shaftStartW / 2);
    const tRy = y1 + ny * (shaftStartW / 2);

    // 2. 頸部軸身兩翼 (厚實加粗 ~16px)
    const nLx = neckX - nx * (shaftEndW / 2);
    const nLy = neckY - ny * (shaftEndW / 2);
    const nRx = neckX + nx * (shaftEndW / 2);
    const nRy = neckY + ny * (shaftEndW / 2);

    // 3. 箭頭兩側倒鉤尖角
    const bLx = neckX - nx * headHalfW;
    const bLy = neckY - ny * headHalfW;
    const bRx = neckX + nx * headHalfW;
    const bRy = neckY + ny * headHalfW;

    return `M ${tLx.toFixed(1)} ${tLy.toFixed(1)} ` +
           `L ${nLx.toFixed(1)} ${nLy.toFixed(1)} ` +
           `L ${bLx.toFixed(1)} ${bLy.toFixed(1)} ` +
           `L ${x2.toFixed(1)} ${y2.toFixed(1)} ` +
           `L ${bRx.toFixed(1)} ${bRy.toFixed(1)} ` +
           `L ${nRx.toFixed(1)} ${nRy.toFixed(1)} ` +
           `L ${tRx.toFixed(1)} ${tRy.toFixed(1)} Z`;
  }

  // 3. SVG 筆劃、矩形、圓形、箭頭渲染
  function applyPenStyle(el, obj) {
    el.setAttribute('d', obj.d);
    el.setAttribute('stroke', obj.color || state.currentColor || '#2563eb');
    el.setAttribute('stroke-width', obj.strokeWidth || 4);
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-linejoin', 'round');
    if (obj.highlighter) {
      el.setAttribute('stroke-opacity', '0.4');
      el.style.mixBlendMode = 'multiply';
    }
  }

  function renderSvgElement(obj) {
    let el = document.getElementById(`svg_obj_${obj.id}`);
    const shouldRecreate = el && obj.type === 'arrow' && el.tagName.toLowerCase() !== 'path';
    if (!el || shouldRecreate) {
      if (shouldRecreate) el.closest('.svg-object').remove();
      if (obj.type === 'pen' || obj.type === 'arrow' || obj.type === 'line') el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      else if (obj.type === 'rect') el = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      else if (obj.type === 'circle') el = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      el.id = `svg_obj_${obj.id}`;
      // 每個筆跡與圖形各自成為一個圖層物件，才能與圖片、文字互相疊放
      const wrapper = document.createElement('div');
      wrapper.className = 'svg-object';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.append(el);
      wrapper.append(svg);
      if (obj.tpl) el.dataset.tpl = obj.id;
      bindSvgInteraction(el, obj);
    }
    const wrapper = el.closest('.svg-object');
    wrapper.firstElementChild.style.mixBlendMode = obj.highlighter ? 'multiply' : '';
    placeInStack(wrapper, obj);

    if (obj.type === 'pen') {
      applyPenStyle(el, obj);
    } else if (obj.type === 'line') {
      applyPenStyle(el, { ...obj, d: `M ${obj.x1} ${obj.y1} L ${obj.x2} ${obj.y2}` });
    } else if (obj.type === 'rect') {
      el.setAttribute('x', obj.x);
      el.setAttribute('y', obj.y);
      el.setAttribute('width', Math.max(1, obj.width));
      el.setAttribute('height', Math.max(1, obj.height));
      el.setAttribute('stroke', obj.color || state.currentColor || '#2563eb');
      el.setAttribute('stroke-width', obj.strokeWidth || 3);
      el.setAttribute('fill', obj.fill || 'transparent');
      el.setAttribute('rx', obj.radius || 4);
    } else if (obj.type === 'circle') {
      el.setAttribute('cx', obj.cx);
      el.setAttribute('cy', obj.cy);
      el.setAttribute('rx', Math.max(1, obj.rx));
      el.setAttribute('ry', Math.max(1, obj.ry));
      el.setAttribute('stroke', obj.color || state.currentColor || '#2563eb');
      el.setAttribute('stroke-width', obj.strokeWidth || 3);
      el.setAttribute('fill', obj.fill || 'transparent');
    } else if (obj.type === 'arrow') {
      const dStr = getArrowPathData(obj.x1 || 0, obj.y1 || 0, obj.x2 || 0, obj.y2 || 0, obj.strokeWidth || 4);
      el.setAttribute('d', dStr);
      const col = obj.color || state.currentColor || '#2563eb';
      el.setAttribute('fill', col);
      el.setAttribute('stroke', col);
      el.setAttribute('stroke-width', '1');
      el.setAttribute('stroke-linejoin', 'round');
    }

    // 支援 SVG 旋轉角度 (Rotation)
    const b = getObjBounds(obj);
    const cx = Math.round(b.x + b.width / 2);
    const cy = Math.round(b.y + b.height / 2);
    if (obj.rotation) {
      el.setAttribute('transform', `rotate(${obj.rotation} ${cx} ${cy})`);
    } else {
      el.removeAttribute('transform');
    }

    if (obj.tpl) {
      setTemplateObjectAccess(obj);
      return;
    }

    // SVG 物件作者標籤 (置於起點上方)
    let badgeEl = document.getElementById(`badge_obj_${obj.id}`);
    if (!badgeEl) {
      badgeEl = document.createElement('div');
      badgeEl.id = `badge_obj_${obj.id}`;
      badgeEl.className = 'obj-author-badge';
      badgeEl.textContent = obj.author || '同學';
      wrapper.append(badgeEl);
    }
    const bx = obj.x !== undefined ? obj.x : (obj.x1 !== undefined ? Math.min(obj.x1, obj.x2) : (obj.cx - (obj.rx || 0)));
    const by = obj.y !== undefined ? obj.y : (obj.y1 !== undefined ? Math.min(obj.y1, obj.y2) : (obj.cy - (obj.ry || 0)));
    badgeEl.style.left = bx + 'px';
    badgeEl.style.top = (by - 20) + 'px';
    badgeEl.style.display = state.showAuthorBadge ? 'block' : 'none';
  }

  // ===== SVG 與 HTML 物件懸停虛線外框 =====
  function showSvgHoverBox(obj) {
    const hoverBox = els.wbHoverBox || document.getElementById('wbHoverBox');
    if (!hoverBox || !obj) return;
    const b = getObjBounds(obj);
    const pad = 3;
    hoverBox.style.left = (b.x - pad) + 'px';
    hoverBox.style.top = (b.y - pad) + 'px';
    hoverBox.style.width = Math.max(10, b.width + pad * 2) + 'px';
    hoverBox.style.height = Math.max(10, b.height + pad * 2) + 'px';
    hoverBox.style.transform = obj.rotation ? `rotate(${obj.rotation}deg)` : 'none';
    hoverBox.style.transformOrigin = 'center center';
    hoverBox.style.display = 'block';
  }

  function hideSvgHoverBox() {
    const hoverBox = els.wbHoverBox || document.getElementById('wbHoverBox');
    if (hoverBox) hoverBox.style.display = 'none';
  }

  // ===== 物件拖曳與點選互動 (DOM & SVG) =====
  function setupHoverEffects(el, obj, isSvg) {
    el.addEventListener('pointerenter', () => {
      if (state.currentTool !== 'select' || state.isMarqueeSelecting) return;
      // 若該物件已被選中，已有變形控制點與外框，不需顯示懸停外框
      if (state.selectedObjIds && state.selectedObjIds.includes(obj.id)) return;

      if (isSvg) {
        showSvgHoverBox(obj);
      } else {
        el.classList.add('hover-target-outline');
      }
    });

    el.addEventListener('pointerleave', () => {
      if (isSvg) {
        hideSvgHoverBox();
      } else {
        el.classList.remove('hover-target-outline');
      }
    });
  }

  // ===== 歷史記錄還原 / 重做 (Item 1, Ctrl + Z / Ctrl + Y) =====
  let undoStack = [];
  let redoStack = [];
  let isApplyingHistory = false;

  function pushHistoryAction(action) {
    if (isApplyingHistory) return;
    undoStack.push(action);
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
    updateHistoryUI();
  }

  // 唯讀或被限制編輯時，也不能用還原與重做改動內容
  function canUseHistory() {
    if (isStudentAllowedToEdit()) return true;
    flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前設定白板為唯讀狀態');
    return false;
  }

  function updateHistoryUI() {
    if (els.btnUndo) els.btnUndo.disabled = (undoStack.length === 0);
    if (els.btnRedo) els.btnRedo.disabled = (redoStack.length === 0);
  }

  function undo() {
    if (!canUseHistory()) return;
    if (undoStack.length === 0) {
      flashToast('已無更早的操作可還原');
      return;
    }
    const action = undoStack.pop();
    redoStack.push(action);
    applyHistoryAction(action, true);
    updateHistoryUI();
    flashToast('↩️ 已還原上一步');
  }

  function redo() {
    if (!canUseHistory()) return;
    if (redoStack.length === 0) {
      flashToast('已無後續操作可重做');
      return;
    }
    const action = redoStack.pop();
    undoStack.push(action);
    applyHistoryAction(action, false);
    updateHistoryUI();
    flashToast('↪️ 已重做下一步');
  }

  // 重新放回已刪除的物件；放回別人的物件時記下是誰放回的
  function restoreObject(source) {
    const obj = JSON.parse(JSON.stringify(source));
    if (!isTeacherUser() && !obj.tpl && obj.authorId !== myClientId) obj.restoredBy = myClientId;
    state.objects[obj.id] = obj;
    renderObject(obj);
    pushObjectUpdate(obj);
  }

  function applyHistoryAction(action, isUndo) {
    isApplyingHistory = true;
    try {
      if (action.type === 'create') {
        // isUndo: 刪除物件; !isUndo: 重建物件
        if (isUndo) {
          action.objects.forEach(obj => {
            deleteObject(obj.id);
          });
        } else {
          action.objects.forEach(restoreObject);
        }
      } else if (action.type === 'delete') {
        // isUndo: 重建物件; !isUndo: 刪除物件
        if (isUndo) {
          action.objects.forEach(restoreObject);
        } else {
          action.objects.forEach(obj => {
            deleteObject(obj.id);
          });
        }
      } else if (action.type === 'update') {
        const list = isUndo ? action.before : action.after;
        list.forEach(obj => {
          const previous = state.objects[obj.id];
          if (!previous) { restoreObject(obj); return; }
          const next = JSON.parse(JSON.stringify(obj));
          if (previous.restoredBy) next.restoredBy = previous.restoredBy;
          state.objects[obj.id] = next;
          renderObject(next);
          pushObjectUpdate(next, previous);
        });
      }
      if (typeof updateSelectionActionBar === 'function') updateSelectionActionBar();
    } finally {
      isApplyingHistory = false;
    }
  }

  function eraseObjectByObj(obj) {
    if (!obj || !state.objects[obj.id]) return false;
    if (!isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前設定白板為唯讀狀態');
      return false;
    }
    if (!canModifyObject(obj)) {
      flashToast('⚠️ 老師已設定僅能刪除自己建立的物件');
      return false;
    }
    pushHistoryAction({ type: 'delete', objects: [JSON.parse(JSON.stringify(obj))] });
    deleteObject(obj.id);
    return true;
  }

  // 線條類物件要真的碰到線才擦除，避免斜線旁的空白處誤擦
  function isNearStroke(obj, pos, pad) {
    if (!['pen', 'line', 'arrow'].includes(obj.type)) return true;
    let { x, y } = pos;
    if (obj.rotation) {
      const b = getObjBounds(obj), cx = b.x + b.width / 2, cy = b.y + b.height / 2, r = -obj.rotation * Math.PI / 180;
      const dx = x - cx, dy = y - cy;
      x = cx + dx * Math.cos(r) - dy * Math.sin(r);
      y = cy + dx * Math.sin(r) + dy * Math.cos(r);
    }
    const c = obj.type === 'pen' ? (obj.d || '').match(/-?[\d.]+/g)?.map(Number) || [] : [obj.x1, obj.y1, obj.x2, obj.y2];
    const reach = pad + (obj.strokeWidth || 4) / 2;
    if (c.length === 2) return Math.hypot(x - c[0], y - c[1]) <= reach;
    for (let i = 0; i + 3 < c.length; i += 2) {
      if (distanceToSegment(x, y, c[i], c[i + 1], c[i + 2], c[i + 3]) <= reach) return true;
    }
    return false;
  }

  function eraseAtPoint(clientX, clientY) {
    if (!isStudentAllowedToEdit()) return;
    const pos = screenToWorld(clientX, clientY);
    const pad = 10 / (state.view.zoom || 1);
    const hitBox = { x: pos.x - pad, y: pos.y - pad, w: pad * 2, h: pad * 2 };
    Object.values(state.objects).forEach(obj => {
      if (!obj || obj.tpl || !canModifyObject(obj)) return; // 範本不會被橡皮擦擦掉
      const ob = getObjBounds(obj);
      if (intersectRect(hitBox, ob) && isNearStroke(obj, pos, pad)) {
        eraseObjectByObj(obj);
      }
    });
  }

  let penDown = false;
  let lastPenAt = -Infinity;
  let activePointerId = null;
  let activePointerType = '';

  function handleObjectPointerDown(e, obj, el, isSvg) {
    obj = state.objects[obj.id] || obj; // 一律使用最新內容，避免還原時回到舊位置
    if (state.currentTool === 'eraser') {
      if (obj.tpl || isPalmTouch(e)) return;
      activePointerId = e.pointerId;
      e.preventDefault();
      e.stopPropagation();
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      state.isErasing = true;
      eraseObjectByObj(obj);
      return;
    }

    if (e.target.closest('a') || e.target.closest('.sticky-content[contenteditable="true"]')) return;
    if (state.currentTool !== 'select') return;

    hideSvgHoverBox();

    if (!canModifyObject(obj)) {
      flashToast('⚠️ 老師已設定僅能移動自己建立的物件');
      return;
    }

    e.stopPropagation();

    // 處理多選 (Shift 或 Ctrl 點選) 與單選
    if (e.shiftKey || e.ctrlKey) {
      if (state.selectedObjIds.includes(obj.id)) {
        state.selectedObjIds = state.selectedObjIds.filter(id => id !== obj.id);
      } else {
        state.selectedObjIds.push(obj.id);
      }
    } else {
      if (!state.selectedObjIds.includes(obj.id)) {
        state.selectedObjIds = [obj.id];
      }
    }

    updateSelectionVisuals();
    updateSelectionActionBar();

    // 準備拖曳 (支援所有選取物件同動)
    const startPos = screenToWorld(e.clientX, e.clientY);
    const snapshots = {};
    state.selectedObjIds.forEach(id => {
      const o = state.objects[id];
      if (o && canModifyObject(o)) {
        snapshots[id] = JSON.parse(JSON.stringify(o));
      }
    });
    // 範本：移動區塊時，標題與下層分支跟著移動，連接線的端點也跟著走
    const templateObjects = templateObjectList();
    const linkedEnds = {};
    Object.keys(snapshots).filter(id => state.objects[id].tpl).forEach(function follow(id) {
      const part = state.objects[id].part;
      if (!part) return;
      templateObjects.forEach(o => {
        if (o.owner === part && !snapshots[o.id]) {
          snapshots[o.id] = JSON.parse(JSON.stringify(o));
          follow(o.id);
        }
      });
    });
    const movingParts = new Set(Object.keys(snapshots).map(id => state.objects[id].part).filter(Boolean));
    templateObjects.forEach(o => {
      if (!o.from || snapshots[o.id]) return;
      const ends = { from: movingParts.has(o.from), to: movingParts.has(o.to) };
      if (!ends.from && !ends.to) return;
      linkedEnds[o.id] = ends;
      snapshots[o.id] = JSON.parse(JSON.stringify(o));
    });

    let hasMoved = false;

    function onMove(me) {
      hasMoved = true;
      const cur = screenToWorld(me.clientX, me.clientY);
      const dx = cur.x - startPos.x;
      const dy = cur.y - startPos.y;

      Object.keys(snapshots).forEach(id => {
        const orig = snapshots[id];
        const target = state.objects[id];
        if (!target) return;

        if (target.type === 'sticky' || target.type === 'image' || target.type === 'text') {
          target.x = Math.round(orig.x + dx);
          target.y = Math.round(orig.y + dy);
          const hEl = document.getElementById(`html_obj_${id}`);
          if (hEl) {
            hEl.style.left = target.x + 'px';
            hEl.style.top = target.y + 'px';
          }
          const bEl = document.getElementById(`badge_obj_${id}`);
          if (bEl) {
            bEl.style.left = target.x + 'px';
            bEl.style.top = (target.y - 20) + 'px';
          }
        } else if (target.type === 'rect') {
          target.x = Math.round(orig.x + dx);
          target.y = Math.round(orig.y + dy);
          renderSvgElement(target);
        } else if (target.type === 'circle') {
          target.cx = Math.round(orig.cx + dx);
          target.cy = Math.round(orig.cy + dy);
          renderSvgElement(target);
        } else if (target.type === 'arrow' || target.type === 'line') {
          const ends = linkedEnds[id] || { from: true, to: true };
          if (ends.from) {
            target.x1 = Math.round(orig.x1 + dx);
            target.y1 = Math.round(orig.y1 + dy);
          }
          if (ends.to) {
            target.x2 = Math.round(orig.x2 + dx);
            target.y2 = Math.round(orig.y2 + dy);
          }
          renderSvgElement(target);
        } else if (target.type === 'pen') {
          target.d = translateSvgPath(orig.d, dx, dy);
          renderSvgElement(target);
        }
      });

      updateSelectionActionBar();
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);

      if (hasMoved) {
        const beforeList = [];
        const afterList = [];
        Object.keys(snapshots).forEach(id => {
          if (state.objects[id]) {
            beforeList.push(snapshots[id]);
            afterList.push(JSON.parse(JSON.stringify(state.objects[id])));
            pushObjectUpdate(state.objects[id], snapshots[id]);
          }
        });
        if (beforeList.length > 0) {
          pushHistoryAction({ type: 'update', before: beforeList, after: afterList });
        }
      }
      updateSelectionActionBar();
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function bindObjectInteraction(el, obj) {
    setupHoverEffects(el, obj, false);
    el.addEventListener('pointerdown', (e) => handleObjectPointerDown(e, obj, el, false));
  }

  function bindSvgInteraction(el, obj) {
    setupHoverEffects(el, obj, true);
    el.addEventListener('pointerdown', (e) => handleObjectPointerDown(e, obj, el, true));
  }

  function translateSvgPath(d, dx, dy) {
    return d.replace(/([ML])\s*(-?[\d.]+)\s*[, ]\s*(-?[\d.]+)/g, (_, cmd, x, y) => {
      return `${cmd} ${(parseFloat(x) + dx).toFixed(1)} ${(parseFloat(y) + dy).toFixed(1)}`;
    });
  }

  function scaleSvgPath(d, oldB, newX, newY, newW, newH) {
    if (!d || !oldB || oldB.width <= 0 || oldB.height <= 0) return d;
    const sx = newW / oldB.width;
    const sy = newH / oldB.height;
    return d.replace(/([ML])\s*(-?[\d.]+)\s*[, ]\s*(-?[\d.]+)/g, (_, cmd, x, y) => {
      const nx = newX + (parseFloat(x) - oldB.x) * sx;
      const ny = newY + (parseFloat(y) - oldB.y) * sy;
      return `${cmd} ${nx.toFixed(1)} ${ny.toFixed(1)}`;
    });
  }

  function pointsToSvgPath(pts) {
    if (!pts || pts.length === 0) return '';
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  }

  // ===== 互動白板物件變形覆蓋層 (8 個控制點 + 旋轉把手 + 影像裁切) =====
  let isTransformInitialized = false;

  function initTransformOverlay() {
    if (isTransformInitialized) return;
    const overlay = els.wbTransformOverlay || document.getElementById('wbTransformOverlay');
    if (!overlay) return;
    isTransformInitialized = true;

    overlay.innerHTML = `
      <div class="wb-rot-stem"></div>
      <div class="wb-handle wb-handle-rot" data-handle="rot" title="旋轉物件 (拖曳旋轉，按住 Shift 鍵以 15 度吸附)">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
        </svg>
      </div>
      <div class="wb-handle wb-handle-corner wb-handle-nw" data-handle="nw" title="放大 / 縮小"></div>
      <div class="wb-handle wb-handle-corner wb-handle-ne" data-handle="ne" title="放大 / 縮小"></div>
      <div class="wb-handle wb-handle-corner wb-handle-se" data-handle="se" title="放大 / 縮小"></div>
      <div class="wb-handle wb-handle-corner wb-handle-sw" data-handle="sw" title="放大 / 縮小"></div>
      <div class="wb-handle wb-handle-edge wb-handle-n" data-handle="n"></div>
      <div class="wb-handle wb-handle-edge wb-handle-e" data-handle="e"></div>
      <div class="wb-handle wb-handle-edge wb-handle-s" data-handle="s"></div>
      <div class="wb-handle wb-handle-edge wb-handle-w" data-handle="w"></div>
    `;

    overlay.querySelectorAll('.wb-handle').forEach(handle => {
      handle.addEventListener('pointerdown', (e) => onHandlePointerDown(e, handle.dataset.handle));
    });

    if (els.btnResetRotation) {
      els.btnResetRotation.onclick = () => {
        const selectedId = state.selectedObjId;
        const obj = state.objects[selectedId];
        if (!obj || !canModifyObject(obj)) return;
        const beforeSnap = JSON.parse(JSON.stringify(obj));
        obj.rotation = 0;
        renderObject(obj);
        pushObjectUpdate(obj, beforeSnap);
        pushHistoryAction({ type: 'update', before: [beforeSnap], after: [JSON.parse(JSON.stringify(obj))] });
        updateSelectionActionBar();
        updateTransformOverlay();
        flashToast('🔄 物件已轉正為 0 度');
      };
    }

    if (els.btnResetCrop) {
      els.btnResetCrop.onclick = () => {
        const selectedId = state.selectedObjId;
        const obj = state.objects[selectedId];
        if (!obj || obj.type !== 'image' || !canModifyObject(obj)) return;
        const beforeSnap = JSON.parse(JSON.stringify(obj));
        const crop = obj.crop || { top: 0, right: 0, bottom: 0, left: 0 };
        const visW_ratio = Math.max(0.05, (100 - (crop.left || 0) - (crop.right || 0)) / 100);
        const visH_ratio = Math.max(0.05, (100 - (crop.top || 0) - (crop.bottom || 0)) / 100);
        const fullW = obj.width / visW_ratio;
        const fullH = obj.height / visH_ratio;
        const rad = (obj.rotation || 0) * Math.PI / 180;
        const dLocalX = -((crop.left || 0) / 100) * fullW;
        const dLocalY = -((crop.top || 0) / 100) * fullH;
        obj.x = Math.round(obj.x + dLocalX * Math.cos(rad) - dLocalY * Math.sin(rad));
        obj.y = Math.round(obj.y + dLocalX * Math.sin(rad) + dLocalY * Math.cos(rad));
        obj.width = Math.round(fullW);
        obj.height = Math.round(fullH);
        obj.crop = { top: 0, right: 0, bottom: 0, left: 0 };
        renderObject(obj);
        pushObjectUpdate(obj, beforeSnap);
        pushHistoryAction({ type: 'update', before: [beforeSnap], after: [JSON.parse(JSON.stringify(obj))] });
        updateSelectionActionBar();
        updateTransformOverlay();
        flashToast('✂️ 圖片裁切已重設為完整全圖');
      };
    }
  }

  function updateTransformOverlay() {
    const overlay = els.wbTransformOverlay || document.getElementById('wbTransformOverlay');
    if (!overlay) return;
    if (!isTransformInitialized) initTransformOverlay();

    const selectedIds = state.selectedObjIds || [];
    if (selectedIds.length !== 1 || state.currentTool !== 'select') {
      overlay.style.display = 'none';
      return;
    }

    const obj = state.objects[selectedIds[0]];
    if (!obj) {
      overlay.style.display = 'none';
      return;
    }

    const b = getObjBounds(obj);
    overlay.style.left = b.x + 'px';
    overlay.style.top = b.y + 'px';
    overlay.style.width = Math.max(10, b.width) + 'px';
    overlay.style.height = Math.max(10, b.height) + 'px';
    overlay.style.transform = obj.rotation ? `rotate(${obj.rotation}deg)` : 'none';
    overlay.style.transformOrigin = 'center center';
    overlay.style.display = 'block';

    const isImage = (obj.type === 'image');
    if (isImage) {
      overlay.classList.add('is-image-object');
      const hn = overlay.querySelector('.wb-handle-n');
      const hs = overlay.querySelector('.wb-handle-s');
      const hw = overlay.querySelector('.wb-handle-w');
      const he = overlay.querySelector('.wb-handle-e');
      if (hn) hn.title = '✂️ 裁切上方 (拖曳調整裁切邊界)';
      if (hs) hs.title = '✂️ 裁切下方 (拖曳調整裁切邊界)';
      if (hw) hw.title = '✂️ 裁切左側 (拖曳調整裁切邊界)';
      if (he) he.title = '✂️ 裁切右側 (拖曳調整裁切邊界)';
    } else {
      overlay.classList.remove('is-image-object');
      const hn = overlay.querySelector('.wb-handle-n');
      const hs = overlay.querySelector('.wb-handle-s');
      const hw = overlay.querySelector('.wb-handle-w');
      const he = overlay.querySelector('.wb-handle-e');
      if (hn) hn.title = '調整高度';
      if (hs) hs.title = '調整高度';
      if (hw) hw.title = '調整寬度';
      if (he) he.title = '調整寬度';
    }

    const editable = canModifyObject(obj);
    overlay.querySelectorAll('.wb-handle').forEach(h => {
      h.style.display = editable ? 'flex' : 'none';
    });
    const rotStem = overlay.querySelector('.wb-rot-stem');
    if (rotStem) rotStem.style.display = editable ? 'block' : 'none';
  }

  function onHandlePointerDown(e, handleType) {
    const selectedIds = state.selectedObjIds || [];
    if (selectedIds.length !== 1) return;
    const obj = state.objects[selectedIds[0]];
    if (!obj || !canModifyObject(obj)) {
      flashToast('⚠️ 僅能編輯自己建立的物件或需老師權限');
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const initialObj = JSON.parse(JSON.stringify(obj));
    const initialBounds = getObjBounds(initialObj);
    const initialCenter = {
      x: initialBounds.x + initialBounds.width / 2,
      y: initialBounds.y + initialBounds.height / 2
    };
    const startPointer = screenToWorld(e.clientX, e.clientY);
    let hasModified = false;

    function onMove(me) {
      hasModified = true;
      const curPointer = screenToWorld(me.clientX, me.clientY);
      const rot = initialObj.rotation || 0;
      const rad = rot * Math.PI / 180;

      if (handleType === 'rot') {
        const theta = Math.atan2(curPointer.y - initialCenter.y, curPointer.x - initialCenter.x);
        let deg = Math.round(((theta * 180 / Math.PI + 90) % 360 + 360) % 360);
        if (me.shiftKey) deg = Math.round(deg / 15) * 15;
        obj.rotation = deg;
      } else if (['nw', 'ne', 'se', 'sw'].includes(handleType)) {
        const opposite = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };
        const cornerSign = { nw: { x: -1, y: -1 }, ne: { x: 1, y: -1 }, se: { x: 1, y: 1 }, sw: { x: -1, y: 1 } };
        const opp = opposite[handleType];
        const anchorSign = cornerSign[opp];
        const anchorLocal = { x: anchorSign.x * initialBounds.width / 2, y: anchorSign.y * initialBounds.height / 2 };
        const anchorWorld = {
          x: initialCenter.x + anchorLocal.x * Math.cos(rad) - anchorLocal.y * Math.sin(rad),
          y: initialCenter.y + anchorLocal.x * Math.sin(rad) + anchorLocal.y * Math.cos(rad)
        };
        const vWorld = { x: curPointer.x - anchorWorld.x, y: curPointer.y - anchorWorld.y };
        const vLocalX = vWorld.x * Math.cos(-rad) - vWorld.y * Math.sin(-rad);
        const vLocalY = vWorld.x * Math.sin(-rad) + vWorld.y * Math.cos(-rad);
        let newW = Math.max(25, -anchorSign.x * vLocalX);
        let newH = Math.max(25, -anchorSign.y * vLocalY);

        if (obj.type === 'image' || obj.type === 'text' || me.shiftKey) {
          const ratio = initialBounds.width / Math.max(1, initialBounds.height);
          if (Math.abs(newW - initialBounds.width) > Math.abs(newH - initialBounds.height)) {
            newH = Math.max(20, newW / ratio);
          } else {
            newW = Math.max(20, newH * ratio);
          }
        }

        const localCenterOffset = { x: -anchorSign.x * newW / 2, y: -anchorSign.y * newH / 2 };
        const newCenter = {
          x: anchorWorld.x + localCenterOffset.x * Math.cos(rad) - localCenterOffset.y * Math.sin(rad),
          y: anchorWorld.y + localCenterOffset.x * Math.sin(rad) + localCenterOffset.y * Math.cos(rad)
        };
        const newX = Math.round(newCenter.x - newW / 2);
        const newY = Math.round(newCenter.y - newH / 2);
        newW = Math.round(newW);
        newH = Math.round(newH);

        if (obj.type === 'sticky' || obj.type === 'image' || obj.type === 'rect') {
          obj.x = newX;
          obj.y = newY;
          obj.width = newW;
          obj.height = newH;
        } else if (obj.type === 'circle') {
          obj.cx = Math.round(newCenter.x);
          obj.cy = Math.round(newCenter.y);
          obj.rx = Math.max(5, Math.round(newW / 2));
          obj.ry = Math.max(5, Math.round(newH / 2));
        } else if (obj.type === 'text') {
          // 拖曳角落時文字等比例放大縮小
          obj.x = newX;
          obj.y = newY;
          if (initialObj.width) obj.width = newW; // 沒調整過寬度的文字，寬度隨內容自動伸縮
          obj.fontSize = Math.max(12, Math.min(240, Math.round((initialObj.fontSize || 28) * newW / Math.max(1, initialBounds.width))));
        } else if (obj.type === 'arrow' || obj.type === 'line') {
          const sx = newW / Math.max(1, initialBounds.width);
          const sy = newH / Math.max(1, initialBounds.height);
          obj.x1 = Math.round(newX + (initialObj.x1 - initialBounds.x) * sx);
          obj.y1 = Math.round(newY + (initialObj.y1 - initialBounds.y) * sy);
          obj.x2 = Math.round(newX + (initialObj.x2 - initialBounds.x) * sx);
          obj.y2 = Math.round(newY + (initialObj.y2 - initialBounds.y) * sy);
        } else if (obj.type === 'pen') {
          obj.d = scaleSvgPath(initialObj.d, initialBounds, newX, newY, newW, newH);
        }
      } else if (['n', 's', 'e', 'w'].includes(handleType)) {
        const dx = curPointer.x - startPointer.x;
        const dy = curPointer.y - startPointer.y;
        const localDx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
        const localDy = dx * Math.sin(-rad) + dy * Math.cos(-rad);

        if (obj.type === 'image') {
          // 影像物件：四個邊中間節點為「裁切 (Crop)」
          const c = initialObj.crop || { top: 0, right: 0, bottom: 0, left: 0 };
          const visW_ratio = Math.max(0.05, (100 - (c.left || 0) - (c.right || 0)) / 100);
          const visH_ratio = Math.max(0.05, (100 - (c.top || 0) - (c.bottom || 0)) / 100);
          const fullW = initialBounds.width / visW_ratio;
          const fullH = initialBounds.height / visH_ratio;

          if (handleType === 'e') {
            const deltaCropRight_pct = (-localDx / fullW) * 100;
            const targetCropRight = Math.max(0, Math.min(85 - (c.left || 0), (c.right || 0) + deltaCropRight_pct));
            const newW = Math.max(25, fullW * (100 - (c.left || 0) - targetCropRight) / 100);
            obj.width = Math.round(newW);
            obj.crop = { ...c, right: Math.round(targetCropRight * 10) / 10 };
          } else if (handleType === 'w') {
            const deltaCropLeft_pct = (localDx / fullW) * 100;
            const targetCropLeft = Math.max(0, Math.min(85 - (c.right || 0), (c.left || 0) + deltaCropLeft_pct));
            const newW = Math.max(25, fullW * (100 - targetCropLeft - (c.right || 0)) / 100);
            const dLocalX = (targetCropLeft - (c.left || 0)) / 100 * fullW;
            obj.x = Math.round(initialObj.x + dLocalX * Math.cos(rad));
            obj.y = Math.round(initialObj.y + dLocalX * Math.sin(rad));
            obj.width = Math.round(newW);
            obj.crop = { ...c, left: Math.round(targetCropLeft * 10) / 10 };
          } else if (handleType === 's') {
            const deltaCropBottom_pct = (-localDy / fullH) * 100;
            const targetCropBottom = Math.max(0, Math.min(85 - (c.top || 0), (c.bottom || 0) + deltaCropBottom_pct));
            const newH = Math.max(25, fullH * (100 - (c.top || 0) - targetCropBottom) / 100);
            obj.height = Math.round(newH);
            obj.crop = { ...c, bottom: Math.round(targetCropBottom * 10) / 10 };
          } else if (handleType === 'n') {
            const deltaCropTop_pct = (localDy / fullH) * 100;
            const targetCropTop = Math.max(0, Math.min(85 - (c.bottom || 0), (c.top || 0) + deltaCropTop_pct));
            const newH = Math.max(25, fullH * (100 - targetCropTop - (c.bottom || 0)) / 100);
            const dLocalY = (targetCropTop - (c.top || 0)) / 100 * fullH;
            obj.x = Math.round(initialObj.x - dLocalY * Math.sin(rad));
            obj.y = Math.round(initialObj.y + dLocalY * Math.cos(rad));
            obj.height = Math.round(newH);
            obj.crop = { ...c, top: Math.round(targetCropTop * 10) / 10 };
          }
        } else {
          // 非影像物件：邊界拉伸 (Resize Dimension)
          if (handleType === 'e') {
            const newW = Math.max(25, initialBounds.width + localDx);
            const shift = (newW - initialBounds.width) / 2;
            if (obj.type === 'circle') {
              obj.rx = Math.max(5, Math.round(newW / 2));
              obj.cx = Math.round(initialCenter.x + shift * Math.cos(rad));
              obj.cy = Math.round(initialCenter.y + shift * Math.sin(rad));
            } else {
              obj.width = Math.round(newW);
              obj.x = Math.round(initialObj.x + shift * Math.cos(rad) - shift);
              obj.y = Math.round(initialObj.y + shift * Math.sin(rad));
            }
          } else if (handleType === 'w') {
            const newW = Math.max(25, initialBounds.width - localDx);
            const shift = -(newW - initialBounds.width) / 2;
            if (obj.type === 'circle') {
              obj.rx = Math.max(5, Math.round(newW / 2));
              obj.cx = Math.round(initialCenter.x + shift * Math.cos(rad));
              obj.cy = Math.round(initialCenter.y + shift * Math.sin(rad));
            } else {
              obj.width = Math.round(newW);
              obj.x = Math.round(initialObj.x + shift * Math.cos(rad) - shift);
              obj.y = Math.round(initialObj.y + shift * Math.sin(rad));
            }
          } else if (handleType === 's') {
            const newH = Math.max(25, initialBounds.height + localDy);
            const shift = (newH - initialBounds.height) / 2;
            if (obj.type === 'circle') {
              obj.ry = Math.max(5, Math.round(newH / 2));
              obj.cx = Math.round(initialCenter.x - shift * Math.sin(rad));
              obj.cy = Math.round(initialCenter.y + shift * Math.cos(rad));
            } else {
              obj.height = Math.round(newH);
              obj.x = Math.round(initialObj.x - shift * Math.sin(rad));
              obj.y = Math.round(initialObj.y + shift * Math.cos(rad) - shift);
            }
          } else if (handleType === 'n') {
            const newH = Math.max(25, initialBounds.height - localDy);
            const shift = -(newH - initialBounds.height) / 2;
            if (obj.type === 'circle') {
              obj.ry = Math.max(5, Math.round(newH / 2));
              obj.cx = Math.round(initialCenter.x - shift * Math.sin(rad));
              obj.cy = Math.round(initialCenter.y + shift * Math.cos(rad));
            } else {
              obj.height = Math.round(newH);
              obj.x = Math.round(initialObj.x - shift * Math.sin(rad));
              obj.y = Math.round(initialObj.y + shift * Math.cos(rad) - shift);
            }
          }
        }
      }

      renderObject(obj);
      updateTransformOverlay();
      updateSelectionActionBar();
    }

    function onUp() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (hasModified) {
        pushObjectUpdate(obj, initialObj);
        pushHistoryAction({ type: 'update', before: [initialObj], after: [JSON.parse(JSON.stringify(obj))] });
        updateSelectionVisuals();
        updateSelectionActionBar();
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  // ===== 選取管理與外觀視覺 =====
  function selectObject(id, addToSelection) {
    if (addToSelection) {
      if (!state.selectedObjIds.includes(id)) state.selectedObjIds.push(id);
    } else {
      state.selectedObjIds = [id];
    }
    updateSelectionVisuals();
    updateSelectionActionBar();
    updateTransformOverlay();
  }

  function deselectAll() {
    state.selectedObjIds = [];
    updateSelectionVisuals();
    updateSelectionActionBar();
    updateTransformOverlay();
  }

  function updateSelectionVisuals() {
    document.querySelectorAll('.selected-border').forEach(el => el.classList.remove('selected-border'));
    document.querySelectorAll('.selected-svg-outline').forEach(el => el.classList.remove('selected-svg-outline'));
    document.querySelectorAll('.hover-target-outline').forEach(el => el.classList.remove('hover-target-outline'));
    hideSvgHoverBox();

    // 多選時對 HTML 物件加上 selected-border，單選由 Transform Overlay 統一呈現外框與 8 控制點
    if (state.selectedObjIds && state.selectedObjIds.length > 1) {
      state.selectedObjIds.forEach(id => {
        const htmlEl = document.getElementById(`html_obj_${id}`);
        if (htmlEl) htmlEl.classList.add('selected-border');
      });
    }
  }

  // 計算物件的世界座標包圍盒 (Bounding Box)
  function getObjBounds(obj) {
    if (!obj) return { x: 0, y: 0, width: 0, height: 0 };
    if (obj.type === 'sticky') {
      return { x: obj.x || 0, y: obj.y || 0, width: obj.width || 210, height: obj.height || 140 };
    }
    if (obj.type === 'image') {
      return { x: obj.x || 0, y: obj.y || 0, width: obj.width || 320, height: obj.height || 200 };
    }
    if (obj.type === 'text') {
      // 以畫面上的實際大小為準；白板分頁尚未顯示時量不到，先用文字行數估算
      const el = document.getElementById(`html_obj_${obj.id}`);
      const lines = (obj.text || '').split('\n').length;
      return {
        x: obj.x || 0,
        y: obj.y || 0,
        width: obj.width || (el && el.offsetWidth) || 40,
        height: (el && el.offsetHeight) || obj.height || Math.round((obj.fontSize || 28) * 1.4 * lines + 8)
      };
    }
    if (obj.type === 'rect') {
      return { x: obj.x || 0, y: obj.y || 0, width: Math.max(5, obj.width || 0), height: Math.max(5, obj.height || 0) };
    }
    if (obj.type === 'circle') {
      const rx = obj.rx || 10;
      const ry = obj.ry || 10;
      return { x: (obj.cx || 0) - rx, y: (obj.cy || 0) - ry, width: rx * 2, height: ry * 2 };
    }
    if (obj.type === 'arrow' || obj.type === 'line') {
      const pad = obj.type === 'line' ? 10 : 20;
      const minX = Math.min(obj.x1 || 0, obj.x2 || 0) - pad;
      const minY = Math.min(obj.y1 || 0, obj.y2 || 0) - pad;
      const w = Math.abs((obj.x2 || 0) - (obj.x1 || 0)) + pad * 2;
      const h = Math.abs((obj.y2 || 0) - (obj.y1 || 0)) + pad * 2;
      return { x: minX, y: minY, width: w, height: h };
    }
    if (obj.type === 'pen') {
      if (obj.points && obj.points.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        obj.points.forEach(p => {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        });
        return { x: minX, y: minY, width: Math.max(10, maxX - minX), height: Math.max(10, maxY - minY) };
      }
      const coords = (obj.d || '').match(/-?[\d.]+/g);
      if (coords && coords.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < coords.length; i += 2) {
          const px = parseFloat(coords[i]);
          const py = parseFloat(coords[i + 1]);
          if (!isNaN(px) && !isNaN(py)) {
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
        }
        if (minX !== Infinity) {
          return { x: minX, y: minY, width: Math.max(10, maxX - minX), height: Math.max(10, maxY - minY) };
        }
      }
    }
    return { x: 0, y: 0, width: 20, height: 20 };
  }

  function intersectRect(r1, r2) {
    return !(
      r2.x > r1.x + r1.w ||
      r2.x + r2.width < r1.x ||
      r2.y > r1.y + r1.h ||
      r2.y + r2.height < r1.y
    );
  }

  function setObjPos(obj, newX, newY) {
    const b = getObjBounds(obj);
    const dx = newX - b.x;
    const dy = newY - b.y;
    moveObjDelta(obj, dx, dy);
  }

  function moveObjDelta(obj, dx, dy) {
    if (obj.type === 'sticky' || obj.type === 'image' || obj.type === 'rect' || obj.type === 'text') {
      obj.x = Math.round(obj.x + dx);
      obj.y = Math.round(obj.y + dy);
      if (obj.type === 'sticky' || obj.type === 'image' || obj.type === 'text') {
        const hEl = document.getElementById(`html_obj_${obj.id}`);
        if (hEl) {
          hEl.style.left = obj.x + 'px';
          hEl.style.top = obj.y + 'px';
        }
        const bEl = document.getElementById(`badge_obj_${obj.id}`);
        if (bEl) {
          bEl.style.left = obj.x + 'px';
          bEl.style.top = (obj.y - 20) + 'px';
        }
      } else {
        renderSvgElement(obj);
      }
    } else if (obj.type === 'circle') {
      obj.cx = Math.round(obj.cx + dx);
      obj.cy = Math.round(obj.cy + dy);
      renderSvgElement(obj);
    } else if (obj.type === 'arrow' || obj.type === 'line') {
      obj.x1 = Math.round(obj.x1 + dx);
      obj.y1 = Math.round(obj.y1 + dy);
      obj.x2 = Math.round(obj.x2 + dx);
      obj.y2 = Math.round(obj.y2 + dy);
      renderSvgElement(obj);
    } else if (obj.type === 'pen') {
      obj.d = translateSvgPath(obj.d, dx, dy);
      renderSvgElement(obj);
    }
  }

  // 更新懸浮選取工具列位置 (Item 5 & 9)
  function updateSelectionActionBar() {
    if (!els.selectionActionBar) return;
    const selectedIds = state.selectedObjIds || [];
    if (selectedIds.length === 0) {
      els.selectionActionBar.style.display = 'none';
      if (typeof updateTransformOverlay === 'function') updateTransformOverlay();
      return;
    }

    const objs = selectedIds.map(id => state.objects[id]).filter(Boolean);
    if (objs.length === 0) {
      els.selectionActionBar.style.display = 'none';
      if (typeof updateTransformOverlay === 'function') updateTransformOverlay();
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    objs.forEach(o => {
      const b = getObjBounds(o);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.width > maxX) maxX = b.x + b.width;
      if (b.y + b.height > maxY) maxY = b.y + b.height;
    });

    const midX = (minX + maxX) / 2;
    const singleObj = objs.length === 1 ? objs[0] : null;
    const topY = minY - (singleObj ? 32 : 0);
    const vpPos = worldToViewport(midX, topY);

    els.selectionActionBar.style.left = Math.round(vpPos.x) + 'px';
    els.selectionActionBar.style.top = Math.round(vpPos.y - 14) + 'px';
    els.selectionActionBar.style.display = 'flex';

    if (els.groupMultiAlign) {
      els.groupMultiAlign.style.display = objs.length > 1 ? 'inline-flex' : 'none';
    }

    // 更新轉正與重設裁切按鈕狀態
    if (els.btnResetRotation) {
      els.btnResetRotation.style.display = (singleObj && singleObj.rotation) ? 'inline-flex' : 'none';
    }
    if (els.btnResetCrop) {
      const c = singleObj && singleObj.type === 'image' && singleObj.crop;
      const hasCrop = c && ((c.top || 0) > 0 || (c.right || 0) > 0 || (c.bottom || 0) > 0 || (c.left || 0) > 0);
      els.btnResetCrop.style.display = hasCrop ? 'inline-flex' : 'none';
    }

    // 選單不超出畫面左右與上緣
    const bar = els.selectionActionBar;
    const half = bar.offsetWidth / 2 + 8;
    const viewportWidth = els.canvasViewport.clientWidth;
    bar.style.left = Math.round(Math.max(half, Math.min(viewportWidth - half, vpPos.x))) + 'px';
    bar.style.top = Math.round(Math.max(bar.offsetHeight + 20, vpPos.y - 14)) + 'px';

    if (typeof updateTransformOverlay === 'function') {
      updateTransformOverlay();
    }
  }

  // 複製選取的物件，複本放在右下方並改為選取複本，可連續複製
  function duplicateSelectedObjects() {
    if (!isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前設定白板為唯讀狀態');
      return;
    }
    const selected = state.selectedObjIds.map(id => state.objects[id]).filter(obj => obj && canModifyObject(obj));
    if (!selected.length) return;
    // 範本區塊連同標題、下層分支一起複製
    const sources = new Map(selected.map(obj => [obj.id, obj]));
    const templateObjects = templateObjectList();
    selected.filter(obj => obj.part).forEach(function follow(obj) {
      templateObjects.filter(child => child.owner === obj.part && !sources.has(child.id)).forEach(child => {
        sources.set(child.id, child);
        if (child.part) follow(child);
      });
    });
    const copiedParts = new Set([...sources.values()].map(obj => obj.part).filter(Boolean));
    templateObjects.filter(obj => copiedParts.has(obj.to)).forEach(obj => sources.set(obj.id, obj));

    const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const offset = Math.round(30 / Math.min(1, state.view.zoom || 1));
    const idMap = new Map();
    const copies = [...sources.values()].sort(compareStack).map((source, index) => {
      const { _loadedImg, ...plain } = source;
      const copy = JSON.parse(JSON.stringify(plain));
      const order = String(index).padStart(3, '0');
      // 範本依編號決定前後順序，連接線以 0 開頭排在所有區塊下方
      copy.id = source.tpl ? `tpl_${source.type === 'line' ? '0' : ''}${stamp}_${order}` : `obj_${Date.now()}_${stamp.slice(-3)}${order}`;
      idMap.set(source.id, copy.id);
      ['part', 'owner', 'from', 'to'].forEach(key => { if (copiedParts.has(copy[key])) copy[key] += `_${stamp}`; });
      if (!source.tpl) {
        delete copy.z;
        copy.author = myName;
        copy.authorId = myClientId;
      }
      ['x', 'y', 'cx', 'cy'].forEach(key => { if (typeof copy[key] === 'number') copy[key] += offset; });
      // 連到未複製物件的那一端（例如中心主題）留在原處，複製出的分支仍接在同一個主題
      if (typeof copy.x1 === 'number') {
        if (!copy.from || copiedParts.has(source.from)) { copy.x1 += offset; copy.y1 += offset; }
        copy.x2 += offset;
        copy.y2 += offset;
      }
      if (copy.d) copy.d = translateSvgPath(copy.d, offset, offset);
      return copy;
    });
    copies.forEach(copy => {
      if (!copy.tpl) stackOnTop(copy);
      state.objects[copy.id] = copy;
      renderObject(copy);
      pushObjectUpdate(copy);
    });
    pushHistoryAction({ type: 'create', objects: JSON.parse(JSON.stringify(copies)) });
    state.selectedObjIds = selected.map(obj => idMap.get(obj.id));
    updateSelectionVisuals();
    updateSelectionActionBar();
    flashToast(selected.length > 1 ? `✅ 已複製 ${selected.length} 個物件` : '✅ 已複製物件');
  }

  // 調整物件圖層順序；上移與下移以畫面上有重疊的物件為準，按一次就看得出變化
  function reorderSelectedLayers(action) {
    const selected = (state.selectedObjIds || []).map(id => state.objects[id]).filter(obj => obj && canModifyObject(obj));
    if (!selected.length) return;
    const objs = selected.filter(obj => !obj.tpl).sort(compareStack);
    if (!objs.length) {
      flashToast('範本固定在最下層，無法調整圖層');
      return;
    }
    const ids = new Set(objs.map(obj => obj.id));
    const before = new Map(objs.map(obj => [obj.id, JSON.parse(JSON.stringify(obj))]));
    const stack = () => Object.values(state.objects).filter(obj => obj && !obj.tpl).sort(compareStack);
    const z = obj => stackKey(obj).z;
    const overlaps = (a, b) => {
      const p = getObjBounds(a), q = getObjBounds(b);
      return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
    };

    const up = action === 'front' || action === 'forward';
    if (action === 'front' || action === 'back') {
      const others = stack().filter(obj => !ids.has(obj.id));
      const edge = others[up ? others.length - 1 : 0];
      const moved = edge && objs.some(obj => (up ? compareStack(obj, edge) < 0 : compareStack(obj, edge) > 0));
      if (moved) objs.forEach((obj, index) => { obj.z = up ? z(edge) + 1 + index : z(edge) - objs.length + index; });
    } else {
      for (const obj of up ? [...objs].reverse() : objs) {
        const list = stack(), at = list.indexOf(obj), step = up ? 1 : -1;
        let target = at + step;
        while (list[target] && (ids.has(list[target].id) || !overlaps(obj, list[target]))) target += step;
        if (!list[target]) continue;
        const beyond = list[target + step];
        const middle = beyond ? (z(list[target]) + z(beyond)) / 2 : z(list[target]) + step;
        obj.z = middle === z(list[target]) ? middle + step * 0.001 : middle;
      }
    }

    const changed = objs.filter(obj => obj.z !== before.get(obj.id).z);
    if (!changed.length) {
      flashToast(up ? '已經在最上層' : '已經在最下層');
      return;
    }
    changed.forEach(obj => {
      renderObject(obj);
      pushObjectUpdate(obj, before.get(obj.id));
    });
    pushHistoryAction({ type: 'update', before: changed.map(obj => before.get(obj.id)), after: JSON.parse(JSON.stringify(changed)) });

    flashToast('已調整圖層順序');
    updateSelectionActionBar();
  }

  // 多物件對齊 (Item 9)
  function alignSelectedObjects(alignType) {
    const selectedObjs = (state.selectedObjIds || [])
      .map(id => state.objects[id])
      .filter(o => o && canModifyObject(o));

    if (selectedObjs.length < 2) {
      flashToast('請至少框選 2 個物件以進行對齊');
      return;
    }

    const boxes = selectedObjs.map(o => ({ obj: o, ...getObjBounds(o) }));
    const beforeList = boxes.map(b => JSON.parse(JSON.stringify(b.obj)));
    const minX = Math.min(...boxes.map(b => b.x));
    const maxX = Math.max(...boxes.map(b => b.x + b.width));
    const minY = Math.min(...boxes.map(b => b.y));
    const maxY = Math.max(...boxes.map(b => b.y + b.height));

    boxes.forEach(b => {
      let targetX = b.x;
      let targetY = b.y;
      if (alignType === 'left') targetX = minX;
      else if (alignType === 'center') targetX = minX + (maxX - minX) / 2 - b.width / 2;
      else if (alignType === 'right') targetX = maxX - b.width;
      else if (alignType === 'top') targetY = minY;
      else if (alignType === 'middle') targetY = minY + (maxY - minY) / 2 - b.height / 2;
      else if (alignType === 'bottom') targetY = maxY - b.height;

      setObjPos(b.obj, targetX, targetY);
      pushObjectUpdate(b.obj, beforeList.find(item => item.id === b.obj.id));
    });

    const afterList = boxes.map(b => JSON.parse(JSON.stringify(b.obj)));
    pushHistoryAction({ type: 'update', before: beforeList, after: afterList });

    updateSelectionActionBar();
    flashToast('已完成物件對齊');
  }

  // 多物件平均分配間距 (Item 9)
  function distributeSelectedObjects(direction) {
    const selectedObjs = (state.selectedObjIds || [])
      .map(id => state.objects[id])
      .filter(o => o && canModifyObject(o));

    if (selectedObjs.length < 3) {
      flashToast('平均分配間距需要至少框選 3 個物件');
      return;
    }

    const boxes = selectedObjs.map(o => ({ obj: o, ...getObjBounds(o) }));
    const beforeList = boxes.map(b => JSON.parse(JSON.stringify(b.obj)));

    if (direction === 'h') {
      boxes.sort((a, b) => a.x - b.x);
      const first = boxes[0];
      const last = boxes[boxes.length - 1];
      const totalSpan = (last.x + last.width) - first.x;
      const totalWidths = boxes.reduce((acc, b) => acc + b.width, 0);
      const totalGap = totalSpan - totalWidths;
      const gap = totalGap / (boxes.length - 1);

      let curX = first.x + first.width + gap;
      for (let i = 1; i < boxes.length - 1; i++) {
        setObjPos(boxes[i].obj, curX, boxes[i].y);
        pushObjectUpdate(boxes[i].obj, beforeList.find(item => item.id === boxes[i].obj.id));
        curX += boxes[i].width + gap;
      }
      flashToast('已完成水平均分間距');
    } else {
      boxes.sort((a, b) => a.y - b.y);
      const first = boxes[0];
      const last = boxes[boxes.length - 1];
      const totalSpan = (last.y + last.height) - first.y;
      const totalHeights = boxes.reduce((acc, b) => acc + b.height, 0);
      const totalGap = totalSpan - totalHeights;
      const gap = totalGap / (boxes.length - 1);

      let curY = first.y + first.height + gap;
      for (let i = 1; i < boxes.length - 1; i++) {
        setObjPos(boxes[i].obj, boxes[i].x, curY);
        pushObjectUpdate(boxes[i].obj, beforeList.find(item => item.id === boxes[i].obj.id));
        curY += boxes[i].height + gap;
      }
      flashToast('已完成垂直均分間距');
    }

    const afterList = boxes.map(b => JSON.parse(JSON.stringify(b.obj)));
    pushHistoryAction({ type: 'update', before: beforeList, after: afterList });

    updateSelectionActionBar();
  }

  // ===== 繪圖與手勢交互 (畫布事件，支援行動裝置雙指縮放與平移) =====
  let isPinching = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let pinchLastMid = { x: 0, y: 0 };

  let palmHintShown = false;
  function getTouchDistAndMid(t0, t1) {
    const dx = t1.clientX - t0.clientX;
    const dy = t1.clientY - t0.clientY;
    return {
      dist: Math.hypot(dx, dy) || 1,
      midX: (t0.clientX + t1.clientX) / 2,
      midY: (t0.clientY + t1.clientY) / 2
    };
  }

  // ===== 防手掌誤觸 =====
  // 偵測到觸控筆後 60 秒內，手指與手掌不會畫線；下筆時也不會被誤判成兩指縮放
  const PEN_ONLY_MS = 60000;
  const STROKE_TOOLS = ['pen', 'highlighter', 'rect', 'circle', 'line', 'arrow', 'eraser'];
  const isPalmTouch = (e) => e.pointerType === 'touch' && STROKE_TOOLS.includes(state.currentTool) && (penDown || Date.now() - lastPenAt < PEN_ONLY_MS);
  const notePen = (e) => {
    if (e.pointerType !== 'pen') return;
    lastPenAt = Date.now();
    if (e.type === 'pointerdown') penDown = true;
    else if (e.type === 'pointerup' || e.type === 'pointercancel') penDown = false;
  };
  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(type => window.addEventListener(type, notePen, true));

  function cancelActiveDrawing() {
    const drawing = state.activeDrawing;
    if (!drawing) return;
    state.activeDrawing = null;
    activePointerId = null;
    delete state.objects[drawing.id];
    removeObjectDOM(drawing.id);
    clearTimeout(liveTimer);
    liveTimer = null;
    if (liveSegmentIndex > 0 && liveRef) liveRef.child(liveStrokeKey).remove().catch(() => {});
    liveSentCount = liveSegmentIndex = 0;
  }

  els.canvasViewport.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length >= 2) {
      e.preventDefault();
      if (penDown || Date.now() - lastPenAt < 1000) return; // 正在用筆書寫，其他接觸點是手掌
      isPinching = true;
      state.isPanning = false;
      state.isMarqueeSelecting = false;
      if (els.selectionMarquee) els.selectionMarquee.style.display = 'none';

      // 若第一指剛觸碰瞬間觸發了未完成的短筆劃，取消該誤觸筆劃
      if (state.activeDrawing) {
        const pts = state.activeDrawing.points;
        if (!pts || pts.length <= 6) cancelActiveDrawing();
        else finishActiveDrawing();
      }

      const info = getTouchDistAndMid(e.touches[0], e.touches[1]);
      pinchStartDist = info.dist;
      pinchStartZoom = state.view.zoom;
      pinchLastMid = { x: info.midX, y: info.midY };
    }
  }, { passive: false });

  els.canvasViewport.addEventListener('touchmove', (e) => {
    if (isPinching && e.touches && e.touches.length >= 2) {
      e.preventDefault();
      const info = getTouchDistAndMid(e.touches[0], e.touches[1]);
      const dx = info.midX - pinchLastMid.x;
      const dy = info.midY - pinchLastMid.y;
      state.view.x += dx;
      state.view.y += dy;
      pinchLastMid = { x: info.midX, y: info.midY };

      const targetZoom = pinchStartZoom * (info.dist / pinchStartDist);
      zoomAt(targetZoom, info.midX, info.midY);
    }
  }, { passive: false });

  window.addEventListener('touchend', (e) => {
    if (isPinching && (!e.touches || e.touches.length === 0)) {
      setTimeout(() => { isPinching = false; }, 60);
    }
  });
  window.addEventListener('touchcancel', () => {
    isPinching = false;
  });

  els.canvasViewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') isPinching = false;
    if (isPinching) return;
    if (isPalmTouch(e)) {
      if (!palmHintShown) {
        palmHintShown = true;
        flashToast('✍️ 使用觸控筆時，手指不會畫線；可用兩指移動或縮放畫面');
      }
      return;
    }
    // 手掌先碰到螢幕、筆才落下：取消手掌畫出的痕跡，改以筆為準
    if (state.activeDrawing) {
      if (e.pointerType === 'touch' && !e.isPrimary) return;
      if (e.pointerType === 'pen' && activePointerType === 'touch') cancelActiveDrawing();
      else finishActiveDrawing(); // 上一筆在視窗外放開，先把它收尾
    }
    activePointerId = e.pointerId;
    activePointerType = e.pointerType;
    // 抓手平移模式 (空白鍵、中鍵或手掌工具)
    if (state.currentTool === 'hand' || e.button === 1 || isSpacePressed) {
      state.isPanning = true;
      state.panStart = { x: e.clientX - state.view.x, y: e.clientY - state.view.y };
      els.canvasViewport.classList.remove('cursor-grab');
      els.canvasViewport.classList.add('cursor-grabbing');
      return;
    }

    // 檢查學生編輯權限
    if (state.currentTool !== 'select' && !isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前設定白板為唯讀狀態');
      return;
    }

    const pos = screenToWorld(e.clientX, e.clientY);
    const objId = 'obj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

    // 1. 手繪畫筆 (Pen)
    if (state.currentTool === 'pen' || state.currentTool === 'highlighter') {
      const isHighlighter = state.currentTool === 'highlighter';
      liveSentCount = liveSegmentIndex = 0;
      state.activeDrawing = {
        id: objId,
        type: 'pen',
        author: myName,
        authorId: myClientId,
        color: isHighlighter ? state.highlighterColor : state.currentColor,
        strokeWidth: isHighlighter ? ({ 2: 12, 4: 20, 8: 32 }[state.currentStrokeWidth] || 20) : state.currentStrokeWidth,
        ...(isHighlighter ? { highlighter: true } : {}),
        d: `M ${pos.x.toFixed(1)} ${pos.y.toFixed(1)}`,
        points: [pos]
      };
      stackOnTop(state.activeDrawing);
      state.objects[objId] = state.activeDrawing;
      renderSvgElement(state.activeDrawing);
    }
    // 2. 矩形 (Rect)
    else if (state.currentTool === 'rect') {
      state.activeDrawing = {
        id: objId,
        type: 'rect',
        author: myName,
        authorId: myClientId,
        color: state.currentColor,
        strokeWidth: state.currentStrokeWidth,
        x: pos.x,
        y: pos.y,
        width: 1,
        height: 1,
        startX: pos.x,
        startY: pos.y
      };
      stackOnTop(state.activeDrawing);
      state.objects[objId] = state.activeDrawing;
      renderSvgElement(state.activeDrawing);
    }
    // 3. 圓形 (Circle)
    else if (state.currentTool === 'circle') {
      state.activeDrawing = {
        id: objId,
        type: 'circle',
        author: myName,
        authorId: myClientId,
        color: state.currentColor,
        strokeWidth: state.currentStrokeWidth,
        cx: pos.x,
        cy: pos.y,
        rx: 1,
        ry: 1,
        startX: pos.x,
        startY: pos.y
      };
      stackOnTop(state.activeDrawing);
      state.objects[objId] = state.activeDrawing;
      renderSvgElement(state.activeDrawing);
    }
    // 4. 箭頭與直線 (Arrow / Line)
    else if (state.currentTool === 'arrow' || state.currentTool === 'line') {
      state.activeDrawing = {
        id: objId,
        type: state.currentTool,
        author: myName,
        authorId: myClientId,
        color: state.currentColor,
        strokeWidth: state.currentStrokeWidth,
        x1: pos.x,
        y1: pos.y,
        x2: pos.x,
        y2: pos.y
      };
      stackOnTop(state.activeDrawing);
      state.objects[objId] = state.activeDrawing;
      renderSvgElement(state.activeDrawing);
    }
    // 5. 便利貼 (Sticky Note) - 點選直接插入
    else if (state.currentTool === 'sticky') {
      createStickyNote(pos.x, pos.y, '雙擊編輯文字...');
      setTool('select');
    }
    // 5b. 橡皮擦 (Eraser) - 點選或滑過即擦除物件 (含便利貼)
    else if (state.currentTool === 'eraser') {
      state.isErasing = true;
      eraseAtPoint(e.clientX, e.clientY);
    }
    // 6. 選取模式：拖曳框選多個物件 (Marquee Drag Selection) 或點擊空白處取消選取
    else if (state.currentTool === 'select') {
      const isCanvasBackground = (
        e.target === els.canvasViewport ||
        e.target === els.canvasWorld ||
        e.target === els.svgLayer ||
        e.target === els.htmlLayer
      );

      if (isCanvasBackground) {
        state.isMarqueeSelecting = true;
        state.marqueeStart = screenToWorld(e.clientX, e.clientY);
        if (!e.shiftKey && !e.ctrlKey) {
          deselectAll();
        }

        function onMarqueeMove(me) {
          if (!state.isMarqueeSelecting) return;
          const cur = screenToWorld(me.clientX, me.clientY);
          const minX = Math.min(state.marqueeStart.x, cur.x);
          const minY = Math.min(state.marqueeStart.y, cur.y);
          const w = Math.abs(cur.x - state.marqueeStart.x);
          const h = Math.abs(cur.y - state.marqueeStart.y);

          if (els.selectionMarquee) {
            els.selectionMarquee.style.left = minX + 'px';
            els.selectionMarquee.style.top = minY + 'px';
            els.selectionMarquee.style.width = w + 'px';
            els.selectionMarquee.style.height = h + 'px';
            els.selectionMarquee.style.display = 'block';
          }

          const box = { x: minX, y: minY, w, h };
          const newSelected = [];
          Object.values(state.objects).forEach(obj => {
            if (obj.tpl) return; // 框選只選書寫內容，範本用點選
            const ob = getObjBounds(obj);
            if (intersectRect(box, ob)) {
              newSelected.push(obj.id);
            }
          });
          state.selectedObjIds = newSelected;
          updateSelectionVisuals();
        }

        function onMarqueeUp() {
          state.isMarqueeSelecting = false;
          if (els.selectionMarquee) {
            els.selectionMarquee.style.display = 'none';
          }
          window.removeEventListener('pointermove', onMarqueeMove);
          window.removeEventListener('pointerup', onMarqueeUp);
          updateSelectionVisuals();
          updateSelectionActionBar();
        }

        window.addEventListener('pointermove', onMarqueeMove);
        window.addEventListener('pointerup', onMarqueeUp);
      }
    }
  });

  // 文字工具在 click 時建立輸入框，平板才能順利跳出鍵盤
  els.canvasViewport.addEventListener('click', (e) => {
    if (state.currentTool !== 'text' || isPinching || isSpacePressed) return;
    if (!isStudentAllowedToEdit()) return;
    const pos = screenToWorld(e.clientX, e.clientY);
    setTool('select');
    createTextObject(pos.x, pos.y);
  });

  window.addEventListener('pointermove', (e) => {
    if (isPinching) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    if (state.isPanning) {
      state.view.x = e.clientX - state.panStart.x;
      state.view.y = e.clientY - state.panStart.y;
      updateWorldTransform();
      return;
    }

    if (state.isErasing && state.currentTool === 'eraser') {
      eraseAtPoint(e.clientX, e.clientY);
      return;
    }

    if (!state.activeDrawing) return;
    const pos = screenToWorld(e.clientX, e.clientY);
    const d = state.activeDrawing;

    if (d.type === 'pen') {
      // 取回瀏覽器合併掉的中間點，快速書寫時線條比較圓滑
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const minDistance = 0.75 / (state.view.zoom || 1);
      let changed = false;
      (events.length ? events : [e]).forEach(ev => {
        const point = screenToWorld(ev.clientX, ev.clientY);
        const lastPoint = d.points[d.points.length - 1];
        if (lastPoint && Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y) < minDistance) return;
        d.points.push(point);
        d.d += ` L ${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
        changed = true;
      });
      if (!changed) return;
      renderSvgElement(d);
      queueLiveStroke();
    } else if (d.type === 'rect') {
      d.x = Math.min(d.startX, pos.x);
      d.y = Math.min(d.startY, pos.y);
      d.width = Math.abs(pos.x - d.startX);
      d.height = Math.abs(pos.y - d.startY);
      renderSvgElement(d);
    } else if (d.type === 'circle') {
      d.cx = (d.startX + pos.x) / 2;
      d.cy = (d.startY + pos.y) / 2;
      d.rx = Math.abs(pos.x - d.startX) / 2;
      d.ry = Math.abs(pos.y - d.startY) / 2;
      renderSvgElement(d);
    } else if (d.type === 'arrow' || d.type === 'line') {
      d.x2 = pos.x;
      d.y2 = pos.y;
      if (d.type === 'line' && e.shiftKey) {
        // 按住 Shift 畫水平、垂直或 45 度線
        const length = Math.hypot(pos.x - d.x1, pos.y - d.y1);
        const angle = Math.round(Math.atan2(pos.y - d.y1, pos.x - d.x1) / (Math.PI / 4)) * (Math.PI / 4);
        d.x2 = d.x1 + length * Math.cos(angle);
        d.y2 = d.y1 + length * Math.sin(angle);
      }
      renderSvgElement(d);
    }
  });

  // 空白鍵平移畫布全域狀態 (Item 4)
  let isSpacePressed = false;

  function endPointer(event) {
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    activePointerId = null;
    if (state.isErasing) {
      state.isErasing = false;
    }
    if (state.isPanning) {
      state.isPanning = false;
      els.canvasViewport.classList.remove('cursor-grabbing');
      if (isSpacePressed || state.currentTool === 'hand') {
        els.canvasViewport.classList.add('cursor-grab');
      }
    }
    if (!state.activeDrawing) return;
    if (event.type === 'pointercancel') {
      // 系統中斷觸控時，已寫了一段的筆跡保留，其餘取消
      if (state.activeDrawing.type === 'pen' && state.activeDrawing.points.length > 6) finishActiveDrawing();
      else cancelActiveDrawing();
      return;
    }
    const d = state.activeDrawing;
    if (d.type === 'pen' && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      const finalPoint = screenToWorld(event.clientX, event.clientY);
      const lastPoint = d.points[d.points.length - 1];
      if (!lastPoint || Math.hypot(finalPoint.x - lastPoint.x, finalPoint.y - lastPoint.y) > 0.01) d.points.push(finalPoint);
    }
    finishActiveDrawing();
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);

  function finishActiveDrawing() {
    const obj = state.activeDrawing;
    if (!obj) return;
    if (obj.type !== 'pen') {
      const size = obj.type === 'rect' ? Math.hypot(obj.width, obj.height)
        : obj.type === 'circle' ? Math.hypot(obj.rx, obj.ry) * 2
        : Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
      if (size * (state.view.zoom || 1) < 5) { cancelActiveDrawing(); return; } // 只點一下，不留下看不見的小物件
      delete obj.startX;
      delete obj.startY;
      ['x', 'y', 'width', 'height', 'cx', 'cy', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2'].forEach(key => {
        if (typeof obj[key] === 'number') obj[key] = Math.round(obj[key] * 10) / 10;
      });
    } else {
      // 只存線條路徑，不再另存一份座標
      const pts = simplifyPoints(obj.points, strokeTolerance());
      if (pts.length === 1) pts.push(pts[0]);
      obj.d = pointsToSvgPath(pts);
      delete obj.points;
    }
    state.activeDrawing = null;
    activePointerId = null;
    clearTimeout(liveTimer);
    liveTimer = null;
    renderSvgElement(obj);
    if (liveSegmentIndex > 0 && roomRef && objectsRef) {
      // 正式筆跡寫入與預覽清除同時完成，同學端不會閃爍
      const pageKey = getPageKey();
      trackWrite(roomRef.update({ [`pages/${pageKey}/objects/${obj.id}`]: obj, [`live/${pageKey}/${liveStrokeKey}`]: null }));
    } else {
      pushObjectUpdate(obj);
    }
    liveSentCount = liveSegmentIndex = 0;
    pushHistoryAction({ type: 'create', objects: [JSON.parse(JSON.stringify(obj))] });
  }

  // 滾輪縮放 (平滑對準滑鼠游標)
  els.canvasViewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    zoomAt(state.view.zoom * zoomFactor, e.clientX, e.clientY);
  }, { passive: false });

  // 鍵盤空白鍵拖曳、Delete 刪除、Ctrl+Z/Y 還原重做監聽 (Item 1 & 4)
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

    // Ctrl+Z / Ctrl+Y 還原與重做 (Item 1)
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      redo();
      return;
    }

    // 複製選取的物件
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && state.selectedObjIds.length) {
      e.preventDefault();
      if (!e.repeat) duplicateSelectedObjects();
      return;
    }

    // 工具快捷鍵（與按鈕提示一致）
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
      const tool = { v: 'select', p: 'pen', m: 'highlighter', r: 'rect', o: 'circle', l: 'line', a: 'arrow', t: 'text', s: 'sticky', h: 'hand', e: 'eraser' }[e.key.toLowerCase()];
      const button = tool && els.floatingToolbar.querySelector(`.tool-btn[data-tool="${tool}"]`);
      if (button && !button.disabled && !state.activeDrawing) {
        e.preventDefault();
        setTool(tool);
        return;
      }
    }

    // 空白鍵按住準備拖曳 (Item 4)
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!isSpacePressed) {
        isSpacePressed = true;
        els.canvasViewport.classList.add('cursor-grab');
      }
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selectedObjIds && state.selectedObjIds.length > 0) {
        const toDelete = [...state.selectedObjIds];
        const deletedObjs = [];
        toDelete.forEach(id => {
          const obj = state.objects[id];
          if (obj && canModifyObject(obj)) {
            deletedObjs.push(JSON.parse(JSON.stringify(obj)));
            deleteObject(id);
          }
        });
        if (deletedObjs.length > 0) {
          pushHistoryAction({ type: 'delete', objects: deletedObjs });
        }
        deselectAll();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.key === ' ') {
      isSpacePressed = false;
      if (!state.isPanning) {
        els.canvasViewport.classList.remove('cursor-grab', 'cursor-grabbing');
        if (state.currentTool === 'select') els.canvasViewport.classList.add('cursor-select');
        else if (state.currentTool === 'hand') els.canvasViewport.classList.add('cursor-grab');
        else if (state.currentTool === 'eraser') els.canvasViewport.classList.add('cursor-eraser');
      }
    }
  });

  // ===== 剪貼簿整合 (Ctrl+V 支援圖片與文字便利貼) =====
  window.addEventListener('paste', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
    if (!isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前已關閉學生編輯權限');
      return;
    }

    const items = (e.clipboardData || e.originalEvent.clipboardData).items;
    let foundImage = false;

    // 當前視角中心點
    const rect = els.canvasViewport.getBoundingClientRect();
    const center = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      // 1. 剪貼簿是圖片 (自動前處理壓縮)
      if (item.type.indexOf('image') !== -1) {
        foundImage = true;
        const blob = item.getAsFile();
        compressWhiteboardImage(blob).then((compressedUrl) => {
          if (compressedUrl) {
            insertImageObject(compressedUrl, center.x - 150, center.y - 100);
          } else {
            flashToast('❌ 圖片轉換失敗，請使用支援的圖片格式。');
          }
        });
        break;
      }
    }

    // 2. 剪貼簿是純文字 -> 自動轉為黃色便利貼 (文字若有網址自動轉超連結)
    if (!foundImage) {
      const text = e.clipboardData.getData('text');
      if (text && text.trim()) {
        createStickyNote(center.x - 100, center.y - 70, text.trim());
      }
    }
  });

  function createStickyNote(x, y, text) {
    const objId = 'obj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const stickyObj = {
      id: objId,
      type: 'sticky',
      author: myName,
      authorId: myClientId,
      x: Math.round(x),
      y: Math.round(y),
      width: 210,
      height: 140,
      text: text,
      bg: '#fef08a'
    };
    stackOnTop(stickyObj);
    state.objects[objId] = stickyObj;
    renderStickyNoteDOM(stickyObj);
    pushObjectUpdate(stickyObj);
    pushHistoryAction({ type: 'create', objects: [JSON.parse(JSON.stringify(stickyObj))] });
  }

  // 前端自動壓縮白板貼圖 (防止未壓縮超大相片塞爆 Firebase 資料庫)
  function compressWhiteboardImage(fileOrBlob) {
    return new Promise((resolve) => {
      if (!fileOrBlob) return resolve(null);
      const reader = new FileReader();
      reader.onload = (event) => {
        const rawUrl = event.target.result;
        const img = new Image();
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          const maxWidth = 600;
          if (w > maxWidth) {
            h = Math.max(1, Math.round(h * maxWidth / w));
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          // 全面改用 WebP 格式（原生支援透明度且體積縮減 70%~85%，約 50KB~150KB）
          const finalUrl = canvas.toDataURL('image/webp', 0.82);
          resolve(finalUrl.startsWith('data:image/webp') ? finalUrl : null);
        };
        img.onerror = () => resolve(null);
        img.src = rawUrl;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(fileOrBlob);
    });
  }

  function insertImageObject(src, x, y, width, height, title) {
    const img = new Image();
    img.onload = () => {
      const w = width || Math.min(480, img.naturalWidth || 320);
      const h = height || (img.naturalHeight ? Math.round(w * (img.naturalHeight / img.naturalWidth)) : 220);
      const objId = 'obj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
      const imgObj = {
        id: objId,
        type: 'image',
        author: myName,
        authorId: myClientId,
        title: title || '貼圖',
        x: Math.round(x),
        y: Math.round(y),
        width: w,
        height: h,
        src: src
      };
      stackOnTop(imgObj);
      state.objects[objId] = imgObj;
      renderImageDOM(imgObj);
      pushObjectUpdate(imgObj);
      pushHistoryAction({ type: 'create', objects: [JSON.parse(JSON.stringify(imgObj))] });
    };
    img.src = src;
  }

  // 網址文字自動轉超連結
  function formatTextWithLinks(text) {
    const urlPattern = /(https?:\/\/[^\s]+)/g;
    const escaped = escapeHtml(text);
    return escaped.replace(urlPattern, (url) => {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    });
  }

  // ===== PDF 頁面解析與選取插入 (圖 2) =====
  // PDF 與 ZIP 工具只有匯入、匯出時才下載，開啟白板不必先等
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
  const EXTRA_TOOLS = {
    pdfjs: { src: CDN + 'pdf.js/3.11.174/pdf.min.js', get: () => window.pdfjsLib },
    jspdf: { src: CDN + 'jspdf/2.5.1/jspdf.umd.min.js', get: () => window.jspdf && window.jspdf.jsPDF },
    jszip: { src: CDN + 'jszip/3.10.1/jszip.min.js', get: () => window.JSZip }
  };
  const extraToolLoads = {};
  function loadExtraTool(name) {
    const tool = EXTRA_TOOLS[name];
    if (tool.get()) return Promise.resolve(tool.get());
    if (!extraToolLoads[name]) {
      extraToolLoads[name] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = tool.src;
        script.onload = () => {
          if (name === 'pdfjs' && window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN + 'pdf.js/3.11.174/pdf.worker.min.js';
          }
          if (tool.get()) resolve(tool.get());
          else script.onerror();
        };
        script.onerror = () => {
          script.remove();
          delete extraToolLoads[name]; // 失敗後可再按一次重試
          reject(new Error('工具下載失敗，請檢查網路後再試一次'));
        };
        document.head.appendChild(script);
      });
    }
    return extraToolLoads[name];
  }

  let currentPdfDoc = null;
  let selectedPdfPages = new Set();
  let pdfThumbnailRun = 0; // 目前這一次的縮圖產生工作

  let wasFullscreenBeforeFile = false;
  function trackFullscreenBeforeFile() {
    wasFullscreenBeforeFile = Boolean(document.fullscreenElement);
  }
  function tryRestoreFullscreen() {
    if (wasFullscreenBeforeFile && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  els.btnInsertPdf.onclick = () => {
    if (!isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前已關閉學生編輯權限');
      return;
    }
    trackFullscreenBeforeFile();
    loadExtraTool('pdfjs').catch(() => {}); // 選檔案時先在背景下載
    els.pdfFileInput.click();
  };

  els.pdfFileInput.onchange = async (e) => {
    tryRestoreFullscreen();
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    let pdfjsLib;
    try {
      if (!window.pdfjsLib) flashToast('⏳ 正在準備 PDF 工具...');
      pdfjsLib = await loadExtraTool('pdfjs');
    } catch (err) {
      flashToast('⚠️ PDF ' + err.message);
      els.pdfFileInput.value = '';
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      currentPdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      openPdfSelectModal();
    } catch (err) {
      console.error('Failed to parse PDF:', err);
      flashToast('❌ 解析 PDF 檔案失敗，請確認檔案格式是否正確。');
    }
  };

  async function openPdfSelectModal() {
    if (!currentPdfDoc) return;
    const numPages = currentPdfDoc.numPages;
    els.pdfTotalPages.textContent = numPages;
    els.pdfThumbnailGrid.innerHTML = '';
    els.pdfResolution.value = '600';
    els.pdfCustomWidth.value = '600';
    els.pdfCustomWidthWrap.hidden = true;
    els.pdfResolution.onchange = () => { els.pdfCustomWidthWrap.hidden = els.pdfResolution.value !== 'custom'; };
    selectedPdfPages.clear();

    // 預設全選
    for (let i = 1; i <= numPages; i++) selectedPdfPages.add(i);
    updatePdfSelectedCountBadge();

    els.pdfModal.classList.add('open');

    // 先排好所有頁面的卡片，再逐頁補上縮圖；載入期間也能勾選
    const cards = [];
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const card = document.createElement('div');
      card.className = 'pdf-page-card selected';
      card.dataset.page = pageNum;
      card.innerHTML = `
        <div class="page-index-badge">${pageNum}</div>
        <div class="page-check-badge">✓</div>
        <div class="page-thumb-status">載入中…</div>
      `;
      card.onclick = () => {
        if (selectedPdfPages.has(pageNum)) {
          selectedPdfPages.delete(pageNum);
          card.classList.remove('selected');
        } else {
          selectedPdfPages.add(pageNum);
          card.classList.add('selected');
        }
        updatePdfSelectedCountBadge();
      };
      els.pdfThumbnailGrid.appendChild(card);
      cards.push(card);
    }

    const doc = currentPdfDoc, run = ++pdfThumbnailRun;
    for (const card of cards) {
      if (run !== pdfThumbnailRun) return; // 已關閉或改選其他檔案
      const status = card.querySelector('.page-thumb-status');
      try {
        const page = await doc.getPage(Number(card.dataset.page));
        const viewport = page.getViewport({ scale: 340 / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.max(1, Math.round(viewport.height));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        // 部分裝置的瀏覽器直接顯示畫布時是空白的；和匯入相同，先轉成圖片再顯示
        const img = document.createElement('img');
        img.alt = `第 ${card.dataset.page} 頁縮圖`;
        img.draggable = false;
        img.src = canvas.toDataURL('image/jpeg', 0.8);
        status.replaceWith(img);
      } catch (err) {
        console.warn('PDF 縮圖產生失敗:', err);
        status.textContent = '無法預覽，仍可匯入';
      }
    }
  }

  function updatePdfSelectedCountBadge() {
    els.pdfSelectedBadge.textContent = `已選 ${selectedPdfPages.size} 頁`;
    els.pdfSelectAll.checked = (selectedPdfPages.size === (currentPdfDoc ? currentPdfDoc.numPages : 0));
  }

  els.pdfSelectAll.onchange = () => {
    const isChecked = els.pdfSelectAll.checked;
    const cards = els.pdfThumbnailGrid.querySelectorAll('.pdf-page-card');
    selectedPdfPages.clear();
    cards.forEach(card => {
      const pageNum = parseInt(card.dataset.page, 10);
      if (isChecked) {
        selectedPdfPages.add(pageNum);
        card.classList.add('selected');
      } else {
        card.classList.remove('selected');
      }
    });
    updatePdfSelectedCountBadge();
  };

  els.btnClosePdfModal.onclick = closePdfModal;
  els.btnCancelPdf.onclick = closePdfModal;

  function closePdfModal() {
    pdfThumbnailRun++;
    els.pdfThumbnailGrid.innerHTML = '';
    els.pdfModal.classList.remove('open');
    els.pdfFileInput.value = '';
    tryRestoreFullscreen();
  }

  // 確認插入選取的 PDF 頁面 (自動計算網格排版，絕不重疊)
  els.btnConfirmInsertPdf.onclick = async () => {
    if (!currentPdfDoc || selectedPdfPages.size === 0) {
      flashToast('⚠️ 請至少勾選一頁要插入的 PDF！');
      return;
    }
    const resolutionOptions = [500, 600, 800, 1000, 1200, 1920];
    const isCustom = els.pdfResolution.value === 'custom';
    const requestedWidth = Number(isCustom ? els.pdfCustomWidth.value : els.pdfResolution.value);
    if (!Number.isInteger(requestedWidth) || (isCustom ? requestedWidth < 100 || requestedWidth > 4096 : !resolutionOptions.includes(requestedWidth))) {
      flashToast('⚠️ 圖片寬度請輸入 100～4096 的整數像素。');
      return;
    }
    tryRestoreFullscreen();

    const imageWidth = requestedWidth;
    const pagesToInsert = Array.from(selectedPdfPages).sort((a, b) => a - b);
    closePdfModal();
    flashToast(`正在插入 ${pagesToInsert.length} 頁 PDF...`);

    // 計算視角中心或整齊起點
    const rect = els.canvasViewport.getBoundingClientRect();
    const center = screenToWorld(rect.left + 60, rect.top + 60);

    const cols = pagesToInsert.length <= 4 ? pagesToInsert.length : Math.ceil(Math.sqrt(pagesToInsert.length * 1.5));
    const cardWidth = 420;
    const gap = 35;

    for (let idx = 0; idx < pagesToInsert.length; idx++) {
      const pageNum = pagesToInsert[idx];
      const page = await currentPdfDoc.getPage(pageNum);
      const originalViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: imageWidth / originalViewport.width }); // 保持頁面比例並使用選定寬度

      const canvas = document.createElement('canvas');
      canvas.width = imageWidth;
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;

      const dataUrl = canvas.toDataURL('image/webp', 0.82);

      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cardHeight = Math.round(cardWidth * (viewport.height / viewport.width));

      const posX = center.x + col * (cardWidth + gap);
      const posY = center.y + row * (cardHeight + gap);

      insertImageObject(dataUrl, posX, posY, cardWidth, cardHeight, `PDF 第 ${pageNum} 頁`);
    }

    flashToast('✅ PDF 頁面已全部依序編排插入完成！');
  };

  // 插入本機圖片
  els.btnInsertImage.onclick = () => {
    if (!isStudentAllowedToEdit()) {
      flashToast(state.isIndividuallyLocked ? '🚫 您目前已被老師限制編輯白板' : '🔒 老師目前已關閉學生編輯權限');
      return;
    }
    trackFullscreenBeforeFile();
    els.imageFileInput.click();
  };

  els.imageFileInput.onchange = (e) => {
    tryRestoreFullscreen();
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const rect = els.canvasViewport.getBoundingClientRect();
    const center = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    compressWhiteboardImage(file).then((compressedUrl) => {
      if (compressedUrl) {
        insertImageObject(compressedUrl, center.x - 160, center.y - 110, 320, undefined, file.name);
      } else {
        flashToast('❌ 圖片轉換失敗，請使用支援的圖片格式。');
      }
    });
    els.imageFileInput.value = '';
  };

  // ===== 資料同步推播 =====
  function pushObjectUpdate(obj, before) {
    if (!objectsRef) return;
    const ref = objectsRef.child(obj.id);
    if (!before) {
      trackWrite(ref.set(obj));
      return;
    }
    const changes = {};
    const keys = new Set([...Object.keys(before), ...Object.keys(obj)]);
    keys.forEach(key => {
      if (before[key] !== obj[key] && JSON.stringify(before[key]) !== JSON.stringify(obj[key])) {
        changes[key] = obj[key] === undefined ? null : obj[key];
      }
    });
    if (legacyPointIds.has(obj.id)) {
      changes.points = null;
      legacyPointIds.delete(obj.id);
    }
    if (Object.keys(changes).length) {
      trackWrite(ref.update(changes));
    }
  }

  function deleteObject(id) {
    if (!objectsRef) {
      delete state.objects[id];
      removeObjectDOM(id);
      return;
    }
    trackWrite(objectsRef.child(id).remove());
  }

  // ===== 老師權限開關點擊事件 =====
  if (els.btnToggleStudentEdit) {
    els.btnToggleStudentEdit.onclick = () => {
      if (!isTeacherUser()) return;
      state.settings.studentCanEdit = !state.settings.studentCanEdit;
      applySettingsUI();
      if (roomRef) roomRef.child('settings').update({ studentCanEdit: state.settings.studentCanEdit });
    };
  }

  if (els.btnToggleMoveOthers) {
    els.btnToggleMoveOthers.onclick = () => {
      if (!isTeacherUser()) return;
      state.settings.canMoveOthers = !state.settings.canMoveOthers;
      applySettingsUI();
      if (roomRef) roomRef.child('settings').update({ canMoveOthers: state.settings.canMoveOthers });
    };
  }

  if (els.btnFollowMode) {
    els.btnFollowMode.onclick = () => {
      if (!isTeacherUser()) return;
      state.settings.followTeacher = !state.settings.followTeacher;
      applySettingsUI();
      if (roomRef) {
        const updatePayload = { followTeacher: state.settings.followTeacher };
        if (state.settings.followTeacher) {
          updatePayload.activeCanvasId = state.activeCanvasId;
          updatePayload.activePageId = state.activePageId;
        }
        roomRef.child('settings').update(updatePayload);
      }
      flashToast(state.settings.followTeacher ? '👥 已開啟全班跟隨模式（同學畫面將強制跟隨老師畫布與頁面）' : '🔓 已切換為同學自由瀏覽模式');
    };
  }

  if (els.btnSummonAll) {
    els.btnSummonAll.onclick = () => {
      if (!isTeacherUser()) return;
      if (roomRef) {
        roomRef.child('summon').set({
          canvasId: state.activeCanvasId,
          pageId: state.activePageId,
          ts: firebase.database.ServerValue.TIMESTAMP
        });
        flashToast('📢 已發送廣播，正在將全班召集至當前頁面！');
      }
    };
  }

  // 作者姓名標籤開關
  if (els.btnToggleAuthorBadge) {
    els.btnToggleAuthorBadge.onclick = () => {
      state.showAuthorBadge = !state.showAuthorBadge;
      applySettingsUI();
      if (isTeacherUser() && roomRef) {
        roomRef.child('settings').update({ showAuthorBadge: state.showAuthorBadge });
      }
    };
  }

  // ===== 選取操作與圖層、對齊按鈕綁定 (Item 5 & Item 9) =====
  if (els.btnLayerFront) els.btnLayerFront.onclick = () => reorderSelectedLayers('front');
  if (els.btnLayerForward) els.btnLayerForward.onclick = () => reorderSelectedLayers('forward');
  if (els.btnLayerBackward) els.btnLayerBackward.onclick = () => reorderSelectedLayers('backward');
  if (els.btnLayerBack) els.btnLayerBack.onclick = () => reorderSelectedLayers('back');

  if (els.btnAlignLeft) els.btnAlignLeft.onclick = () => alignSelectedObjects('left');
  if (els.btnAlignCenter) els.btnAlignCenter.onclick = () => alignSelectedObjects('center');
  if (els.btnAlignRight) els.btnAlignRight.onclick = () => alignSelectedObjects('right');
  if (els.btnAlignTop) els.btnAlignTop.onclick = () => alignSelectedObjects('top');
  if (els.btnAlignMiddle) els.btnAlignMiddle.onclick = () => alignSelectedObjects('middle');
  if (els.btnAlignBottom) els.btnAlignBottom.onclick = () => alignSelectedObjects('bottom');

  if (els.btnDistributeH) els.btnDistributeH.onclick = () => distributeSelectedObjects('h');
  if (els.btnDistributeV) els.btnDistributeV.onclick = () => distributeSelectedObjects('v');

  els.btnActionCopy.onclick = duplicateSelectedObjects;
  if (els.btnActionDelete) {
    els.btnActionDelete.onclick = () => {
      if (!state.selectedObjIds || state.selectedObjIds.length === 0) return;
      const toDelete = [...state.selectedObjIds];
      const deletedObjs = [];
      toDelete.forEach(id => {
        const obj = state.objects[id];
        if (obj && canModifyObject(obj)) {
          deletedObjs.push(JSON.parse(JSON.stringify(obj)));
          deleteObject(id);
        }
      });
      if (deletedObjs.length > 0) {
        pushHistoryAction({ type: 'delete', objects: deletedObjs });
      }
      deselectAll();
      flashToast('🗑️ 已刪除選取物件');
    };
  }

  // 學生增減畫布與分頁權限按鈕 (Item 7, 如圖 6)
  if (els.btnToggleStudentPages) {
    els.btnToggleStudentPages.onclick = () => {
      if (!isTeacherUser()) return;
      state.settings.studentCanManagePages = !state.settings.studentCanManagePages;
      applySettingsUI();
      renderCanvasSelector();
      renderPagesTabs();
      if (roomRef) roomRef.child('settings').update({ studentCanManagePages: state.settings.studentCanManagePages });
    };
  }

  // 還原與重做按鈕點擊綁定 (Item 1)
  if (els.btnUndo) els.btnUndo.onclick = undo;
  if (els.btnRedo) els.btnRedo.onclick = redo;

  // 學生個別鎖定彈窗事件綁定 (Item 8)
  if (els.btnCloseStudentLockModal) els.btnCloseStudentLockModal.onclick = closeStudentLockModal;
  if (els.btnCancelStudentLockModal) els.btnCancelStudentLockModal.onclick = closeStudentLockModal;
  document.querySelectorAll('.btn-lock-time').forEach(btn => {
    btn.onclick = () => {
      if (!isTeacherUser() || !currentLockTarget) return;
      const durSec = parseInt(btn.dataset.duration, 10);
      const until = durSec === -1 ? -1 : Date.now() + durSec * 1000;
      const target = currentLockTarget, updates = {};
      // 同名而合併顯示的裝置一起鎖定；沒有代號時才以姓名記錄
      (target.uids.length ? target.uids : ['']).forEach(uid => {
        updates[lockKey(uid || target.name)] = { name: target.name, uid, until, lockedAt: Date.now() };
      });
      state.lockedStudents = { ...state.lockedStudents, ...updates };
      const done = () => {
        flashToast(`🔒 已鎖定 ${target.name} 的編輯權限 (${btn.textContent.trim()})`);
        closeStudentLockModal();
        renderParticipantsList();
      };
      if (!roomRef) { done(); return; }
      roomRef.child('lockedStudents').update(updates).then(done).catch(err => {
        console.error(err);
        flashToast('❌ 鎖定失敗，請檢查網路，或重新登入管理後台後再試');
        closeStudentLockModal();
      });
    };
  });
  if (els.btnUnlockStudentDirect) {
    els.btnUnlockStudentDirect.onclick = () => {
      if (!isTeacherUser() || !currentLockTarget) return;
      unlockStudent(currentLockTarget);
      closeStudentLockModal();
    };
  }

  // 新增畫布 (全螢幕友好，避免原生 prompt 中斷全螢幕)
  els.btnAddCanvas.onclick = () => {
    if (!canManagePages()) {
      flashToast('⚠️ 老師未開放學生增減畫布與頁數');
      return;
    }
    const defaultName = `畫布 ${Object.keys(state.canvases).length + 1}`;
    showWhiteboardPrompt('➕ 新增畫布', '請輸入新畫布名稱：', defaultName, (name) => {
      if (!name || !name.trim()) return;
      const newId = 'canvas_' + Date.now().toString(36);
      state.canvases[newId] = { id: newId, name: name.trim(), pages: ['page_1'] };
      renderCanvasSelector();
      if (roomRef) roomRef.child('canvases').set(state.canvases);
      switchCanvasAndPage(newId, 'page_1', true);
      flashToast(`✅ 已新增畫布「${name.trim()}」`);
    });
  };

  // 重新命名目前畫布 (全螢幕友好)
  if (els.btnRenameCanvas) {
    els.btnRenameCanvas.onclick = () => {
      if (!canManagePages()) {
        flashToast('⚠️ 老師未開放學生修改畫布名稱');
        return;
      }
      const cur = state.canvases[state.activeCanvasId];
      const curName = (cur && cur.name) || state.activeCanvasId;
      showWhiteboardPrompt('✏️ 重新命名畫布', '請輸入新的畫布名稱：', curName, (newName) => {
        if (!newName || !newName.trim()) return;
        const trimmed = newName.trim();
        if (cur) {
          cur.name = trimmed;
          state.canvases[state.activeCanvasId] = cur;
          renderCanvasSelector();
          if (roomRef) {
            roomRef.child('canvases').child(state.activeCanvasId).child('name').set(trimmed);
          }
          flashToast(`✅ 畫布名稱已更新為「${trimmed}」`);
        }
      });
    };
  }

  // 刪除目前畫布 (Item 2，全螢幕友好)
  if (els.btnDeleteCanvas) {
    els.btnDeleteCanvas.onclick = () => {
      if (!canManagePages()) {
        flashToast('⚠️ 老師未開放學生增減畫布與頁數');
        return;
      }
      if (!isStudentAllowedToEdit()) { flashToast('🔒 目前白板為唯讀狀態，無法刪除畫布'); return; }
      const canvasIds = Object.keys(state.canvases);
      if (canvasIds.length <= 1) {
        flashToast('至少需保留 1 個主畫布，無法刪除！');
        return;
      }
      const cur = state.canvases[state.activeCanvasId];
      const curName = (cur && cur.name) || state.activeCanvasId;
      showWhiteboardConfirm('🗑️ 刪除畫布', `確定要刪除畫布「${curName}」及其包含的所有分頁嗎？此操作無法還原。`, () => {
        // 清除資料庫中該畫布的所有頁面
        if (roomRef && cur && cur.pages) {
          cur.pages.forEach(pId => {
            roomRef.child('pages').child(`${state.activeCanvasId}_${pId}`).remove();
          });
        }

        delete state.canvases[state.activeCanvasId];
        const remainingIds = Object.keys(state.canvases);
        const nextCanvasId = remainingIds[0];
        const nextCanvas = state.canvases[nextCanvasId];
        const nextPageId = (nextCanvas && nextCanvas.pages && nextCanvas.pages[0]) || 'page_1';

        if (roomRef) roomRef.child('canvases').set(state.canvases);
        flashToast(`已刪除畫布「${curName}」`);
        switchCanvasAndPage(nextCanvasId, nextPageId, true);
      });
    };
  }

  // 下拉選單切換畫布
  els.canvasSelect.onchange = () => {
    const cId = els.canvasSelect.value;
    const cur = state.canvases[cId];
    const targetPage = (cur && cur.pages && cur.pages[0]) || 'page_1';
    switchCanvasAndPage(cId, targetPage, true);
  };

  // 新增頁面
  els.btnAddPage.onclick = () => {
    if (!canManagePages()) {
      flashToast('⚠️ 老師未開放學生增減畫布與頁數');
      return;
    }
    const cur = state.canvases[state.activeCanvasId] || { pages: ['page_1'] };
    // 用現有最大編號加 1，刪除中間頁面後才不會與留下的頁面重複
    const newPageId = 'page_' + (Math.max(0, ...cur.pages.map(id => parseInt(String(id).replace('page_', ''), 10) || 0)) + 1);
    cur.pages.push(newPageId);
    state.canvases[state.activeCanvasId] = cur;
    renderPagesTabs();
    if (roomRef) roomRef.child('canvases').set(state.canvases);
    switchCanvasAndPage(state.activeCanvasId, newPageId, true);
  };

  // 縮放按鈕
  els.btnZoomIn.onclick = () => zoomAt(state.view.zoom * 1.2);
  els.btnZoomOut.onclick = () => zoomAt(state.view.zoom * 0.8);
  els.btnZoomReset.onclick = zoomToFitAllObjects; // 如圖 4：讓畫布所有物件完全顯示在畫面中
  els.zoomVal.onclick = resetView;

  // 清空或結束白板 (全螢幕友好)
  els.btnTrashCanvas.onclick = clearCurrentPage;
  els.btnClearOrEnd.onclick = () => {
    if (!isTeacherUser()) return;
    showWhiteboardConfirm('💥 結束白板', '確定要結束並清空白板當前畫布所有頁面內容嗎？', () => {
      if (roomRef) {
        roomRef.child('pages').remove();
        flashToast('💥 白板內容已全部重設清空');
      }
    });
  };

  function clearCurrentPage() {
    if (!canManagePages()) {
      flashToast('🔒 目前設定為「僅老師管頁面」，學生無法清空白板');
      return;
    }
    if (!isTeacherUser() && !state.settings.studentCanEdit) {
      flashToast('🔒 目前白板為唯讀狀態，無法清空白板');
      return;
    }
    if (!isTeacherUser() && state.isIndividuallyLocked) {
      flashToast('🔒 您目前已被老師個別限制編輯白板');
      return;
    }
    showWhiteboardConfirm('🗑️ 清空當前頁面', pageTemplate ? '確定要清空當前頁面的所有內容嗎？範本會保留，可從「載入範本」移除。' : '確定要清空當前頁面的所有內容嗎？', () => {
      const templateIds = new Set(templateObjectList().map(obj => obj.id));
      if (objectsRef && !templateIds.size) objectsRef.remove();
      const updates = {};
      Object.keys(state.objects).filter(id => !templateIds.has(id)).forEach(id => {
        updates[id] = null;
        delete state.objects[id];
        removeObjectDOM(id);
      });
      if (objectsRef && templateIds.size && Object.keys(updates).length) trackWrite(objectsRef.update(updates));
      flashToast('🗑️ 當前頁面已清空');
    });
  }

  // 工具按鈕點選綁定
  els.floatingToolbar.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.onclick = () => setTool(btn.dataset.tool);
  });

  // 顏色選取盤快選
  els.colorCurrentDot.onclick = () => {
    const isVisible = els.colorPalette.style.display === 'grid';
    els.colorPalette.style.display = isVisible ? 'none' : 'grid';
  };

  els.colorPalette.querySelectorAll('.color-swatch').forEach(sw => {
    sw.onclick = () => {
      const color = sw.dataset.color;
      if (state.currentTool === 'highlighter') state.highlighterColor = color;
      else state.currentColor = color;
      els.colorCurrentDot.style.background = color;
      els.colorPalette.style.display = 'none';
    };
  });

  els.strokeSizeSelect.onchange = () => {
    state.currentStrokeWidth = parseInt(els.strokeSizeSelect.value, 10) || 4;
  };

  // 右側抽屜展開/收合
  els.btnToggleDrawer.onclick = () => {
    els.participantsDrawer.classList.toggle('open');
  };

  // 全螢幕切換與按鈕文字同步 (⛶ 全螢幕 <-> 🗗 恢復為視窗)
  els.btnFullscreen.onclick = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      wasFullscreenBeforeFile = false;
      document.exitFullscreen().catch(() => {});
    }
  };

  function updateWhiteboardFullscreenButtonUI() {
    if (!els.btnFullscreen) return;
    const isFs = Boolean(document.fullscreenElement);
    const span = els.btnFullscreen.querySelector('span');
    if (span) {
      span.textContent = isFs ? '🗗 恢復為視窗' : '⛶ 全螢幕';
    } else {
      els.btnFullscreen.textContent = isFs ? '🗗 恢復為視窗' : '⛶ 全螢幕';
    }
    if (isFs) {
      els.btnFullscreen.classList.add('is-fullscreen-active');
      els.btnFullscreen.title = '點擊結束全螢幕，恢復為一般視窗 (或按 Esc)';
    } else {
      els.btnFullscreen.classList.remove('is-fullscreen-active');
      els.btnFullscreen.title = '全螢幕切換';
    }
  }
  document.addEventListener('fullscreenchange', updateWhiteboardFullscreenButtonUI);
  document.addEventListener('webkitfullscreenchange', updateWhiteboardFullscreenButtonUI);

  // 當使用者在全螢幕模式下開啟本機檔案選取器返回時，若全螢幕被瀏覽器退出，點擊畫面可平滑恢復全螢幕
  window.addEventListener('focus', () => {
    if (wasFullscreenBeforeFile && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        const onNextClick = () => {
          if (wasFullscreenBeforeFile && !document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
          window.removeEventListener('click', onNextClick, true);
        };
        window.addEventListener('click', onNextClick, { capture: true, once: true });
      });
    }
  });

  // 使用說明彈窗事件 (圖 2)
  if (els.btnHelpGuide && els.guideModal) {
    els.btnHelpGuide.onclick = () => els.guideModal.classList.add('open');
  }
  if (els.btnCloseGuideModal && els.guideModal) {
    els.btnCloseGuideModal.onclick = () => els.guideModal.classList.remove('open');
  }
  if (els.btnConfirmGuide && els.guideModal) {
    els.btnConfirmGuide.onclick = () => els.guideModal.classList.remove('open');
  }

  // 關閉白板按鈕 (若存在時綁定)
  if (els.btnCloseWhiteboard) {
    els.btnCloseWhiteboard.onclick = () => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'CLOSE_WHITEBOARD' }, '*');
      } else {
        window.history.back();
      }
    };
  }

  // ===== 右下角縮放與白板小地圖導航 (Item 5, 如圖 4) =====
  let minimapExpanded = false;

  function toggleMinimap(force) {
    minimapExpanded = force !== undefined ? force : !minimapExpanded;
    if (els.minimapBody) {
      els.minimapBody.style.display = minimapExpanded ? 'block' : 'none';
    }
    if (els.btnToggleMinimap) {
      els.btnToggleMinimap.classList.toggle('expanded', minimapExpanded);
    }
    if (minimapExpanded) {
      renderMinimap();
    }
  }

  function renderMinimap() {
    if (!minimapExpanded || !els.minimapCanvas) return;
    const canvas = els.minimapCanvas;
    const ctx = canvas.getContext('2d');
    const cw = canvas.width;
    const ch = canvas.height;

    const themeBg = getComputedStyle(document.documentElement).getPropertyValue('--bg-card').trim() || '#f8fafc';
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = themeBg;
    ctx.fillRect(0, 0, cw, ch);

    const objs = Object.values(state.objects || {}).sort(compareStack);
    const vpRect = els.canvasViewport.getBoundingClientRect();
    const vpWorldTL = screenToWorld(vpRect.left, vpRect.top);
    const vpWorldBR = screenToWorld(vpRect.right, vpRect.bottom);

    let minX = vpWorldTL.x;
    let minY = vpWorldTL.y;
    let maxX = vpWorldBR.x;
    let maxY = vpWorldBR.y;

    if (pageTemplate) {
      minX = Math.min(minX, 0);
      minY = Math.min(minY, 0);
      maxX = Math.max(maxX, WhiteboardTemplates.width);
      maxY = Math.max(maxY, WhiteboardTemplates.height);
    }

    objs.forEach(o => {
      const b = getObjBounds(o);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.width > maxX) maxX = b.x + b.width;
      if (b.y + b.height > maxY) maxY = b.y + b.height;
    });

    const pad = 200;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;

    const spanW = Math.max(200, maxX - minX);
    const spanH = Math.max(150, maxY - minY);
    const scale = Math.min(cw / spanW, ch / spanH);

    const toMiniX = (wx) => (wx - minX) * scale;
    const toMiniY = (wy) => (wy - minY) * scale;

    if (pageTemplate) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.fillRect(toMiniX(0), toMiniY(0), WhiteboardTemplates.width * scale, WhiteboardTemplates.height * scale);
      ctx.strokeRect(toMiniX(0), toMiniY(0), WhiteboardTemplates.width * scale, WhiteboardTemplates.height * scale);
    }

    objs.forEach(o => {
      if (o.tpl) return;
      const b = getObjBounds(o);
      const mx = toMiniX(b.x);
      const my = toMiniY(b.y);
      const mw = Math.max(2, b.width * scale);
      const mh = Math.max(2, b.height * scale);

      if (o.type === 'sticky') {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(mx, my, mw, mh);
      } else if (o.type === 'image') {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(mx, my, mw, mh);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(mx, my, mw, mh);
      }
    });

    const vmx = toMiniX(vpWorldTL.x);
    const vmy = toMiniY(vpWorldTL.y);
    const vmw = (vpWorldBR.x - vpWorldTL.x) * scale;
    const vmh = (vpWorldBR.y - vpWorldTL.y) * scale;

    if (els.minimapViewportRect) {
      els.minimapViewportRect.style.left = Math.round(vmx) + 'px';
      els.minimapViewportRect.style.top = Math.round(vmy) + 'px';
      els.minimapViewportRect.style.width = Math.round(vmw) + 'px';
      els.minimapViewportRect.style.height = Math.round(vmh) + 'px';
    }

    canvas._miniTransform = { minX, minY, scale };
  }

  function navigateByMinimap(e) {
    const canvas = els.minimapCanvas;
    if (!canvas || !canvas._miniTransform) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { minX, minY, scale } = canvas._miniTransform;
    const targetWorldX = minX + mx / scale;
    const targetWorldY = minY + my / scale;

    const vpRect = els.canvasViewport.getBoundingClientRect();
    state.view.x = vpRect.width / 2 - targetWorldX * state.view.zoom;
    state.view.y = vpRect.height / 2 - targetWorldY * state.view.zoom;
    updateWorldTransform();
  }

  if (els.btnToggleMinimap) {
    els.btnToggleMinimap.onclick = () => toggleMinimap();
  }

  if (els.minimapBody) {
    els.minimapBody.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      navigateByMinimap(e);
      function onMiniMove(me) {
        navigateByMinimap(me);
      }
      function onMiniUp() {
        window.removeEventListener('pointermove', onMiniMove);
        window.removeEventListener('pointerup', onMiniUp);
      }
      window.addEventListener('pointermove', onMiniMove);
      window.addEventListener('pointerup', onMiniUp);
    });
  }

  // ===== 匯出與備份選單彈窗事件 (Item 6, 如圖 5) =====
  if (els.btnExport && els.exportModal) {
    els.btnExport.onclick = () => els.exportModal.classList.add('open');
  }
  if (els.btnCloseExportModal && els.exportModal) {
    els.btnCloseExportModal.onclick = () => els.exportModal.classList.remove('open');
  }
  if (els.btnCancelExportModal && els.exportModal) {
    els.btnCancelExportModal.onclick = () => els.exportModal.classList.remove('open');
  }
  if (els.exportModal) {
    els.exportModal.addEventListener('click', (e) => {
      if (e.target === els.exportModal) {
        els.exportModal.classList.remove('open');
      }
    });
  }

  if (els.btnExportPdf) els.btnExportPdf.onclick = exportCanvasToPdf;
  if (els.btnExportPng) els.btnExportPng.onclick = exportCurrentPageToPng;
  if (els.btnExportZip) els.btnExportZip.onclick = exportCanvasToZip;
  if (els.btnExportFullZip) els.btnExportFullZip.onclick = exportFullWhiteboardToZip;
  if (els.btnExportJson) els.btnExportJson.onclick = exportCanvasToJson;

  // ===== 白板雲端歷程檔案庫事件 =====
  if (els.btnCloudArchive) {
    els.btnCloudArchive.onclick = openWhiteboardArchiveModal;
  }
  if (els.btnOpenCloudArchiveFromExport) {
    els.btnOpenCloudArchiveFromExport.onclick = () => {
      if (els.exportModal) els.exportModal.classList.remove('open');
      openWhiteboardArchiveModal();
    };
  }
  if (els.btnCloseWbArchiveModal) {
    els.btnCloseWbArchiveModal.onclick = closeWhiteboardArchiveModal;
  }
  if (els.whiteboardArchiveModal) {
    els.whiteboardArchiveModal.addEventListener('click', (e) => {
      if (e.target === els.whiteboardArchiveModal) {
        closeWhiteboardArchiveModal();
      }
    });
  }
  if (els.btnSaveCurrentWbToCloud) {
    els.btnSaveCurrentWbToCloud.onclick = saveCurrentWhiteboardToCloud;
  }
  if (els.btnArchiveExportJson) {
    els.btnArchiveExportJson.onclick = exportCanvasToJson;
  }
  if (els.btnArchiveImportJson && els.jsonFileInput) {
    els.btnArchiveImportJson.onclick = () => els.jsonFileInput.click();
  }
  if (els.btnRefreshWbArchives) {
    els.btnRefreshWbArchives.onclick = () => {
      fetchWhiteboardArchives(true);
    };
  }
  if (els.wbArchiveSearchInput) {
    els.wbArchiveSearchInput.oninput = (e) => {
      archiveSearchQuery = e.target.value;
      renderWhiteboardArchiveList();
    };
  }

  // 載入模式選擇對話框事件
  if (els.btnConfirmLoadEdit) {
    els.btnConfirmLoadEdit.onclick = () => {
      if (pendingLoadArchiveId) {
        const id = pendingLoadArchiveId;
        closeArchiveLoadChoice();
        loadWhiteboardArchive(id, 'edit');
      }
    };
  }
  if (els.btnConfirmLoadReadonly) {
    els.btnConfirmLoadReadonly.onclick = () => {
      if (pendingLoadArchiveId) {
        const id = pendingLoadArchiveId;
        closeArchiveLoadChoice();
        loadWhiteboardArchive(id, 'readonly');
      }
    };
  }
  if (els.btnCancelLoadChoice) els.btnCancelLoadChoice.onclick = closeArchiveLoadChoice;
  if (els.btnCloseWbLoadChoiceModal) els.btnCloseWbLoadChoiceModal.onclick = closeArchiveLoadChoice;
  if (els.wbArchiveLoadChoiceModal) {
    els.wbArchiveLoadChoiceModal.addEventListener('click', (e) => {
      if (e.target === els.wbArchiveLoadChoiceModal) {
        closeArchiveLoadChoice();
      }
    });
  }

  if (els.btnImportJson && els.jsonFileInput) {
    els.btnImportJson.onclick = () => { if (isTeacherUser()) els.jsonFileInput.click(); };
    els.jsonFileInput.onchange = async (e) => {
      if (!isTeacherUser()) return;
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        flashToast('正在讀取備份檔案...');
        let jsonStr = '';
        if (file.name.endsWith('.zip')) {
          const JSZip = await loadExtraTool('jszip');
          const zip = await JSZip.loadAsync(file);
          const dataFile = zip.file('whiteboard_data.json');
          if (!dataFile) throw new Error('ZIP 壓縮檔中未找到 whiteboard_data.json');
          jsonStr = await dataFile.async('text');
        } else {
          jsonStr = await file.text();
        }

        const data = JSON.parse(jsonStr);
        if (!data || !data.pages) throw new Error('無效的白板備份資料');

        if (data.scope === 'full-whiteboard') {
          if (!data.canvases || typeof data.canvases !== 'object' || Array.isArray(data.canvases) || !Object.keys(data.canvases).length || typeof data.pages !== 'object' || Array.isArray(data.pages)) throw new Error('完整白板備份格式不正確');
          els.jsonFileInput.value = '';
          showWhiteboardConfirm('📁 匯入完整白板', '這會取代目前白板的所有畫布與頁面。確定要繼續嗎？', async () => {
            try {
              if (!roomRef) throw new Error('資料庫未連線');
              await roomRef.update({ canvases: data.canvases, pages: data.pages });
              state.canvases = data.canvases;
              const targetCanvas = state.canvases[data.activeCanvasId] ? data.activeCanvasId : Object.keys(state.canvases)[0];
              const pageIds = state.canvases[targetCanvas].pages || ['page_1'];
              const targetPage = pageIds.includes(data.activePageId) ? data.activePageId : pageIds[0];
              switchCanvasAndPage(targetCanvas, targetPage, true);
              if (els.exportModal) els.exportModal.classList.remove('open');
              flashToast('✅ 完整白板備份已匯入！');
            } catch (error) { flashToast('❌ 匯入失敗：' + error.message); }
          });
          return;
        }
        const canvasName = (data.canvas && data.canvas.name) || '備份畫布';
        showWhiteboardConfirm('📁 匯入備份', `確定要匯入備份「${canvasName}」嗎？這將會更新目前畫布內容。`, () => {
          if (roomRef) {
            Object.keys(data.pages).forEach(pId => {
              const key = `${state.activeCanvasId}_${pId}`;
              roomRef.child('pages').child(key).set(data.pages[pId]);
            });
            if (data.canvas && data.canvas.pages) {
              const cur = state.canvases[state.activeCanvasId] || { id: state.activeCanvasId };
              cur.pages = data.canvas.pages;
              state.canvases[state.activeCanvasId] = cur;
              roomRef.child('canvases').set(state.canvases);
            }
          }
          flashToast('✅ 備份資料已成功匯入！');
          if (els.exportModal) els.exportModal.classList.remove('open');
          switchCanvasAndPage(state.activeCanvasId, state.activePageId, true);
        });
      } catch (err) {
        flashToast('❌ 匯入失敗：' + err.message);
      }
      els.jsonFileInput.value = '';
    };
  }

  // 1. 匯出多頁 PDF
  async function exportCanvasToPdf() {
    const curCanvas = state.canvases[state.activeCanvasId] || { name: '白板', pages: ['page_1'] };
    const pages = curCanvas.pages || ['page_1'];
    flashToast(`正在匯出多頁 PDF (${pages.length} 頁)...`);

    let jsPDF;
    try {
      jsPDF = await loadExtraTool('jspdf');
    } catch (err) {
      flashToast('⚠️ PDF ' + err.message);
      return;
    }

    const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [1920, 1080] });

    for (let i = 0; i < pages.length; i++) {
      const pId = pages[i];
      let pObjs = {};
      let template = null;
      if (pId === state.activePageId) {
        pObjs = state.objects;
        template = pageTemplate;
      } else if (roomRef) {
        try {
          const snap = await roomRef.child('pages').child(`${state.activeCanvasId}_${pId}`).once('value');
          const page = snap.val() || {};
          pObjs = page.objects || {};
          template = page.template;
        } catch (e) {
          pObjs = {};
        }
      }

      const c = document.createElement('canvas');
      await renderPageToCanvas(c, pObjs, 1920, 1080, template);
      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      if (i > 0) pdf.addPage([1920, 1080], 'landscape');
      pdf.addImage(dataUrl, 'JPEG', 0, 0, 1920, 1080);
    }

    pdf.save(`${curCanvas.name}_所有頁面.pdf`);
    flashToast('✅ PDF 已成功匯出！');
    if (els.exportModal) els.exportModal.classList.remove('open');
  }

  // 2. 匯出當前頁面高畫質 PNG
  async function exportCurrentPageToPng() {
    flashToast('正在生成當前頁面高畫質圖片...');
    const curCanvas = state.canvases[state.activeCanvasId] || { name: '白板' };
    const fileName = `${curCanvas.name}_${state.activePageId}_高畫質.png`;
    const exportCanvas = document.createElement('canvas');
    // 內容都在範本紙張內時，只匯出紙張範圍
    const insideTemplate = pageTemplate && Object.values(state.objects).every(obj => {
      const b = getObjBounds(obj);
      return b.x + b.width <= WhiteboardTemplates.width && b.y + b.height <= WhiteboardTemplates.height;
    });
    await renderPageToCanvas(exportCanvas, state.objects, insideTemplate ? 1920 : 2400, insideTemplate ? 1080 : 1500, pageTemplate);
    downloadCanvasImage(exportCanvas, fileName);
    if (els.exportModal) els.exportModal.classList.remove('open');
  }

  // 3. 匯出 ZIP 壓縮包
  async function exportCanvasToZip() {
    flashToast('正在打包 ZIP 壓縮備份...');
    let JSZip;
    try {
      JSZip = await loadExtraTool('jszip');
    } catch (err) {
      flashToast('⚠️ ZIP ' + err.message);
      return;
    }

    const curCanvas = state.canvases[state.activeCanvasId] || { name: '白板', pages: ['page_1'] };
    const pages = curCanvas.pages || ['page_1'];
    const zip = new JSZip();

    const allPagesData = {};
    for (let i = 0; i < pages.length; i++) {
      const pId = pages[i];
      if (pId === state.activePageId) {
        allPagesData[pId] = currentPageData();
      } else if (roomRef) {
        try {
          const snap = await roomRef.child('pages').child(`${state.activeCanvasId}_${pId}`).once('value');
          allPagesData[pId] = snap.val() || { objects: {} };
        } catch (e) {
          allPagesData[pId] = { objects: {} };
        }
      }
    }

    const backupData = {
      app: '即時互動白板',
      version: '3.9.16',
      exportTime: new Date().toISOString(),
      canvasId: state.activeCanvasId,
      canvas: curCanvas,
      pages: allPagesData
    };

    zip.file('manifest.json', JSON.stringify({
      appName: '即時互動白板',
      canvasName: curCanvas.name,
      pageCount: pages.length,
      exportTime: backupData.exportTime
    }, null, 2));

    zip.file('whiteboard_data.json', JSON.stringify(backupData, null, 2));

    const content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    const a = document.createElement('a');
    a.download = `${curCanvas.name}_備份.zip`;
    a.href = URL.createObjectURL(content);
    a.click();
    flashToast('✅ ZIP 壓縮備份檔已匯出！');
    if (els.exportModal) els.exportModal.classList.remove('open');
  }

  // 完整白板備份：讀取所有畫布與頁面，讀取失敗時不產生不完整備份。
  async function exportFullWhiteboardToZip() {
    if (!roomRef) { flashToast('⚠️ 資料庫尚未就緒'); return; }
    try {
      flashToast('正在打包完整白板...');
      const JSZip = await loadExtraTool('jszip');
      const canvases = state.canvases;
      const pages = {};
      for (const [canvasId, canvas] of Object.entries(canvases)) {
        for (const pageId of (canvas.pages || ['page_1'])) {
          const key = `${canvasId}_${pageId}`;
          const snap = await roomRef.child('pages').child(key).once('value');
          pages[key] = snap.val() || { objects: {} };
          if (canvasId === state.activeCanvasId && pageId === state.activePageId) {
            pages[key] = { ...pages[key], objects: state.objects };
          }
        }
      }
      const data = { app: '即時互動白板', version: '1.0', scope: 'full-whiteboard', exportTime: new Date().toISOString(), activeCanvasId: state.activeCanvasId, activePageId: state.activePageId, canvases, pages };
      const zip = new JSZip();
      zip.file('whiteboard_data.json', JSON.stringify(data));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '完整白板_備份.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flashToast('✅ 完整白板 ZIP 備份已匯出！');
      if (els.exportModal) els.exportModal.classList.remove('open');
    } catch (error) { flashToast('❌ 匯出失敗：' + error.message); }
  }

  // 4. 匯出 JSON 備份檔
  async function exportCanvasToJson() {
    const curCanvas = state.canvases[state.activeCanvasId] || { name: '白板', pages: ['page_1'] };
    const pages = curCanvas.pages || ['page_1'];
    const allPagesData = {};
    for (let i = 0; i < pages.length; i++) {
      const pId = pages[i];
      if (pId === state.activePageId) {
        allPagesData[pId] = currentPageData();
      } else if (roomRef) {
        try {
          const snap = await roomRef.child('pages').child(`${state.activeCanvasId}_${pId}`).once('value');
          allPagesData[pId] = snap.val() || { objects: {} };
        } catch (e) {
          allPagesData[pId] = { objects: {} };
        }
      }
    }

    const backupData = {
      app: '即時互動白板',
      version: '3.9.16',
      exportTime: new Date().toISOString(),
      canvasId: state.activeCanvasId,
      canvas: curCanvas,
      pages: allPagesData
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.download = `${curCanvas.name}_備份.json`;
    a.href = URL.createObjectURL(blob);
    a.click();
    flashToast('✅ JSON 備份檔已匯出！');
    if (els.exportModal) els.exportModal.classList.remove('open');
  }

  // ===== 白板雲端歷程檔案庫管理 (存檔、載入、跨班複製、刪除) =====
  async function fetchWhiteboardArchives(showNotification = false) {
    const ref = getArchivesRef();
    if (!ref) return;
    try {
      if (els.wbArchiveListContainer && Object.keys(archiveBank).length === 0) {
        els.wbArchiveListContainer.innerHTML = '<div style="text-align: center; padding: 36px 20px; color: var(--text-muted); font-size: 14px;">⏳ 正在連線讀取雲端歷程檔案清單...</div>';
      }
      const snap = await ref.once('value');
      const val = snap.val() || {};
      Object.keys(archiveBank).forEach(k => delete archiveBank[k]);
      Object.assign(archiveBank, val);
      if (window.parent) {
        window.parent.whiteboardArchives = archiveBank;
      }
      renderWhiteboardArchiveList();
      if (showNotification) {
        flashToast('🔄 雲端歷程檔案清單已重新整理！');
      }
    } catch (err) {
      console.error('fetchWhiteboardArchives error:', err);
      if (els.wbArchiveListContainer) {
        els.wbArchiveListContainer.innerHTML = `<div style="text-align: center; padding: 36px 20px; color: var(--danger-color); font-size: 14px;">❌ 讀取歷程失敗：${err.message || '網路逾時'}</div>`;
      }
    }
  }

  function openWhiteboardArchiveModal() {
    if (!isTeacherUser() || !els.whiteboardArchiveModal) return;
    els.whiteboardArchiveModal.classList.add('open');
    els.whiteboardArchiveModal.style.display = 'flex';
    fetchWhiteboardArchives(false);
  }

  function closeWhiteboardArchiveModal() {
    if (!els.whiteboardArchiveModal) return;
    els.whiteboardArchiveModal.classList.remove('open');
    els.whiteboardArchiveModal.style.display = 'none';
  }

  function renderWhiteboardArchiveList() {
    if (!els.wbArchiveListContainer) return;
    const keys = Object.keys(archiveBank || {});

    if (els.wbArchiveCountBadge) {
      els.wbArchiveCountBadge.textContent = `共 ${keys.length} 筆歷程檔案`;
    }

    if (keys.length === 0) {
      els.wbArchiveListContainer.innerHTML = `
        <div style="color: var(--text-muted); text-align: center; font-size: 14px; padding: 36px 20px; background: var(--bg-card); border-radius: 10px; border: 1.5px dashed var(--border-color); line-height: 1.6;">
          目前尚無儲存的白板歷程檔案。<br>
          您可以點選上方「➕ 儲存目前白板」將課堂的畫布筆記永久儲存在雲端！
        </div>
      `;
      return;
    }

    // 依建立時間倒序
    const sortedKeys = keys.sort((a, b) => {
      const itemA = archiveBank[a];
      const itemB = archiveBank[b];
      return (itemB.createdAt || 0) - (itemA.createdAt || 0);
    });

    const query = (archiveSearchQuery || '').toLowerCase().trim();
    const filteredKeys = sortedKeys.filter(k => {
      if (!query) return true;
      const item = archiveBank[k];
      if (!item) return false;
      const title = (item.title || '').toLowerCase();
      const creator = (item.createdBy || '').toLowerCase();
      return title.includes(query) || creator.includes(query);
    });

    if (filteredKeys.length === 0) {
      els.wbArchiveListContainer.innerHTML = `
        <div style="color: var(--text-muted); text-align: center; font-size: 14px; padding: 24px 20px; background: var(--bg-card); border-radius: 10px; border: 1px dashed var(--border-color);">
          查無符合「${escapeHtml(archiveSearchQuery)}」的歷程檔案
        </div>
      `;
      return;
    }

    els.wbArchiveListContainer.innerHTML = filteredKeys.map(k => {
      const item = archiveBank[k];
      const cCount = item.canvasCount || (item.canvases ? Object.keys(item.canvases).length : 1);
      const pCount = item.pageCount || (item.pages ? Object.keys(item.pages).length : 1);
      const oCount = item.objectCount !== undefined ? item.objectCount : 0;
      const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleString('zh-TW', { hour12: false }) : '未知時間';

      return `
        <div class="wb-archive-card" data-archive-id="${k}">
          <div style="display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span style="font-weight: 700; font-size: 15px; color: var(--text-primary);">${escapeHtml(item.title || '白板歷程筆記')}</span>
              <span style="background: rgba(102, 126, 234, 0.12); color: var(--accent-color); font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">🎨 ${cCount} 畫布</span>
              <span style="background: rgba(52, 199, 89, 0.12); color: var(--success-color); font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">📄 ${pCount} 頁</span>
              <span style="background: rgba(249, 115, 22, 0.12); color: #f97316; font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">✏️ ${oCount} 物件</span>
            </div>
            <div style="display: flex; align-items: center; gap: 14px; font-size: 14px; color: var(--text-secondary); flex-wrap: wrap;">
              <span>👤 建立者：${escapeHtml(item.createdBy || '老師')}</span>
              <span>🕒 時間：${dateStr}</span>
            </div>
          </div>
          <div style="display: flex; gap: 6px; flex-shrink: 0; align-items: center; flex-wrap: wrap;">
            <button type="button" class="presentation-tool-btn active btn-wb-load-archive" data-id="${k}" style="height: 32px; padding: 0 12px; font-size: 14px; border-radius: 10px; font-weight: bold;" title="載入此白板檔案">🚀 載入</button>
            <button type="button" class="presentation-tool-btn btn-wb-copy-archive" data-id="${k}" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px; font-weight: bold; color: var(--accent-color); border-color: var(--accent-color);" title="複製此白板歷程到其他班級">📤 複製</button>
            <button type="button" class="presentation-tool-btn btn-wb-download-archive" data-id="${k}" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px; font-weight: bold;" title="下載此歷程的 JSON 檔案">📥 下載</button>
            <button type="button" class="presentation-tool-btn danger btn-wb-delete-archive" data-id="${k}" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px;" title="刪除此歷程">🗑️</button>
          </div>
        </div>
      `;
    }).join('');

    // 綁定卡片按鈕事件
    els.wbArchiveListContainer.querySelectorAll('.btn-wb-load-archive').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        openArchiveLoadChoice(id);
      };
    });

    els.wbArchiveListContainer.querySelectorAll('.btn-wb-copy-archive').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        copyWhiteboardArchive(id);
      };
    });

    els.wbArchiveListContainer.querySelectorAll('.btn-wb-download-archive').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        downloadWhiteboardArchiveJSON(id);
      };
    });

    els.wbArchiveListContainer.querySelectorAll('.btn-wb-delete-archive').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        deleteWhiteboardArchive(id);
      };
    });
  }

  // 儲存目前白板為雲端歷程
  async function saveCurrentWhiteboardToCloud() {
    if (!isTeacherUser()) return;
    if (!roomRef) {
      flashToast('⚠️ 資料庫未連線，無法儲存');
      return;
    }

    const now = new Date();
    const defaultTitle = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} 課堂筆記`;

    showWhiteboardPrompt('☁️ 儲存白板為雲端歷程檔案', '請輸入此筆記存檔名稱：', defaultTitle, async (title) => {
      if (!title || !title.trim()) return;
      const finalTitle = title.trim();
      flashToast('正在打包雲端歷程檔案...');

      try {
        const curCanvases = state.canvases || { main: { id: 'main', name: '主白板', pages: ['page_1'] } };
        const allPagesData = {};
        let totalPages = 0;
        let totalObjects = 0;

        for (const cId of Object.keys(curCanvases)) {
          const c = curCanvases[cId];
          const pages = (c && c.pages) || ['page_1'];
          for (const pId of pages) {
            totalPages++;
            const pageKey = `${cId}_${pId}`;
            if (cId === state.activeCanvasId && pId === state.activePageId) {
              allPagesData[pageKey] = { ...currentPageData(), objects: { ...state.objects } };
              totalObjects += Object.keys(state.objects || {}).length;
            } else {
              const snap = await roomRef.child('pages').child(pageKey).once('value');
              const val = snap.val() || { objects: {} };
              allPagesData[pageKey] = val;
              totalObjects += Object.keys((val && val.objects) || {}).length;
            }
          }
        }

        const archiveId = `wb_arc_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const archiveData = {
          id: archiveId,
          title: finalTitle,
          createdAt: Date.now(),
          createdBy: myName || '老師',
          canvasCount: Object.keys(curCanvases).length,
          pageCount: totalPages,
          objectCount: totalObjects,
          activeCanvasId: state.activeCanvasId,
          activePageId: state.activePageId,
          canvases: curCanvases,
          pages: allPagesData
        };

        if (!getArchivesRef()) throw new Error('雲端歷程資料庫未就緒');
        const { canvases, pages, ...metadata } = archiveData;
        const summary = await BoardArchiveStore.save(db.ref(), 'whiteboard_archives', 'whiteboard_archive_data', archiveId, metadata, { canvases, pages });
        archiveBank[archiveId] = summary;
        if (window.parent) window.parent.whiteboardArchives = archiveBank;
        renderWhiteboardArchiveList();
        flashToast('✅ 白板歷程檔案已成功儲存至雲端！');
      } catch (err) {
        console.error('儲存白板歷程失敗:', err);
        flashToast('❌ 儲存失敗：' + err.message);
      }
    });
  }

  // 選擇載入模式 (大家繼續編輯 vs 唯讀觀摩模式)
  function openArchiveLoadChoice(archiveId) {
    const archive = archiveBank[archiveId];
    if (!archive) return;
    pendingLoadArchiveId = archiveId;
    if (els.wbLoadChoiceArchiveTitle) {
      els.wbLoadChoiceArchiveTitle.textContent = archive.title || '白板歷程筆記';
    }
    if (els.wbArchiveLoadChoiceModal) {
      els.wbArchiveLoadChoiceModal.classList.add('open');
      els.wbArchiveLoadChoiceModal.style.display = 'flex';
    }
  }

  function closeArchiveLoadChoice() {
    pendingLoadArchiveId = null;
    if (els.wbArchiveLoadChoiceModal) {
      els.wbArchiveLoadChoiceModal.classList.remove('open');
      els.wbArchiveLoadChoiceModal.style.display = 'none';
    }
  }

  // 載入白板歷程檔案
  async function loadWhiteboardArchive(archiveId, mode = 'edit') {
    if (!roomRef || !isTeacherUser()) return;
    const archive = archiveBank[archiveId];
    if (!archive) {
      flashToast('❌ 找不到該歷程檔案！');
      return;
    }

    flashToast('正在載入白板歷程檔案...');

    try {
      // 支援 2026-11-07 前的舊版內嵌歷程，並於背景自動轉存為新格式
      const content = await BoardArchiveStore.loadItem(db.ref(), 'whiteboard_archives', 'whiteboard_archive_data', archiveId, archive, 'whiteboard',
        summary => { archiveBank[archiveId] = summary; });
      if (!content || !content.canvases || !content.pages || !Object.keys(content.canvases).length) throw new Error('歷程內容不完整，未載入白板');
      const canvasesData = content.canvases;
      const pagesData = content.pages;

      // 一次提交頁面、畫布與模式，避免部分寫入失敗造成內容不一致。
      const isReadOnly = mode === 'readonly';
      await roomRef.update({
        pages: pagesData,
        canvases: canvasesData,
        'settings/studentCanEdit': !isReadOnly,
        'settings/canMoveOthers': !isReadOnly
      });
      state.settings.studentCanEdit = !isReadOnly;
      state.settings.canMoveOthers = !isReadOnly;
      applySettingsUI();

      // 3. 切換至存檔的起始頁面
      state.canvases = canvasesData;
      const targetCanvasId = archive.activeCanvasId && canvasesData[archive.activeCanvasId] ? archive.activeCanvasId : Object.keys(canvasesData)[0];
      const targetCanvas = canvasesData[targetCanvasId] || { pages: ['page_1'] };
      const targetPageId = archive.activePageId && targetCanvas.pages && targetCanvas.pages.includes(archive.activePageId) ? archive.activePageId : (targetCanvas.pages[0] || 'page_1');

      switchCanvasAndPage(targetCanvasId, targetPageId, true);

      closeWhiteboardArchiveModal();
      flashToast(isReadOnly ? '🔒 已載入白板歷程（學生唯讀觀摩模式）！' : '✅ 已載入白板歷程（大家可繼續編輯）！');
    } catch (err) {
      console.error('載入白板歷程失敗:', err);
      flashToast('❌ 載入失敗：' + err.message);
    }
  }

  // 下載白板歷程 JSON
  async function downloadWhiteboardArchiveJSON(archiveId) {
    const archive = archiveBank[archiveId];
    if (!archive) return;
    let content;
    try {
      content = await BoardArchiveStore.loadItem(db.ref(), 'whiteboard_archives', 'whiteboard_archive_data', archiveId, archive, 'whiteboard',
        summary => { archiveBank[archiveId] = summary; });
      if (!content || !content.canvases || !content.pages) throw new Error('歷程內容不完整');
    } catch (error) { flashToast('❌ 下載失敗：' + error.message); return; }
    const backupData = {
      app: '即時互動白板',
      version: '3.10.12',
      scope: 'full-whiteboard',
      activeCanvasId: archive.activeCanvasId,
      activePageId: archive.activePageId,
      title: archive.title,
      exportTime: new Date(archive.createdAt || Date.now()).toISOString(),
      canvasCount: archive.canvasCount,
      pageCount: archive.pageCount,
      objectCount: archive.objectCount,
      canvases: content.canvases,
      pages: content.pages
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.download = `${archive.title || '白板歷程'}_備份.json`;
    a.href = URL.createObjectURL(blob);
    a.click();
    flashToast('✅ 歷程檔案 JSON 已下載！');
  }

  // 刪除白板歷程
  function deleteWhiteboardArchive(archiveId) {
    if (!isTeacherUser()) return;
    const archive = archiveBank[archiveId];
    if (!archive) return;
    showWhiteboardConfirm('🗑️ 刪除白板歷程', `確定要刪除「${archive.title || '此歷程檔案'}」嗎？刪除後無法復原。`, () => {
      const ref = getArchivesRef();
      if (ref) {
        BoardArchiveStore.remove(db.ref(), 'whiteboard_archives', 'whiteboard_archive_data', archiveId).then(() => {
          delete archiveBank[archiveId];
          if (window.parent) window.parent.whiteboardArchives = archiveBank;
          renderWhiteboardArchiveList();
          flashToast('🗑️ 歷程檔案已刪除');
        }).catch(err => {
          flashToast('❌ 刪除失敗：' + err.message);
        });
      }
    });
  }

  // 跨班複製白板歷程
  async function copyWhiteboardArchive(archiveId) {
    const archive = archiveBank[archiveId];
    if (!archive) return;

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    if (window.parent && window.parent.app && typeof window.parent.app.openSingleItemCopyModal === 'function') {
      window.parent.app.openSingleItemCopyModal('whiteboardArchive', archiveId);
      return;
    }

    // 獨立視窗模式：使用原生 Prompt 選擇目標班級
    if (window.ClassRoomManager && typeof window.ClassRoomManager.copySingleItem === 'function') {
      showWhiteboardPrompt('📤 跨班複製白板歷程', '請輸入欲複製到的目標班級代碼（留空代表免代碼公開大廳）：', '', async (tgtCode) => {
        try {
          flashToast('正在複製到目標班級...');
          await window.ClassRoomManager.copySingleItem({
            moduleType: 'whiteboardArchive',
            itemId: archiveId,
            targetCodes: [tgtCode ? tgtCode.trim() : ''],
            sourceCode: window.currentClassCode || ''
          });
          flashToast('🎉 成功複製白板歷程至目標班級！');
        } catch (err) {
          flashToast('❌ 複製失敗：' + err.message);
        }
      });
      return;
    }

    flashToast('⚠️ 班級管理器未就緒');
  }

  // 通用畫布頁面渲染至離線 Canvas
  async function renderPageToCanvas(exportCanvas, pageObjects, width, height, template) {
    exportCanvas.width = width;
    exportCanvas.height = height;
    const ctx = exportCanvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // 繪製背景點狀網格
    ctx.fillStyle = '#cbd5e1';
    for (let x = 0; x < width; x += 30) {
      for (let y = 0; y < height; y += 30) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const templateSvg = WhiteboardTemplates.svg(template);
    if (templateSvg) {
      const sheet = new Image();
      sheet.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(templateSvg);
      await sheet.decode();
      ctx.drawImage(sheet, 0, 0);
    }

    const objs = Object.values(pageObjects || {}).sort(compareStack);
    // 預載圖片
    const imgPromises = [];
    objs.forEach(obj => {
      if (obj.type === 'image' && obj.src) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const p = new Promise(resolve => {
          img.onload = () => { obj._loadedImg = img; resolve(); };
          img.onerror = () => resolve();
        });
        img.src = obj.src;
        imgPromises.push(p);
      }
    });

    if (imgPromises.length > 0) {
      await Promise.all(imgPromises);
    }

    objs.forEach(obj => {
      if (obj.type === 'pen') {
        ctx.strokeStyle = obj.color || '#1e293b';
        ctx.lineWidth = (obj.strokeWidth || 4) * 1.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const d = obj.d || pointsToSvgPath(Object.values(obj.points || {}));
        if (d) {
          ctx.save();
          if (obj.highlighter) {
            ctx.globalAlpha = 0.4;
            ctx.globalCompositeOperation = 'multiply';
            ctx.lineWidth = obj.strokeWidth || 20;
          }
          ctx.stroke(new Path2D(d));
          ctx.restore();
        }
      } else if (obj.type === 'line') {
        ctx.strokeStyle = obj.color || '#1e293b';
        ctx.lineWidth = (obj.strokeWidth || 4) * 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(obj.x1, obj.y1);
        ctx.lineTo(obj.x2, obj.y2);
        ctx.stroke();
      } else if (obj.type === 'arrow') {
        ctx.fillStyle = obj.color || '#1e293b';
        ctx.fill(new Path2D(getArrowPathData(obj.x1 || 0, obj.y1 || 0, obj.x2 || 0, obj.y2 || 0, obj.strokeWidth || 4)));
      } else if (obj.type === 'text') {
        const size = obj.fontSize || 28;
        ctx.fillStyle = obj.color || '#1e293b';
        ctx.font = `600 ${size}px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif`;
        ctx.textBaseline = 'top';
        const maxWidth = (obj.width || size * 32) - 7;
        const boxWidth = obj.width || Math.max(...(obj.text || '').split('\n').map(line => ctx.measureText(line).width)) + 8;
        if (obj.bg) {
          ctx.fillStyle = obj.bg;
          ctx.beginPath();
          ctx.roundRect(obj.x, obj.y, boxWidth, size * 1.4 + 8, (size * 1.4 + 8) / 2);
          ctx.fill();
          ctx.fillStyle = obj.color || '#1e293b';
        }
        ctx.textAlign = obj.align === 'center' ? 'center' : 'left';
        const textX = obj.align === 'center' ? obj.x + boxWidth / 2 : obj.x + 4;
        let lineY = obj.y + 4 + size * 0.2;
        (obj.text || '').split('\n').forEach(paragraph => {
          let line = '';
          for (const ch of paragraph) {
            if (line && ctx.measureText(line + ch).width > maxWidth) { ctx.fillText(line, textX, lineY); lineY += size * 1.4; line = ''; }
            line += ch;
          }
          ctx.fillText(line, textX, lineY);
          lineY += size * 1.4;
        });
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
      } else if (obj.type === 'rect') {
        ctx.strokeStyle = obj.color || '#1e293b';
        ctx.lineWidth = obj.tpl ? obj.strokeWidth : (obj.strokeWidth || 3) * 1.5;
        ctx.beginPath();
        ctx.roundRect(obj.x, obj.y, obj.width, obj.height, obj.radius || 0);
        if (obj.fill) {
          ctx.fillStyle = obj.fill;
          ctx.fill();
        }
        if (obj.strokeWidth !== 0) ctx.stroke();
      } else if (obj.type === 'circle') {
        ctx.strokeStyle = obj.color || '#1e293b';
        ctx.lineWidth = (obj.strokeWidth || 3) * 1.5;
        ctx.beginPath();
        ctx.ellipse(obj.cx, obj.cy, obj.rx, obj.ry, 0, 0, Math.PI * 2);
        if (obj.fill) {
          ctx.fillStyle = obj.fill;
          ctx.fill();
        }
        ctx.stroke();
      } else if (obj.type === 'sticky') {
        ctx.fillStyle = obj.bg || '#fef08a';
        ctx.fillRect(obj.x, obj.y, obj.width || 210, obj.height || 140);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.strokeRect(obj.x, obj.y, obj.width || 210, obj.height || 140);

        ctx.fillStyle = '#1e293b';
        ctx.font = '16px sans-serif';
        const lines = (obj.text || '').split('\n');
        lines.forEach((l, idx) => {
          ctx.fillText(l, obj.x + 12, obj.y + 32 + idx * 22);
        });
      } else if (obj.type === 'image' && obj._loadedImg) {
        ctx.drawImage(obj._loadedImg, obj.x, obj.y, obj.width, obj.height);
      }
    });
  }

  function downloadCanvasImage(canvas, fileName) {
    const a = document.createElement('a');
    a.download = fileName;
    a.href = canvas.toDataURL('image/png');
    a.click();
    flashToast('✅ 圖片已成功匯出至下載資料夾！');
  }

  // 白板專屬全螢幕友好通用彈窗系統 (避免原生 prompt/confirm/alert 強制中斷瀏覽器全螢幕模式)
  function showWhiteboardDialog({ title, message, inputDefault, showInput, onConfirm, onCancel }) {
    let modal = document.getElementById('whiteboardDialogModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.id = 'whiteboardDialogModal';
      modal.style.zIndex = '99999';
      modal.innerHTML = `
        <div class="modal-card" style="max-width: 420px;">
          <div class="modal-header">
            <div class="modal-title" id="wbDialogTitle"><span id="wbDialogTitleText">提示</span></div>
            <button class="btn-close" id="wbDialogCloseBtn">✕</button>
          </div>
          <div style="padding: 20px 24px;">
            <p id="wbDialogMessage" style="font-size: 14px; color: var(--text-main); margin: 0 0 12px 0;"></p>
            <input type="text" id="wbDialogInput" class="question-input" style="width: 100%; box-sizing: border-box; padding: 10px 14px; border-radius: 8px; border: 1px solid var(--border-color); background: var(--bg-card); font-size: 14px; color: var(--text-main); display: none;">
          </div>
          <div class="modal-footer" style="padding: 12px 24px; justify-content: flex-end; gap: 10px;">
            <button class="btn-secondary" id="wbDialogCancelBtn">取消</button>
            <button class="btn-primary" id="wbDialogConfirmBtn">確定</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const titleEl = modal.querySelector('#wbDialogTitleText') || modal.querySelector('#wbDialogTitle span');
    const msgEl = modal.querySelector('#wbDialogMessage');
    const inputEl = modal.querySelector('#wbDialogInput');
    const btnCancel = modal.querySelector('#wbDialogCancelBtn');
    const btnConfirm = modal.querySelector('#wbDialogConfirmBtn');
    const btnClose = modal.querySelector('#wbDialogCloseBtn');

    if (titleEl) titleEl.textContent = title || '提示';
    if (msgEl) msgEl.textContent = message || '';
    if (showInput) {
      inputEl.style.display = 'block';
      inputEl.value = inputDefault || '';
      setTimeout(() => {
        inputEl.focus();
        inputEl.select();
      }, 50);
    } else {
      inputEl.style.display = 'none';
    }

    const close = () => {
      modal.classList.remove('open');
      modal.style.display = 'none';
      if (inputEl) inputEl.onkeydown = null;
    };

    const doConfirm = () => {
      const val = inputEl ? inputEl.value : null;
      close();
      if (typeof onConfirm === 'function') onConfirm(val);
    };

    const doCancel = () => {
      close();
      if (typeof onCancel === 'function') onCancel();
    };

    btnConfirm.onclick = doConfirm;
    btnCancel.onclick = doCancel;
    btnClose.onclick = doCancel;

    if (showInput) {
      inputEl.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doConfirm();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          doCancel();
        }
      };
    }

    modal.style.display = 'flex';
    modal.classList.add('open');
  }

  function showWhiteboardPrompt(title, message, defaultValue, onConfirm, onCancel) {
    showWhiteboardDialog({
      title,
      message,
      inputDefault: defaultValue,
      showInput: true,
      onConfirm,
      onCancel
    });
  }

  function showWhiteboardConfirm(title, message, onConfirm, onCancel) {
    showWhiteboardDialog({
      title,
      message,
      showInput: false,
      onConfirm,
      onCancel
    });
  }

  // 輕量 Toast 提示
  function flashToast(msg) {
    let t = document.getElementById('whiteboardToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'whiteboardToast';
      t.style.cssText = 'position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,0.92); color:#fff; padding:8px 20px; border-radius:24px; font-size:14px; font-weight:600; z-index:9999; box-shadow:0 6px 18px rgba(0,0,0,0.25); pointer-events:none; transition:all 0.2s;';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._timer);
    t._timer = setTimeout(() => {
      t.style.opacity = '0';
    }, 2400);
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  // ===== 浮動工具列：往左收合 / 展開 & 按住自由拖曳移動 (電腦版與行動裝置通用) =====
  function initFloatingToolbarControls() {
    const toolbar = document.getElementById('floatingToolbar');
    const toggleBtn = document.getElementById('btnToggleFloatingToolbar');
    const dragHandle = document.getElementById('toolbarDragHandle');
    if (!toolbar || toolbar._controlsBound) return;
    toolbar._controlsBound = true;

    let savedLeftBeforeCollapse = null;

    if (toggleBtn) {
      toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isCollapsed = toolbar.classList.toggle('is-collapsed');
        toggleBtn.textContent = isCollapsed ? '▶' : '◀';
        toggleBtn.title = isCollapsed ? '展開白板工具列' : '往左收合工具列';
        if (isCollapsed) {
          if (toolbar.classList.contains('is-custom-pos')) {
            savedLeftBeforeCollapse = toolbar.style.left;
            toolbar.style.left = '0px';
          }
        } else {
          if (toolbar.classList.contains('is-custom-pos') && savedLeftBeforeCollapse !== null) {
            toolbar.style.left = savedLeftBeforeCollapse;
          }
        }
      });
    }

    let isDraggingToolbar = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    const startToolbarDrag = (e) => {
      // 只允許左鍵或觸控拖曳
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      if (toolbar.classList.contains('is-collapsed')) {
        toolbar.classList.remove('is-collapsed');
        if (toggleBtn) toggleBtn.textContent = '◀';
      }

      const parent = toolbar.offsetParent || document.querySelector('.whiteboard-main') || document.body;
      const parentRect = parent.getBoundingClientRect();
      const rect = toolbar.getBoundingClientRect();
      const startLeft = rect.left - parentRect.left;
      const startTop = rect.top - parentRect.top;

      toolbar.classList.add('is-custom-pos', 'is-dragging');
      toolbar.style.left = Math.round(startLeft) + 'px';
      toolbar.style.top = Math.round(startTop) + 'px';

      isDraggingToolbar = true;
      dragOffsetX = e.clientX - rect.left;
      dragOffsetY = e.clientY - rect.top;
    };

    if (dragHandle) {
      dragHandle.addEventListener('pointerdown', startToolbarDrag);
    }

    // 電腦版與行動裝置也可直接按住工具列空白背景處拖曳移動
    toolbar.addEventListener('pointerdown', (e) => {
      if (e.target === toolbar || e.target.classList.contains('toolbar-grid') || e.target.classList.contains('toolbar-styles') || e.target.classList.contains('toolbar-history')) {
        startToolbarDrag(e);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!isDraggingToolbar) return;
      const parent = toolbar.offsetParent || document.querySelector('.whiteboard-main') || document.body;
      const parentRect = parent.getBoundingClientRect();
      const tbWidth = toolbar.offsetWidth || 50;
      const tbHeight = toolbar.offsetHeight || 280;

      let newLeft = e.clientX - parentRect.left - dragOffsetX;
      let newTop = e.clientY - parentRect.top - dragOffsetY;

      newLeft = Math.max(4, Math.min(parentRect.width - tbWidth - 4, newLeft));
      newTop = Math.max(4, Math.min(parentRect.height - tbHeight - 4, newTop));

      toolbar.style.left = Math.round(newLeft) + 'px';
      toolbar.style.top = Math.round(newTop) + 'px';
      savedLeftBeforeCollapse = toolbar.style.left;
    });

    const endToolbarDrag = () => {
      if (!isDraggingToolbar) return;
      isDraggingToolbar = false;
      toolbar.classList.remove('is-dragging');
    };
    window.addEventListener('pointerup', endToolbarDrag);
    window.addEventListener('pointercancel', endToolbarDrag);
  }

  initFloatingToolbarControls();

  // ===== 初始化啟動 =====
  window.addEventListener('board-ready', () => {
    initFirebase();
    renderCanvasSelector();
    renderPagesTabs();
    applySettingsUI();
    setTool('select');
    initFloatingToolbarControls();
    initTransformOverlay();
  });

})();
