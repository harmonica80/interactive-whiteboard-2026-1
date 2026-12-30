/**
 * ==========================================================================
 * 📽️ 同步互動簡報核心模組 (Synchronized Interactive Presentation Core)
 * 更新亮點：
 * 1. 權限管控 (Item 1)：由老師端開關「🔒 僅老師進行 / 🔓 學生可操作」，預設僅老師主控。
 * 2. 修復彈窗失效 (Item 2)：修復「本頁設定」與「匯入/匯出」之 .modal-overlay.active 顯現邏輯。
 * 3. 移除關閉按鈕 (Item 3)：依要求徹底移除頂部 redundant 關閉按鈕。
 * 4. 滑鼠指標（卡通手指／箭頭／點擊手勢三種樣式，位置與樣式同步全班）。
 * 5. 簡報控制功能往上移並整合為同一行 (Item 5，參照圖 4)。
 * ==========================================================================
 */
(function (global) {
  'use strict';

  class PresentationManager {
    // 滑鼠指標樣式：圖片、顯示寬度、高寬比，以及指尖（熱點）在圖片中的相對位置
    static POINTER_STYLES = {
      hand: { src: 'images/pointers/pointer_hand.webp', width: 64, ratio: 250 / 256, hx: 0.06, hy: 0.06 },
      arrow: { src: 'images/pointers/pointer_arrow.webp', width: 46, ratio: 256 / 198, hx: 0.09, hy: 0.06 },
      click: { src: 'images/pointers/pointer_click.webp', width: 66, ratio: 256 / 254, hx: 0.23, hy: 0.22 }
    };

    constructor() {
      // 簡報核心資料
      this.remoteSlideSource = null;
      this.remoteSlideOrder = [];
      this.slides = []; // [{ id, type, bgUrl, bgColor, externalUrl, urlPosition, displayMode, questions }]
      this.currentSlideIndex = 0;
      this.isPresenting = false; // 是否向全班同步廣播
      this.isRemoteBroadcastingActive = false; // 是否接收到他人主持廣播
      this.studentCanUsePresentation = true; // 預設值為「學生可以參與簡報中的互動」(需求 2)
      this.localIsHost = false; // 本機是否為簡報主控/主持端 (老師端生命週期持久化)
      try {
        if (window.boardStorage.session.getItem('wb_presentation_host') === 'true') {
          this.localIsHost = true;
        }
      } catch (e) {}
      this.currentTool = 'none'; // 'none' | 'pen' | 'laser'
      
      // 標註筆選色 (圖 2) 與雷射筆狀態
      this.penColor = '#ef4444'; // 預設重點紅
      this.penWidth = 4;
      this.annotations = {}; // { [slideId]: [ { color, width, points: [[rx, ry], ...] } ] }
      this.isDrawing = false;
      this.currentStroke = null;
      this.lastLaserBroadcast = 0;
      // 滑鼠指標樣式（hand 卡通手指 / arrow 箭頭 / click 點擊手勢），老師的選擇會同步給全班
      try { this.pointerStyle = window.boardStorage?.local?.getItem('presentation_pointer_style') || 'hand'; } catch (_) { this.pointerStyle = 'hand'; }
      if (!PresentationManager.POINTER_STYLES?.[this.pointerStyle]) this.pointerStyle = 'hand';

      // 互動與作答 (圖 4 & 圖 5)
      this.awarded = {}; // 本次給點標示 { [slideId]: { [uid]: { personal, group, groupName, ungrouped } } }
      this.correctRewarded = {}; // 已獎勵的答對者 { [slideId]: Set(uid) }
      this.results = {}; // 已公佈的統計與正解 { [slideId]: { questions, publishedAt } }
      this.submissions = {}; // { [slideId]: { [studentUid]: { userName, avatar, answers, timestamp } } }
      this.myAnswers = {}; // 學生端當前作答草稿 { [qId]: answer }
      this.currentStudentQuestionIndex = 0; // 分步模式當前題號
      this.isFloatingDrawerOpen = false; // 浮動模式題目展開狀態
      this.isStudentCollapsed = false; // 學生端作答視窗收合狀態 (圖 1)
      this.isTeacherCollapsed = false; // 老師端作答視窗收合狀態 (項目 2)

      // 學生端手繪作答狀態 (圖 3)
      this.studentDrawColor = '#ef4444'; // 預設紅
      this.studentDrawWidth = 4; // 預設中
      this.studentDrawStrokes = []; // 學生當前頁手繪筆劃
      this.isStudentDrawing = false;
      this.selectedSubmissionIds = new Set(); // 老師端勾選比較的作答 UIDs (圖 4)

      // PDF 暫存
      this.currentPdfDoc = null;
      this.selectedPdfPages = new Set();
      this.tempQuestions = [];
      this.tempExternalLinks = [];
      this.tempFloatingEmojis = ['👍', '💡', '❓', '❤️', '👏', '😂'];
      this.customFloatingEmojis = [];

      // 雲端教材庫
      this.materialsBank = {};
      this.materialSearchQuery = '';
      this.pendingLoadMaterialId = null;
      this._cloudBankListenerMounted = false;

      // 行動裝置雙指縮放與平移簡報畫面狀態 (Item 6)
      this.slideZoom = 1;
      this.slidePanX = 0;
      this.slidePanY = 0;
      this.isSlidePinching = false;

      // DOM 元素快取
      this.els = {};

      this.init();
    }

    // 初始化程序
    init() {
      if (document.readyState === 'loading') {
        document.addEventListener('board-ready', () => this.bindUI());
      } else {
        this.bindUI();
      }
    }

    // 標記本機為簡報主持端；限老師，所有編輯與廣播功能都先經過這裡確認
    markAsHost() {
      if (!this.isTeacher()) {
        this.notify('權限不足', '簡報的編輯與同步限老師操作，請先登入管理後台。');
        return false;
      }
      this.localIsHost = true;
      if (this.draft) this.draft.ensureLoaded();
      try {
        window.boardStorage.session.setItem('wb_presentation_host', 'true');
      } catch (e) {}
      this.isRemoteBroadcastingActive = false;
      return true;
    }

    // 老師身分只以管理後台的登入狀態為準；主程式尚未建立時才參考本分頁保留的登入記錄
    isTeacher() {
      if (window.app) return Boolean(window.app.isAdmin);
      try {
        return Boolean(JSON.parse(window.boardStorage.session.getItem('wb_admin_session_v1') || 'null')?.isAdmin);
      } catch (e) { return false; }
    }

    canControlPresentation() {
      return this.isTeacher();
    }

    // 本機是否為正在廣播的老師
    canBroadcast() {
      return Boolean(typeof db !== 'undefined' && this.isPresenting && !this.isRemoteBroadcastingActive && this.isTeacher());
    }

    // 登出前（仍具老師權限時）：結束自己的廣播並寫入尚未儲存的暫存
    prepareTeacherLogout() {
      if (!this.isTeacher()) return;
      this.setTool('none');
      if (this.canBroadcast()) this.stopSyncPresentation();
      const own = !this.isRemoteBroadcastingActive;
      Promise.resolve(this.draft?.flush()).then(() => {
        // 暫存已存妥才清除畫面，避免共用電腦留下老師的簡報與正解
        if (!own || this.isTeacher() || this.isRemoteBroadcastingActive || !this.draft?.ready || this.draft.pending || this.draft.saving) return;
        this.clearLocalSlides();
        this.updatePermissionsUI();
        this.render();
      });
    }

    // 登入或登出後更新畫面與監聽
    setAdminState(isAdmin) {
      if (!this.els.panel || this._lastAdminState === Boolean(isAdmin)) return;
      this._lastAdminState = Boolean(isAdmin);
      if (!isAdmin) {
        this.localIsHost = false;
        try { window.boardStorage.session.removeItem('wb_presentation_host'); } catch (e) {}
        this.materialsBank = {};
        this.detachSubmissionsListener();
        this.submissions = {};
      }
      if (this._lastLive) this.handleLiveState(this._lastLive);
      this.updatePermissionsUI();
      this.render();
      if (isAdmin && window.app?.activeTabId === 'panel-presentation') this.onTabEnter();
    }

    // 進入簡報分頁
    onTabEnter() {
      this.draft?.ensureLoaded();
      this.watchAsyncSubmissions();
      if (this.isTeacher() && window.app?.initActivityScoringConfig) {
        window.app.initActivityScoringConfig();
        window.groupManager?.ensureActiveGroupsLoaded?.().then(() => this.renderSubmissionsSidebar());
      }
    }

    clearLocalSlides() {
      this.slides = [];
      this.annotations = {};
      this.currentSlideIndex = 0;
      this.results = {};
      this.awarded = {};
      this.correctRewarded = {};
      this.slidesFromRemote = false;
      this.draft?.reset();
    }

    // 取得當前使用者資訊
    getUserInfo() {
      const name = (window.app && window.app.getCurrentUserName && window.app.getCurrentUserName()) || (window.app && window.app.currentUserName) || '學生';
      const uid = (window.app && window.app.getUserId && window.app.getUserId()) || (window.app && window.app.currentUserId) || ('stu_' + Math.random().toString(36).substring(2, 9));
      const avatar = (window.app && window.app.getCurrentUserAvatar && window.app.getCurrentUserAvatar()) || (window.app && window.app.currentUserAvatar) || '👤';
      return { name, uid, avatar };
    }

    // 綁定 UI 與 Firebase
    bindUI() {
      this.cacheElements();
      this.draft = new window.PresentationDraftController(this);
      this.bindEvents();
      this.initFirebase();
      this.updatePermissionsUI();
      this.render();
      this.draft.ensureLoaded();
    }

    // 快取所有相關 DOM 元素
    cacheElements() {
      this.els = {
        panel: document.getElementById('panel-presentation'),
        btnStartSync: document.getElementById('btnStartSyncPresentation'),
        btnAddColor: document.getElementById('btnAddColorSlide'),
        btnAddImage: document.getElementById('btnAddImageSlide'),
        thumbnailsList: document.getElementById('presentationThumbnailsList'),
        fileInputImage: document.getElementById('inputPresentationImageFile'),
        btnToggleStudentPresentation: document.getElementById('btnToggleStudentPresentation'),
        
        // 投影幕視區
        stageWrapper: document.getElementById('presentationStageWrapper'),
        screen: document.getElementById('presentationScreen'),
        screenBg: document.getElementById('presentationScreenBg'),
        emptyHint: document.getElementById('presentationEmptyHint'),
        annotationCanvas: document.getElementById('presentationAnnotationCanvas'),
        laserDot: document.getElementById('presentationLaserDot'),
        laserImg: document.getElementById('presentationLaserImg'),
        pointerPalette: document.getElementById('presentationPointerPalette'),
        urlBadge: document.getElementById('presentationUrlBadge'),
        urlBadgesContainer: document.getElementById('presentationUrlBadgesContainer'),
        liveBadge: document.getElementById('presentationLiveBadge'),

        // 頂部整合控制列 (Item 5)
        headerControls: document.getElementById('presentationHeaderControls'),
        btnSlideNew: document.getElementById('btnSlideNew'),
        btnPrev: document.getElementById('btnSlidePrev'),
        btnNext: document.getElementById('btnSlideNext'),
        pageCounter: document.getElementById('txtSlidePageCounter'),
        btnGridOverview: document.getElementById('btnSlideGridOverview'),
        btnToolPen: document.getElementById('btnSlideToolPen'),
        penPalette: document.getElementById('presentationPenPalette'),
        penColorDot: document.getElementById('penColorDot'),
        colorPickerPopover: document.getElementById('presentationColorPickerPopover'),
        customBgColorInput: document.getElementById('presCustomBgColor'),
        btnConfirmCustomColor: document.getElementById('btnConfirmCustomColorSlide'),
        btnToolLaser: document.getElementById('btnSlideToolLaser'),
        btnClearAnnotations: document.getElementById('btnSlideClearAnnotations'),
        btnFullscreen: document.getElementById('btnSlideFullscreen'),
        btnSettings: document.getElementById('btnSlideSettings'),
        btnImportExport: document.getElementById('btnSlideImportExport'),
        btnResetSubmissions: document.getElementById('btnSlideResetSubmissions'),

        // 右側即時提交欄
        rightSidebar: document.getElementById('presentationRightSidebar'),
        submissionsList: document.getElementById('presentationSubmissionsList'),
        submissionsStats: document.getElementById('presentationSubmissionsStats'),
        btnDownloadResponses: document.getElementById('btnDownloadResponses'),
        txtSelectedCountBadge: document.getElementById('txtSelectedCountBadge'),
        publishRow: document.getElementById('presentationPublishRow'),
        pointsBar: document.getElementById('presentationPointsBar'),
        selectAllLabel: document.getElementById('presentationSelectAllLabel'),
        chkSelectAll: document.getElementById('chkSelectAllSubmissions'),
        btnAwardSelected: document.getElementById('btnAwardSelected'),
        btnCompareSubmissions: document.getElementById('btnCompareSubmissions'),

        // 學生端作答容器與手繪作答工具列 (圖 1 & 圖 3)
        studentInteractionArea: document.getElementById('presentationStudentInteractionArea'),
        studentDrawBar: document.getElementById('presentationStudentDrawBar'),
        studentDrawCanvas: document.getElementById('presentationStudentDrawCanvas'),
        selStudentDrawWidth: document.getElementById('selStudentDrawWidth'),
        btnStudentDrawClear: document.getElementById('btnStudentDrawClear'),
        btnStudentDrawSubmit: document.getElementById('btnStudentDrawSubmit'),

        // 彈窗
        modalImportExport: document.getElementById('modalPresentationImportExport'),
        modalPdfPicker: document.getElementById('modalPresentationPdfPicker'),
        pdfPagesContainer: document.getElementById('presentationPdfPagesContainer'),
        modalSlideSettings: document.getElementById('modalPresentationSlideSettings'),
        modalGridOverview: document.getElementById('modalPresentationGridOverview'),
        gridOverviewContainer: document.getElementById('presentationGridOverviewContainer'),
        modalIframeViewer: document.getElementById('modalPresentationIframeViewer'),
        iframeViewerFrame: document.getElementById('presentationIframeViewerFrame'),
        modalComparison: document.getElementById('modalPresentationComparison'),
        comparisonContainer: document.getElementById('presentationComparisonContainer'),
        modalImageZoom: document.getElementById('modalPresentationImageZoom'),
        imgZoomPreview: document.getElementById('imgZoomPreview'),
        txtZoomStudentTitle: document.getElementById('txtZoomStudentTitle'),
        // 雲端教材庫
        btnCloudBank: document.getElementById('btnSlideCloudBank'),
        modalCloudBank: document.getElementById('modalPresentationCloudBank'),
        modalLoadChoice: document.getElementById('modalPresentationLoadChoice')
      };
    }

    // 彈窗通用開啟與關閉輔助函數 (解決全螢幕層級與 .modal-overlay.active 問題)
    openModal(modal) {
      if (!modal) return;
      const fsEl = document.fullscreenElement;
      if (fsEl && !fsEl.contains(modal)) {
        fsEl.appendChild(modal);
      }
      modal.classList.add('active');
      modal.style.display = 'flex';
    }

    closeModal(modal) {
      if (!modal) return;
      modal.classList.remove('active');
      modal.style.display = 'none';
    }

    // 綁定點擊與滑鼠互動
    bindEvents() {
      const { els } = this;
      if (!els.panel) return;

      // 老師端切換學生權限按鈕 (Item 1：是否開放同學參與題目回覆與切換簡報)
      if (els.btnToggleStudentPresentation) {
        els.btnToggleStudentPresentation.onclick = () => {
          if (!this.isTeacher()) return;
          this.studentCanUsePresentation = !this.studentCanUsePresentation;
          this.updatePermissionsUI();
          this.renderStudentInteraction();
          if (typeof db !== 'undefined') {
            db.ref('presentation/settings').update({
              studentCanUsePresentation: this.studentCanUsePresentation
            }).catch(() => {});
          }
          this.notify('權限更新', this.studentCanUsePresentation ? '已設定為「學生可以參與簡報中的互動」！' : '已設定為「僅老師操作簡報，同學不能參與簡報中的互動」。');
        };
      }

      // 開始/結束同步廣播 (圖 1)
      if (els.btnStartSync) {
        els.btnStartSync.onclick = () => this.toggleSyncPresentation();
      }

      // 新增純色頁 (圖 1：支援點擊展開背景顏色選擇浮窗)
      if (els.btnAddColor && els.colorPickerPopover) {
        els.btnAddColor.onclick = (e) => {
          e.stopPropagation();
          const isVisible = els.colorPickerPopover.style.display !== 'none';
          els.colorPickerPopover.style.display = isVisible ? 'none' : 'block';
        };
      } else if (els.btnAddColor) {
        els.btnAddColor.onclick = () => this.addColorSlide();
      }

      // 純色頁預設色票點擊事件
      const colorSwatches = document.querySelectorAll('.presentation-color-swatch-btn');
      colorSwatches.forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const color = btn.dataset.color || '#1e293b';
          this.addColorSlide(color);
          if (els.colorPickerPopover) els.colorPickerPopover.style.display = 'none';
        };
      });

      // 純色頁自訂底色確認按鈕
      if (els.btnConfirmCustomColor && els.customBgColorInput) {
        els.btnConfirmCustomColor.onclick = (e) => {
          e.stopPropagation();
          const color = els.customBgColorInput.value || '#1e293b';
          this.addColorSlide(color);
          if (els.colorPickerPopover) els.colorPickerPopover.style.display = 'none';
        };
      }

      // 新增圖片頁 (支援全螢幕狀態自動追蹤與恢復)
      if (els.btnAddImage && els.fileInputImage) {
        els.btnAddImage.onclick = () => {
          this.trackFullscreenBeforeFile();
          els.fileInputImage.click();
        };
        els.fileInputImage.onchange = (e) => {
          this.tryRestoreFullscreen();
          this.handleImageSlideUpload(e);
        };
      }

      // 新建簡報 (圖 2)
      if (els.btnSlideNew) {
        els.btnSlideNew.onclick = () => this.createNewPresentation();
      }

      // 上一頁 / 下一頁 (圖 2: 純箭頭)
      if (els.btnPrev) els.btnPrev.onclick = () => this.prevSlide();
      if (els.btnNext) els.btnNext.onclick = () => this.nextSlide();

      // 標註筆與雷射筆工具切換 (圖 2：標記工具提供多種常用顏色切換)
      if (els.btnToolPen) {
        els.btnToolPen.onclick = (e) => {
          e.stopPropagation();
          if (this.currentTool === 'pen') {
            if (els.penPalette) {
              const isVis = els.penPalette.style.display !== 'none';
              els.penPalette.style.display = isVis ? 'none' : 'flex';
            }
          } else {
            this.setTool('pen');
            if (els.penPalette) els.penPalette.style.display = 'flex';
          }
        };
      }

      // 標記筆選色按鈕事件
      const penPaletteBtns = document.querySelectorAll('.presentation-palette-color');
      penPaletteBtns.forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const color = btn.dataset.color || '#ef4444';
          this.setPenColor(color);
        };
      });

      // 點擊空白處自動關閉彈窗浮層
      document.addEventListener('click', (e) => {
        if (els.colorPickerPopover && !els.colorPickerPopover.contains(e.target) && e.target !== els.btnAddColor) {
          els.colorPickerPopover.style.display = 'none';
        }
        if (els.penPalette && !els.penPalette.contains(e.target) && !els.btnToolPen?.contains(e.target)) {
          els.penPalette.style.display = 'none';
        }
      });
      if (els.btnToolLaser) {
        els.btnToolLaser.onclick = (e) => {
          e.stopPropagation();
          const turnOn = this.currentTool !== 'laser';
          this.setTool(turnOn ? 'laser' : 'none');
          if (els.pointerPalette) els.pointerPalette.style.display = turnOn ? 'flex' : 'none';
        };
      }
      if (els.pointerPalette) {
        els.pointerPalette.querySelectorAll('[data-pointer]').forEach(btn => {
          btn.onclick = (e) => { e.stopPropagation(); this.setPointerStyle(btn.dataset.pointer); };
        });
        document.addEventListener('click', (e) => {
          if (!els.pointerPalette.contains(e.target) && !els.btnToolLaser?.contains(e.target)) els.pointerPalette.style.display = 'none';
        });
      }
      this.applyPointerStyle(this.pointerStyle);
      if (els.btnClearAnnotations) {
        els.btnClearAnnotations.onclick = () => this.clearAnnotations();
      }

      // 全螢幕切換
      if (els.btnFullscreen) {
        els.btnFullscreen.onclick = () => this.toggleFullscreen();
      }

      // 監聽全螢幕狀態切換事件，自動同步更新「最大化」/「恢復為視窗」按鈕文字與狀態
      document.addEventListener('fullscreenchange', () => this.updateFullscreenButtonUI());
      document.addEventListener('webkitfullscreenchange', () => this.updateFullscreenButtonUI());

      // 當使用者在全螢幕模式下開啟本機檔案選取器返回時，自動無縫維持或點擊恢復全螢幕
      window.addEventListener('focus', () => {
        if (this.wasFullscreenBeforeFile && !document.fullscreenElement) {
          this.tryRestoreFullscreen();
          const onNextClick = () => {
            if (this.wasFullscreenBeforeFile && !document.fullscreenElement) {
              this.tryRestoreFullscreen();
            }
            window.removeEventListener('click', onNextClick, true);
          };
          window.addEventListener('click', onNextClick, { capture: true, once: true });
        }
      });

      // 匯入/匯出按鈕 (Item 2)
      if (els.btnImportExport) {
        els.btnImportExport.onclick = () => this.openImportExportModal();
      }

      // 本頁設定按鈕 (Item 2)
      if (els.btnSettings) {
        els.btnSettings.onclick = () => this.openSlideSettingsModal();
      }

      // 重置提交
      if (els.btnResetSubmissions) {
        els.btnResetSubmissions.onclick = () => this.resetSubmissions();
      }

      // 縮圖九宮格總覽
      if (els.btnGridOverview) {
        els.btnGridOverview.onclick = () => this.openGridOverviewModal();
      }

      // 下載回應 CSV
      if (els.btnDownloadResponses) {
        els.btnDownloadResponses.onclick = () => this.downloadResponsesCsv();
      }

      // 比較選取同學作答 (圖 4)
      if (els.chkSelectAll) els.chkSelectAll.onchange = () => this.selectAllSubmissions(els.chkSelectAll.checked);
      if (els.btnAwardSelected) els.btnAwardSelected.onclick = () => this.awardSelected();
      if (els.btnCompareSubmissions) {
        els.btnCompareSubmissions.onclick = () => this.openComparisonModal();
      }

      // 學生端手繪作答工具列事件綁定 (圖 3)
      this.bindStudentDrawBarEvents();

      // 外部 URL 懸浮點擊
      if (els.urlBadge) {
        els.urlBadge.onclick = (e) => {
          e.preventDefault();
          this.openExternalUrlViewer();
        };
      }

      // 雲端教材庫點擊背景關閉
      const modalCloudBank = els.modalCloudBank || document.getElementById('modalPresentationCloudBank');
      if (modalCloudBank) {
        modalCloudBank.addEventListener('click', (e) => {
          if (e.target === modalCloudBank) {
            this.closeCloudBankModal();
          }
        });
      }

      // 匯入/匯出簡報彈窗點擊背景關閉 (需求 3)
      const modalImportExport = els.modalImportExport || document.getElementById('modalPresentationImportExport');
      if (modalImportExport) {
        modalImportExport.addEventListener('click', (e) => {
          if (e.target === modalImportExport) {
            this.closeImportExportModal();
          }
        });
      }

      // 載入教材授課模式選擇彈窗點擊背景關閉
      const modalLoadChoice = els.modalLoadChoice || document.getElementById('modalPresentationLoadChoice');
      if (modalLoadChoice) {
        modalLoadChoice.addEventListener('click', (e) => {
          if (e.target === modalLoadChoice) {
            this.closeLoadChoiceModal();
          }
        });
      }

      // 畫布繪製與雷射筆滑鼠事件
      this.bindCanvasEvents();
      this.bindStudentDrawCanvasEvents();

      // 分頁切換監聽：當開啟簡報分頁時，自動重新計算畫布與投影幕尺寸
      const presTabBtns = document.querySelectorAll('.menu-tab[data-target="panel-presentation"]');
      presTabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          setTimeout(() => {
            this.updatePermissionsUI();
            this.updateCanvasDimensions();
            this.render();
          }, 60);
        });
      });

      window.addEventListener('resize', () => {
        if (this.els.panel && (this.els.panel.classList.contains('active') || this.els.panel.style.display !== 'none')) {
          // 手機鍵盤會改變可視高度；尺寸更新不可重建正在輸入的作答欄位。
          this.updateCanvasDimensions();
        }
      });

      window.addEventListener('orientationchange', () => {
        setTimeout(() => {
          if (this.els.panel && (this.els.panel.classList.contains('active') || this.els.panel.style.display !== 'none')) {
            this.updateCanvasDimensions();
            this.render();
          }
        }, 120);
        setTimeout(() => {
          if (this.els.panel && (this.els.panel.classList.contains('active') || this.els.panel.style.display !== 'none')) {
            this.updateCanvasDimensions();
          }
        }, 380);
      });

      if (typeof ResizeObserver !== 'undefined' && this.els.stageWrapper) {
        this._stageResizeObserver = new ResizeObserver(() => {
          if (this.els.panel && (this.els.panel.classList.contains('active') || this.els.panel.style.display !== 'none')) {
            this.updateCanvasDimensions();
          }
        });
        this._stageResizeObserver.observe(this.els.stageWrapper);
      }

      // 鍵盤左右鍵快捷切換頁面
      window.addEventListener('keydown', (e) => {
        if (!els.panel || !els.panel.classList.contains('active')) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
          e.preventDefault();
          this.nextSlide();
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          this.prevSlide();
        }
      });
    }

    // 權限 UI 更新 (需求 1：僅老師可進行 vs 同學可操作)
    updatePermissionsUI() {
      const { els } = this;
      const teacher = Boolean(this.isTeacher() && (!this.isRemoteBroadcastingActive || this.localIsHost));

      // 老師專用開關按鈕 / 學生端唯讀狀態提示 (遵循 AGENTS.md 師生權限隔離與透明化)
      if (els.btnToggleStudentPresentation) {
        els.btnToggleStudentPresentation.style.display = 'inline-flex';
        if (teacher) {
          els.btnToggleStudentPresentation.classList.remove('is-student-readonly');
          if (this.studentCanUsePresentation) {
            els.btnToggleStudentPresentation.classList.add('is-active');
            els.btnToggleStudentPresentation.classList.remove('is-inactive');
            els.btnToggleStudentPresentation.innerHTML = '<span>🔓 學生可以參與簡報中的互動</span>';
            els.btnToggleStudentPresentation.title = '點擊切換：目前設定學生可以參與簡報中的互動';
          } else {
            els.btnToggleStudentPresentation.classList.remove('is-active');
            els.btnToggleStudentPresentation.classList.add('is-inactive');
            els.btnToggleStudentPresentation.innerHTML = '<span>🔒 僅老師操作簡報，同學不能參與簡報中的互動</span>';
            els.btnToggleStudentPresentation.title = '點擊切換：目前設定僅老師操作簡報，同學不能參與簡報中的互動';
          }
        } else {
          // 學生端相同位置維持顯示狀態，但設為唯讀不可修改 (.is-student-readonly)
          els.btnToggleStudentPresentation.classList.add('is-student-readonly');
          if (this.studentCanUsePresentation) {
            els.btnToggleStudentPresentation.classList.add('is-active');
            els.btnToggleStudentPresentation.classList.remove('is-inactive');
            els.btnToggleStudentPresentation.innerHTML = '<span>🔓 學生可以參與簡報中的互動</span>';
            els.btnToggleStudentPresentation.title = '目前設定：學生可以參與簡報中的互動';
          } else {
            els.btnToggleStudentPresentation.classList.remove('is-active');
            els.btnToggleStudentPresentation.classList.add('is-inactive');
            els.btnToggleStudentPresentation.innerHTML = '<span>🔒 僅老師操作簡報，同學不能參與簡報中的互動</span>';
            els.btnToggleStudentPresentation.title = '目前設定：僅老師操作簡報，同學不能參與簡報中的互動';
          }
        }
      }

      // 老師專屬管理/編輯功能：只有老師可見，學生永遠不可見
      const teacherDisplay = teacher ? 'inline-flex' : 'none';
      if (els.btnSlideNew) els.btnSlideNew.style.display = teacherDisplay;
      if (els.btnAddColor) els.btnAddColor.style.display = teacherDisplay;
      if (els.btnAddImage) els.btnAddImage.style.display = teacherDisplay;
      if (els.btnStartSync) els.btnStartSync.style.display = teacherDisplay;
      if (els.btnToolPen) els.btnToolPen.style.display = teacherDisplay;
      if (els.btnToolLaser) els.btnToolLaser.style.display = teacherDisplay;
      if (els.btnClearAnnotations) els.btnClearAnnotations.style.display = teacherDisplay;
      if (els.btnSettings) els.btnSettings.style.display = teacherDisplay;
      if (els.btnCloudBank) els.btnCloudBank.style.display = teacherDisplay;
      if (els.btnImportExport) els.btnImportExport.style.display = teacherDisplay;
      if (els.btnResetSubmissions) els.btnResetSubmissions.style.display = teacherDisplay;
      const purgeBtn = document.getElementById('btnSlidePurgeCache');
      if (purgeBtn) purgeBtn.style.display = teacherDisplay;

      // 右側作答即時管理側欄：只有老師可見
      const expandRight = document.getElementById('btnExpandRightSidebar');
      if (els.rightSidebar) {
        if (!teacher) {
          els.rightSidebar.style.display = 'none';
          if (expandRight) expandRight.style.display = 'none';
        } else {
          els.rightSidebar.style.display = 'flex';
          if (expandRight) {
            expandRight.style.display = els.rightSidebar.classList.contains('is-collapsed') ? 'inline-flex' : 'none';
          }
        }
      }
      const expandLeft = document.getElementById('btnExpandLeftSidebar');
      const leftSidebar = document.getElementById('presentationLeftSidebar');
      if (leftSidebar && expandLeft) {
        expandLeft.style.display = leftSidebar.classList.contains('is-collapsed') ? 'inline-flex' : 'none';
      }

      // 若學生且老師未廣播時，畫面呈現提示
      if (!teacher && !this.isPresenting) {
        if (els.emptyHint) {
          els.emptyHint.innerHTML = `
            <span style="font-size: 38px;">📺</span>
            <span style="font-weight: 700; color: var(--text-secondary); font-size: 16px;">目前尚無進行中的同步簡報</span>
            <span style="font-size: 14px; color: var(--text-muted);">當老師開啟同步簡報時，畫面將自動同步於此播放</span>
          `;
          els.emptyHint.style.display = 'flex';
        }
        if (els.screenBg) els.screenBg.style.display = 'none';
      }

      // 翻頁控制：若為學生且處於「僅老師操作簡報」模式，鎖定翻頁；若「學生可以參與簡報中的互動」，允許同學自由點閱與切換
      const isStudentPageLocked = !teacher && this.isRemoteBroadcastingActive && !this.studentCanUsePresentation;
      if (isStudentPageLocked) {
        if (els.btnPrev) {
          els.btnPrev.disabled = true;
          els.btnPrev.style.opacity = '0.4';
          els.btnPrev.style.cursor = 'not-allowed';
          els.btnPrev.title = '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」，簡報頁面由老師統一控制';
        }
        if (els.btnNext) {
          els.btnNext.disabled = true;
          els.btnNext.style.opacity = '0.4';
          els.btnNext.style.cursor = 'not-allowed';
          els.btnNext.title = '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」，簡報頁面由老師統一控制';
        }
        if (els.btnGridOverview) {
          els.btnGridOverview.disabled = true;
          els.btnGridOverview.style.opacity = '0.4';
          els.btnGridOverview.style.cursor = 'not-allowed';
          els.btnGridOverview.title = '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」';
        }
        if (els.thumbnailsList) {
          els.thumbnailsList.classList.add('is-sync-locked');
        }
      } else {
        if (els.btnPrev) {
          els.btnPrev.disabled = false;
          els.btnPrev.style.opacity = '1';
          els.btnPrev.style.cursor = 'pointer';
          els.btnPrev.title = '上一頁';
        }
        if (els.btnNext) {
          els.btnNext.disabled = false;
          els.btnNext.style.opacity = '1';
          els.btnNext.style.cursor = 'pointer';
          els.btnNext.title = '下一頁';
        }
        if (els.btnGridOverview) {
          els.btnGridOverview.disabled = false;
          els.btnGridOverview.style.opacity = '1';
          els.btnGridOverview.style.cursor = 'pointer';
          els.btnGridOverview.title = '所有投影片總覽';
        }
        if (els.thumbnailsList) {
          els.thumbnailsList.classList.remove('is-sync-locked');
        }
      }
    }

    // 更新標註畫布的尺寸使其與螢幕精確對齊 (修正行動裝置橫向與直向維持嚴格 16:9 比例，並確保翻頁時重繪清除舊標記)
    updateCanvasDimensions() {
      const { stageWrapper, screen, annotationCanvas, studentDrawCanvas } = this.els;
      if (!screen || !annotationCanvas) return;

      if (stageWrapper) {
        const style = window.getComputedStyle(stageWrapper);
        const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
        const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
        const availW = Math.max(0, stageWrapper.clientWidth - padX);
        const availH = Math.max(0, stageWrapper.clientHeight - padY);
        const isMobile = window.innerWidth <= 900;
        const isLandscape = window.innerWidth > window.innerHeight;

        if (availW > 0) {
          let targetW = availW;
          let targetH = Math.round(availW * 9 / 16);

          if (!isMobile && availH > 40) {
            const maxH = Math.max(120, availH - 12);
            if (targetH > maxH) {
              targetH = maxH;
              targetW = Math.round(targetH * 16 / 9);
            }
          } else if (isMobile && isLandscape) {
            const maxLandscapeH = Math.max(140, Math.min(availH > 80 ? availH - 8 : window.innerHeight - 100, window.innerHeight - 96));
            if (targetH > maxLandscapeH) {
              targetH = maxLandscapeH;
              targetW = Math.round(targetH * 16 / 9);
            }
          }

          screen.style.width = `${targetW}px`;
          screen.style.height = `${targetH}px`;
        }
      }

      const w = screen.clientWidth || Math.round( screen.getBoundingClientRect().width );
      const h = screen.clientHeight || Math.round( screen.getBoundingClientRect().height );
      if (w > 0 && h > 0) {
        if (annotationCanvas.width !== w || annotationCanvas.height !== h) {
          annotationCanvas.width = w;
          annotationCanvas.height = h;
        }
        this.redrawAnnotations();

        if (studentDrawCanvas) {
          if (studentDrawCanvas.width !== w || studentDrawCanvas.height !== h) {
            studentDrawCanvas.width = w;
            studentDrawCanvas.height = h;
          }
          this.redrawStudentDrawCanvas();
        }
      }
    }

    // 套用簡報畫面的雙指縮放與平移 Transform (Item 6)
    applySlideZoomTransform() {
      const { screen, screenBg, annotationCanvas, studentDrawCanvas } = this.els;
      if (!screen) return;
      const targets = [screenBg, annotationCanvas, studentDrawCanvas].filter(Boolean);
      if (this.slideZoom <= 1.02) {
        this.slideZoom = 1;
        this.slidePanX = 0;
        this.slidePanY = 0;
        targets.forEach(el => {
          el.style.transformOrigin = '0 0';
          el.style.transform = '';
        });
      } else {
        const w = screen.clientWidth || 320;
        const h = screen.clientHeight || 180;
        const minX = w - w * this.slideZoom;
        const minY = h - h * this.slideZoom;
        this.slidePanX = Math.min(0, Math.max(minX, this.slidePanX));
        this.slidePanY = Math.min(0, Math.max(minY, this.slidePanY));
        const tf = `translate(${this.slidePanX}px, ${this.slidePanY}px) scale(${this.slideZoom})`;
        targets.forEach(el => {
          el.style.transformOrigin = '0 0';
          el.style.transform = tf;
        });
      }
    }

    resetSlideZoom() {
      this.slideZoom = 1;
      this.slidePanX = 0;
      this.slidePanY = 0;
      this.applySlideZoomTransform();
    }

    // 畫布繪圖與雷射筆滑鼠/觸控事件 (同時支援行動裝置雙指縮放簡報畫面)
    bindCanvasEvents() {
      const { screen, annotationCanvas } = this.els;
      if (!screen || !annotationCanvas) return;

      let isOneFingerPanning = false;
      let panLastPt = { x: 0, y: 0 };
      let pinchStartDist = 0;
      let pinchStartZoom = 1;
      let pinchLastMid = { x: 0, y: 0 };

      const getDistAndMid = (t0, t1) => {
        const dx = t1.clientX - t0.clientX;
        const dy = t1.clientY - t0.clientY;
        return {
          dist: Math.hypot(dx, dy) || 1,
          midX: (t0.clientX + t1.clientX) / 2,
          midY: (t0.clientY + t1.clientY) / 2
        };
      };

      const getRatioPos = (e) => {
        const rect = screen.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const zoom = this.slideZoom || 1;
        const panX = this.slidePanX || 0;
        const panY = this.slidePanY || 0;
        const localX = (clientX - rect.left - panX) / zoom;
        const localY = (clientY - rect.top - panY) / zoom;
        const rx = Math.max(0, Math.min(1, localX / rect.width));
        const ry = Math.max(0, Math.min(1, localY / rect.height));
        return { rx, ry };
      };

      const onPointerDown = (e) => {
        if (this.isSlidePinching) return;
        if (this.currentTool === 'none' || !this.canControlPresentation()) return;
        this.updateCanvasDimensions();
        const { rx, ry } = getRatioPos(e);

        if (this.currentTool === 'pen') {
          this.isDrawing = true;
          this.currentStroke = {
            color: this.penColor || '#ef4444',
            width: this.penWidth || 4,
            points: [[rx, ry]]
          };
          this.drawCurrentStroke();
        } else if (this.currentTool === 'laser') {
          this.updateLaserPointer(rx, ry, true);
          this.broadcastLaser(rx, ry, true);
        }
      };

      const onPointerMove = (e) => {
        if (this.isSlidePinching) return;
        if (this.currentTool === 'none' || !this.canControlPresentation()) return;
        const { rx, ry } = getRatioPos(e);

        if (this.currentTool === 'laser') {
          this.updateLaserPointer(rx, ry, true);
          this.broadcastLaser(rx, ry, true);
        } else if (this.currentTool === 'pen' && this.isDrawing && this.currentStroke) {
          this.currentStroke.points.push([rx, ry]);
          this.drawCurrentStroke();
        }
      };

      const onPointerUp = () => {
        if (this.isDrawing && this.currentStroke) {
          this.isDrawing = false;
          const slide = this.getCurrentSlide();
          if (slide) {
            if (!this.annotations[slide.id]) this.annotations[slide.id] = [];
            this.annotations[slide.id].push(this.currentStroke);
            this.broadcastAnnotations(slide.id);
            if (this.draft) this.draft.schedule();
          }
          this.currentStroke = null;
        }
      };

      const onPointerLeave = () => {
        onPointerUp();
        if (this.currentTool === 'laser') {
          this.updateLaserPointer(0, 0, false);
          this.broadcastLaser(0, 0, false);
        }
      };

      screen.addEventListener('mousedown', onPointerDown);
      screen.addEventListener('mousemove', onPointerMove);
      window.addEventListener('mouseup', onPointerUp);
      screen.addEventListener('mouseleave', onPointerLeave);

      screen.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length >= 2) {
          e.preventDefault();
          this.isSlidePinching = true;
          isOneFingerPanning = false;
          if (this.isDrawing && this.currentStroke && this.currentStroke.points.length <= 5) {
            this.isDrawing = false;
            this.currentStroke = null;
            this.redrawAnnotations();
          }
          if (this.isStudentDrawing && this.studentDrawStrokes && this.studentDrawStrokes.length > 0) {
            const lastS = this.studentDrawStrokes[this.studentDrawStrokes.length - 1];
            if (lastS && lastS.points && lastS.points.length <= 5) {
              this.studentDrawStrokes.pop();
              this.redrawStudentDrawCanvas();
            }
            this.isStudentDrawing = false;
          }
          const info = getDistAndMid(e.touches[0], e.touches[1]);
          pinchStartDist = info.dist;
          pinchStartZoom = this.slideZoom || 1;
          pinchLastMid = { x: info.midX, y: info.midY };
          return;
        }
        const slide = this.getCurrentSlide();
        const isDrawModeActive = slide && Array.isArray(slide.questions) && slide.questions.some(q => q.type === 'draw');
        if (this.slideZoom > 1.02 && this.currentTool === 'none' && !isDrawModeActive && e.touches && e.touches.length === 1) {
          isOneFingerPanning = true;
          panLastPt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          return;
        }
        if (this.currentTool !== 'none') e.preventDefault();
        onPointerDown(e);
      }, { passive: false });

      screen.addEventListener('touchmove', (e) => {
        if (this.isSlidePinching && e.touches && e.touches.length >= 2) {
          e.preventDefault();
          const info = getDistAndMid(e.touches[0], e.touches[1]);
          const rect = screen.getBoundingClientRect();
          const cx = info.midX - rect.left;
          const cy = info.midY - rect.top;

          this.slidePanX += (info.midX - pinchLastMid.x);
          this.slidePanY += (info.midY - pinchLastMid.y);
          pinchLastMid = { x: info.midX, y: info.midY };

          const newZoom = Math.max(1, Math.min(4, pinchStartZoom * (info.dist / pinchStartDist)));
          const factor = newZoom / (this.slideZoom || 1);
          this.slidePanX = cx - (cx - this.slidePanX) * factor;
          this.slidePanY = cy - (cy - this.slidePanY) * factor;
          this.slideZoom = newZoom;
          this.applySlideZoomTransform();
          return;
        }
        if (isOneFingerPanning && e.touches && e.touches.length === 1 && this.slideZoom > 1.02) {
          e.preventDefault();
          const dx = e.touches[0].clientX - panLastPt.x;
          const dy = e.touches[0].clientY - panLastPt.y;
          panLastPt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          this.slidePanX += dx;
          this.slidePanY += dy;
          this.applySlideZoomTransform();
          return;
        }
        if (this.currentTool !== 'none') e.preventDefault();
        onPointerMove(e);
      }, { passive: false });

      screen.addEventListener('touchend', (e) => {
        if (!e.touches || e.touches.length === 0) {
          isOneFingerPanning = false;
          if (this.isSlidePinching) {
            setTimeout(() => { this.isSlidePinching = false; }, 60);
          }
          this.applySlideZoomTransform();
        }
        onPointerUp();
      }, { passive: true });
    }

    // 初始化 Firebase 同步監聽
    initFirebase() {
      if (typeof db === 'undefined') {
        console.warn('Firebase db is undefined. Presentation runs smoothly in local mode.');
        return;
      }

      const presRef = db.ref('presentation');

      // 0. 監聽全域權限設定 (Item 1)
      presRef.child('settings').on('value', (snap) => {
        const val = snap.val();
        if (val) {
          if (typeof val.studentCanUsePresentation === 'boolean') {
            this.studentCanUsePresentation = val.studentCanUsePresentation;
            this.updatePermissionsUI();
            this.renderStudentInteraction();
          }
        }
      });

      // 1. 監聽簡報同步狀態與當前頁 (極致輕量：僅傳遞 ~100 bytes 狀態，不含大圖)
      presRef.child('live').on('value', (snap) => this.handleLiveState(snap.val()));
    }

    handleLiveState(data) {
      if (!data) return;
      this._lastLive = data;
      this.asyncOpen = Boolean(data.asyncSlides);

      const myUser = this.getUserInfo();
      // 檢查廣播資料是否在 25 分鐘之內活躍更新 (避免過期舊廣播遺留卡住)
      const isFresh = Boolean(data.updatedAt && (Date.now() - data.updatedAt < 1500000));
      const isBroadcastingNow = Boolean(data.isPresenting && isFresh);
      const isAnotherHost = data.hostUid && data.hostUid !== myUser.uid;

      if (!isBroadcastingNow) {
        // 目前無有效廣播中：立即卸載即時監聽器，防止閒置背景全量下載
        this.isRemoteBroadcastingActive = false;
        if (this.isPresenting && (isAnotherHost || !data.isPresenting)) {
          this.isPresenting = false;
        }
        this.detachLivePresentationListeners();
        if (!this.asyncOpen || !this.isTeacher()) this.detachSubmissionsListener();
        // 剛才跟隨的是另一台裝置的簡報（不含正解）：改回自己的暫存，避免覆蓋
        if (this.slidesFromRemote && this.isTeacher()) {
          this.clearLocalSlides();
          this.render();
          if (window.app?.activeTabId === 'panel-presentation') this.draft?.ensureLoaded();
        }
        this.watchAsyncSubmissions();

        // 老師端在無活躍廣播時，自動偵測並清理舊的雲端大檔殘留 (釋放資料庫儲存空間)
        if (this.isTeacher() && !this.isPresenting && !this._initialStaleCleaned) {
          this._initialStaleCleaned = true;
          setTimeout(() => {
            if (!this.isPresenting && !this.isRemoteBroadcastingActive) {
              this.cleanUpOrphanedPresentationData(false);
            }
          }, 1200);
        }
      } else {
        // 當前有活躍廣播
        const isMyBroadcast = Boolean((data.hostUid && data.hostUid === myUser.uid) || this.localIsHost);
        if (this.isTeacher()) {
          if (isMyBroadcast || !data.hostUid || data.hostUid === myUser.uid) {
            this.isPresenting = true;
            this.isRemoteBroadcastingActive = false;
            this.markAsHost();
            // 主持人掛載 submissions 監聽以收取學生作答
            this.attachSubmissionsListener();
          } else {
            // 另一位老師正在廣播
            this.isRemoteBroadcastingActive = true;
            this.isPresenting = false;
            this.remoteCurrentSlideId = data.currentSlideId || null;
            this.attachLivePresentationListeners();
          }
        } else {
          // 學生端：跟隨老師同步廣播，按需掛載監聽器 (學生端絕不掛載 submissions，節省巨大頻寬)
          if (!this.isRemoteBroadcastingActive) { this.submissions = {}; this.results = {}; } // 新一次同步，重新計算自己是否已提交
          this.isRemoteBroadcastingActive = true;
          this.isPresenting = true;
          this.attachLivePresentationListeners();

          if (window.app && typeof window.app.switchToTab === 'function') {
            if (window.app.activeTabId !== 'panel-presentation') {
              window.app.switchToTab('panel-presentation');
            }
          }
          this.remoteCurrentSlideId = data.currentSlideId || null;
          const remoteIndex = this.resolveRemoteSlideIndex(data);
          if (remoteIndex !== this.currentSlideIndex) {
            this.currentSlideIndex = remoteIndex;
            this.onSlideChanged();
          }
        }
      }
      this.updateSyncButtonUI();
      this.updatePermissionsUI();
    }

    // 動態掛載學生端即時監聽器 (僅在廣播中掛載，結束時卸載)
    attachLivePresentationListeners() {
      if (this._isLiveListenersAttached || typeof db === 'undefined') return;
      this._isLiveListenersAttached = true;
      const presRef = db.ref('presentation');

      this._onSlidesChange = (snap) => {
        const cloudSlides = snap.val();
        if (cloudSlides && Array.isArray(cloudSlides) && this.isRemoteBroadcastingActive) {
          this.remoteSlideSource = cloudSlides;
          this.slidesFromRemote = true;
          this.applyRemoteSlideOrder();
        }
      };

      this._onLaserChange = (snap) => {
        const laser = snap.val();
        if (this.isRemoteBroadcastingActive && laser) {
          if (laser.style && PresentationManager.POINTER_STYLES[laser.style]) this.applyPointerStyle(laser.style);
          this.updateLaserPointer(laser.rx, laser.ry, laser.active);
        }
      };

      this._onAnnotationsChange = (snap) => {
        const annots = snap.val();
        this.annotations = annots || {};
        this.redrawAnnotations();
      };

      this._onSlideOrderChange = snap => { this.remoteSlideOrder = snap.val() || []; this.applyRemoteSlideOrder(); };
      this._onResultsChange = snap => {
        const previous = this.results;
        this.results = snap.val() || {};
        // 剛公佈的頁面：展開結果，並取得自己的作答（重新整理後本機沒有記錄）
        const added = Object.keys(this.results).filter(id => !previous[id]);
        if (added.length) { this.isStudentCollapsed = false; added.forEach(id => this.loadMyAnswers(id)); }
        this.render();
      };
      presRef.child('results').on('value', this._onResultsChange);
      presRef.child('slideOrder').on('value', this._onSlideOrderChange);
      presRef.child('slides').on('value', this._onSlidesChange);
      presRef.child('laser').on('value', this._onLaserChange);
      presRef.child('annotations').on('value', this._onAnnotationsChange);
    }

    // 卸載學生端即時監聽器
    detachLivePresentationListeners() {
      if (!this._isLiveListenersAttached || typeof db === 'undefined') return;
      this._isLiveListenersAttached = false;
      const presRef = db.ref('presentation');
      if (this._onResultsChange) presRef.child('results').off('value', this._onResultsChange);
      if (this._onSlideOrderChange) presRef.child('slideOrder').off('value', this._onSlideOrderChange);
      this.remoteSlideSource = null; this.remoteSlideOrder = []; this.remoteCurrentSlideId = null;
      if (this._onSlidesChange) presRef.child('slides').off('value', this._onSlidesChange);
      if (this._onLaserChange) presRef.child('laser').off('value', this._onLaserChange);
      if (this._onAnnotationsChange) presRef.child('annotations').off('value', this._onAnnotationsChange);
    }

    // 結束同步後仍開放作答的頁面：老師停留在簡報分頁時繼續接收
    watchAsyncSubmissions() {
      if (this.asyncOpen && this.isTeacher() && window.app?.activeTabId === 'panel-presentation') this.attachSubmissionsListener();
    }

    // 老師端專用：掛載學生作答回傳監聽器
    attachSubmissionsListener() {
      if (!this.isTeacher() || this._isSubmissionsListenerAttached || typeof db === 'undefined') return;
      this._isSubmissionsListenerAttached = true;
      const presRef = db.ref('presentation');

      this._onSubmissionsChange = (snap) => {
        this.submissions = snap.val() || {};
        this.renderSubmissionsSidebar();
        // 公佈前一刻送達的作答也要計入；等目前的畫面更新完成後再寫入
        Promise.resolve().then(() => this.refreshResults());
      };

      presRef.child('submissions').on('value', this._onSubmissionsChange);
    }

    // 老師端專用：卸載學生作答回傳監聽器
    detachSubmissionsListener() {
      if (!this._isSubmissionsListenerAttached || typeof db === 'undefined') return;
      this._isSubmissionsListenerAttached = false;
      const presRef = db.ref('presentation');
      if (this._onSubmissionsChange) presRef.child('submissions').off('value', this._onSubmissionsChange);
    }

    // 清理雲端簡報暫存空間 (一鍵清除 40MB+ 大檔與歷史作答，釋放 Firebase 頻寬與儲存空間)
    cleanUpOrphanedPresentationData(showConfirm = true) {
      if (typeof db === 'undefined' || !this.isTeacher()) return;

      const doClean = () => {
        // 結束同步後仍開放作答的頁面：自動清理時保留作答，手動清理才一併刪除
        const keepAnswers = !showConfirm && this.asyncOpen;
        const asyncSlides = keepAnswers ? this._lastLive?.asyncSlides : null;
        db.ref('presentation/slides').remove().catch(() => {});
        db.ref('presentation/slideOrder').remove().catch(() => {});
        db.ref('presentation/results').remove().catch(() => {});
        if (!keepAnswers) db.ref('presentation/submissions').remove().catch(() => {});
        db.ref('presentation/annotations').remove().catch(() => {});
        db.ref('presentation/laser').remove().catch(() => {});
        if (!this.isPresenting) {
          db.ref('presentation/live').set({
            isPresenting: false,
            currentSlideIndex: 0,
            hostUid: '',
            hostName: '',
            asyncSlides: asyncSlides || null,
            updatedAt: Date.now()
          }).catch(() => {});
        }
        if (showConfirm) {
          this.notify('🧹 清理完成', '已清理 Firebase 雲端簡報暫存，大幅釋放資料庫頻寬與儲存空間！');
        }
      };

      if (showConfirm) {
        if (window.app && typeof window.app.showConfirmModal === 'function') {
          window.app.showConfirmModal(
            '🧹',
            '清理雲端簡報暫存',
            '確定要清理 Firebase 雲端簡報暫存嗎？這將刪除目前雲端殘留的投影片大圖與作答暫存，立即釋放資料庫空間與流量（不會影響本機目前編輯內容）。',
            doClean
          );
        } else {
          doClean();
        }
      } else {
        doClean();
      }
    }

    // 廣播滑鼠指標位置與樣式 (節流 65ms 與微動略過，大幅減少高頻小封包)
    broadcastLaser(rx, ry, active) {
      if (!this.canBroadcast()) return;
      const now = Date.now();
      if (active) {
        if (now - this.lastLaserBroadcast < 65) return;
        if (typeof this.lastLaserRx === 'number') {
          const dist = Math.hypot(rx - this.lastLaserRx, ry - this.lastLaserRy);
          if (dist < 0.005) return; // 微小抖動略過發送
        }
      } else {
        if (this.lastLaserActive === false) return;
      }

      this.lastLaserBroadcast = now;
      this.lastLaserRx = rx;
      this.lastLaserRy = ry;
      this.lastLaserActive = active;

      db.ref('presentation/laser').set({
        rx: Math.round(rx * 1000) / 1000,
        ry: Math.round(ry * 1000) / 1000,
        active,
        style: this.pointerStyle || 'hand',
        ts: now
      }).catch(() => {});
    }

    // 廣播繪圖標註
    broadcastAnnotations(slideId) {
      if (!this.canBroadcast()) return;
      db.ref(`presentation/annotations/${slideId}`).set(this.annotations[slideId] || []).catch(() => {});
    }

    // 廣播狀態；asyncSlides 為結束同步後仍開放作答的頁面
    liveState() {
      const user = this.getUserInfo();
      const open = this.slides.filter(slide => slide.allowAsyncAnswer && !this.results[slide.id] && /^[^.#$/[\]]+$/.test(slide.id || ''));
      return {
        isPresenting: this.isPresenting,
        currentSlideIndex: this.currentSlideIndex,
        currentSlideId: this.getCurrentSlide()?.id || null,
        hostUid: this.isPresenting ? user.uid : '',
        hostName: this.isPresenting ? user.name : '',
        asyncSlides: open.length ? Object.fromEntries(open.map(slide => [slide.id, true])) : null,
        updatedAt: Date.now()
      };
    }

    // 傳給全班的投影片不含題目正解
    broadcastSlides() {
      const slides = this.slides.map(slide => Array.isArray(slide.questions)
        ? { ...slide, questions: slide.questions.map(({ correctAnswer, ...question }) => question) }
        : slide);
      try {
        db.ref('presentation').update({ slides, slideOrder: slides.map(slide => slide.id) }).catch(err => console.warn('Slide sync warning:', err));
      } catch (e) {
        console.warn('Cannot write full slides to Firebase:', e);
      }
    }

    // 廣播當前簡報狀態給全班 (極速優化：翻頁時僅同步頁碼，僅增刪頁時才傳輸完整投影片)
    broadcastLiveState(syncSlides = false) {
      if (!this.canBroadcast()) return;
      db.ref('presentation/live').set(this.liveState()).catch(err => console.warn('broadcastLiveState error:', err));
      if (syncSlides && this.slides.length > 0) this.broadcastSlides();
    }

    // 開啟同步廣播
    startSyncPresentation() {
      if (!this.markAsHost()) return;
      if (this.slides.length === 0) {
        this.notify('提示', '請先新增至少一頁簡報才能開始同步！');
        return;
      }

      this.isPresenting = true;
      this.results = {};
      this.awarded = {};
      this.correctRewarded = {};
      this.attachSubmissionsListener();

      if (typeof db !== 'undefined') {
        db.ref('presentation/results').remove().catch(() => {});
        const liveRef = db.ref('presentation/live');
        liveRef.set(this.liveState()).catch(err => {
          console.warn('startSyncPresentation error:', err);
          this.notify('同步失敗', '無法開始同步簡報，請檢查網路，或重新登入管理後台後再試一次。');
        });
        // 離線自動解除廣播：關閉分頁或斷線時將 isPresenting 標記為 false
        liveRef.child('isPresenting').onDisconnect().set(false);
        this.broadcastSlides();
      }

      this.updateSyncButtonUI();
      this.updatePermissionsUI();
      this.notify('🎉 同步簡報已開啟', '全班學生畫面將自動同步顯示當前簡報！');
    }

    // 結束同步廣播 (圖 1：確實停止廣播並清理狀態)
    stopSyncPresentation() {
      if (!this.markAsHost()) return;
      this.isPresenting = false;

      if (typeof db !== 'undefined') {
        const live = this.liveState();
        this.asyncOpen = Boolean(live.asyncSlides);
        this._lastLive = live;
        db.ref('presentation/live').set(live).catch(err => console.warn('stopSyncPresentation error:', err));

        // 結束同步時清空雲端的投影片與作答，釋放空間；仍開放作答的頁面保留作答
        this.cleanUpOrphanedPresentationData(false);
      }

      this.detachLivePresentationListeners();
      if (!this.asyncOpen) this.detachSubmissionsListener();
      this.watchAsyncSubmissions();
      this.updateSyncButtonUI();
      this.updatePermissionsUI();
      this.render();
      this.notify('🏁 同步簡報已結束', this.asyncOpen ? '已關閉學生跟隨同步；設定為「非同步亦開放作答」的頁面仍可繼續作答。' : '已關閉學生跟隨同步，並釋放雲端暫存頻寬。');
    }

    // 切換開始/結束同步簡報 (圖 1)
    toggleSyncPresentation() {
      if (this.isPresenting) {
        this.stopSyncPresentation();
      } else {
        this.startSyncPresentation();
      }
    }

    // 更新同步按鈕狀態外觀
    updateSyncButtonUI() {
      const btn = this.els.btnStartSync;
      const badge = this.els.liveBadge;
      if (!btn) return;

      if (this.isPresenting) {
        btn.classList.add('is-active');
        btn.innerHTML = '<span>🏁 結束簡報</span>';
        if (badge) badge.style.display = 'inline-flex';
      } else {
        btn.classList.remove('is-active');
        btn.innerHTML = '<span>🎉 開始同步簡報</span>';
        if (badge) badge.style.display = 'none';
      }
    }

    // 設定標記筆色彩 (圖 2)
    setPenColor(color) {
      this.penColor = color;
      if (this.els.penColorDot) {
        this.els.penColorDot.style.backgroundColor = color;
      }
      const btns = document.querySelectorAll('.presentation-palette-color');
      btns.forEach(btn => {
        btn.classList.toggle('is-selected', btn.dataset.color === color);
      });
    }

    // 設定當前標註工具 ('none' | 'pen' | 'laser')
    setTool(tool) {
      this.currentTool = tool;
      const { btnToolPen, btnToolLaser, annotationCanvas, screen, penPalette } = this.els;

      if (btnToolPen) btnToolPen.classList.toggle('active', tool === 'pen');
      if (btnToolLaser) btnToolLaser.classList.toggle('active', tool === 'laser');

      if (annotationCanvas) {
        annotationCanvas.classList.toggle('interactive', tool === 'pen');
      }
      if (screen) {
        screen.style.cursor = tool === 'laser' ? 'none' : (tool === 'pen' ? 'crosshair' : 'default');
      }

      if (tool !== 'pen' && penPalette) {
        penPalette.style.display = 'none';
      }

      if (tool !== 'laser') {
        this.updateLaserPointer(0, 0, false);
        this.broadcastLaser(0, 0, false);
        if (this.els.pointerPalette) this.els.pointerPalette.style.display = 'none';
      }
    }

    // 套用滑鼠指標樣式：更換圖片並讓指尖／箭尖對準實際位置
    applyPointerStyle(style) {
      const conf = PresentationManager.POINTER_STYLES[style] || PresentationManager.POINTER_STYLES.hand;
      const { laserDot, laserImg, pointerPalette } = this.els || {};
      if (laserImg) {
        if (!laserImg.getAttribute('src') || !laserImg.getAttribute('src').endsWith(conf.src)) laserImg.src = conf.src;
        laserImg.style.width = `${conf.width}px`;
      }
      if (laserDot) laserDot.style.transform = `translate(${-conf.width * conf.hx}px, ${-conf.width * conf.ratio * conf.hy}px)`;
      if (pointerPalette) {
        pointerPalette.querySelectorAll('[data-pointer]').forEach(btn => {
          const on = btn.dataset.pointer === style;
          btn.classList.toggle('is-selected', on); btn.setAttribute('aria-pressed', String(on));
        });
      }
    }

    // 老師切換指標樣式：記住選擇，同步廣播給學生
    setPointerStyle(style) {
      if (!PresentationManager.POINTER_STYLES[style]) return;
      this.pointerStyle = style;
      try { window.boardStorage?.local?.setItem('presentation_pointer_style', style); } catch (_) {}
      this.applyPointerStyle(style);
      if (this.currentTool !== 'laser') this.setTool('laser');
      if (this.isPresenting && typeof db !== 'undefined' && this.lastLaserActive) {
        db.ref('presentation/laser/style').set(style).catch(() => {});
      }
    }

    // 更新滑鼠指標位置
    updateLaserPointer(rx, ry, active) {
      const dot = this.els.laserDot;
      if (!dot) return;

      if (!active) {
        dot.style.display = 'none';
        return;
      }

      dot.style.display = 'block';
      dot.style.left = `${rx * 100}%`;
      dot.style.top = `${ry * 100}%`;
    }

    // 清除當前頁面的標記 (全螢幕友好確認彈窗)
    clearAnnotations() {
      if (!this.isTeacher()) return;
      const slide = this.getCurrentSlide();
      if (!slide) return;
      this.showConfirm('🧹', '清除本頁標記', '確定要清除此頁的所有手繪標記嗎？', () => {
        delete this.annotations[slide.id];
        if (this.draft) this.draft.schedule();
        this.redrawAnnotations();
        if (this.canBroadcast()) {
          db.ref(`presentation/annotations/${slide.id}`).remove().catch(() => {});
        }
        this.notify('已清除', '已清除本頁所有手繪標記！');
      });
    }

    // 繪製當前未放開滑鼠的筆劃
    drawCurrentStroke() {
      if (!this.currentStroke || this.currentStroke.points.length < 2) return;
      const canvas = this.els.annotationCanvas;
      if (!canvas || canvas.width === 0) return;
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;

      const pts = this.currentStroke.points;
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];

      ctx.beginPath();
      ctx.strokeStyle = this.currentStroke.color || this.penColor || '#ef4444';
      ctx.lineWidth = this.currentStroke.width || this.penWidth || 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(p1[0] * w, p1[1] * h);
      ctx.lineTo(p2[0] * w, p2[1] * h);
      ctx.stroke();
    }

    // 重繪當前頁面的全部標註
    redrawAnnotations() {
      const canvas = this.els.annotationCanvas;
      if (!canvas || canvas.width === 0) return;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const slide = this.getCurrentSlide();
      if (!slide) return;

      const strokes = this.annotations[slide.id] || [];
      const w = canvas.width;
      const h = canvas.height;

      strokes.forEach(stroke => {
        if (!stroke.points || stroke.points.length < 2) return;
        ctx.beginPath();
        ctx.strokeStyle = stroke.color || '#ef4444';
        ctx.lineWidth = stroke.width || 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.moveTo(stroke.points[0][0] * w, stroke.points[0][1] * h);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i][0] * w, stroke.points[i][1] * h);
        }
        ctx.stroke();
      });
    }

    // 取得當前顯示中的簡報頁面物件
    getCurrentSlide() {
      if (this.slides.length === 0) return null;
      return this.slides[this.currentSlideIndex] || null;
    }

    // 翻到下一頁 (若為僅老師操作簡報，學生端鎖定跟隨；若學生可參與互動，則允許自行翻頁)
    nextSlide() {
      if (this.isRemoteBroadcastingActive && !this.isTeacher()) {
        if (!this.studentCanUsePresentation) {
          this.notify('提示', '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」，簡報頁面由老師主控跟隨。');
          return;
        }
      }
      if (this.currentSlideIndex < this.slides.length - 1) {
        this.currentSlideIndex++;
        this.onSlideChanged();
      }
    }

    // 翻到上一頁
    prevSlide() {
      if (this.isRemoteBroadcastingActive && !this.isTeacher()) {
        if (!this.studentCanUsePresentation) {
          this.notify('提示', '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」，簡報頁面由老師主控跟隨。');
          return;
        }
      }
      if (this.currentSlideIndex > 0) {
        this.currentSlideIndex--;
        this.onSlideChanged();
      }
    }

    // 跳轉到指定頁
    goToSlide(index) {
      if (this.isRemoteBroadcastingActive && !this.isTeacher()) {
        if (!this.studentCanUsePresentation) {
          this.notify('提示', '目前設定為「僅老師操作簡報，同學不能參與簡報中的互動」，簡報頁面由老師主控跟隨。');
          return;
        }
      }
      if (index >= 0 && index < this.slides.length) {
        this.currentSlideIndex = index;
        this.onSlideChanged();
      }
    }

    // 頁面變更觸發動作 (極速優化：翻頁時不重寫整份簡報圖檔，僅更新頁碼狀態)
    onSlideChanged() {
      this.myAnswers = {};
      this.currentStudentQuestionIndex = 0;
      this.isFloatingDrawerOpen = false;
      this.studentDrawStrokes = [];
      this.resetSlideZoom();
      if (this.els.studentDrawCanvas) {
        const ctx = this.els.studentDrawCanvas.getContext('2d');
        ctx.clearRect(0, 0, this.els.studentDrawCanvas.width, this.els.studentDrawCanvas.height);
      }
      if (this.els.annotationCanvas) {
        const actx = this.els.annotationCanvas.getContext('2d');
        actx.clearRect(0, 0, this.els.annotationCanvas.width, this.els.annotationCanvas.height);
      }
      this.selectedSubmissionIds.clear();
      this.render();
      if (this.isPresenting && !this.isRemoteBroadcastingActive) {
        this.broadcastLiveState(false);
      }
    }

    // 建立新簡報 (圖 2: 清空當前簡報並建立全新投影片，全螢幕友好)
    createNewPresentation() {
      if (!this.canControlPresentation()) return;
      const doCreate = () => {
        if (!this.markAsHost()) return;
        if (this.isPresenting) {
          this.stopSyncPresentation();
        }

        if (this.draft) this.draft.markReset();
        this.slides = [];
        this.currentSlideIndex = 0;
        this.annotations = {};
        this.submissions = {};
        this.results = {};
        this.myAnswers = {};
        this.studentDrawStrokes = [];
        this.selectedSubmissionIds.clear();

        // 清除 Firebase 上的簡報與互動記錄
        if (typeof db !== 'undefined') {
          db.ref('presentation/slides').remove().catch(() => {});
          db.ref('presentation/annotations').remove().catch(() => {});
          db.ref('presentation/submissions').remove().catch(() => {});
          db.ref('presentation/laser').remove().catch(() => {});
          db.ref('presentation/slideOrder').remove().catch(() => {});
          db.ref('presentation/results').remove().catch(() => {});
          db.ref('presentation/live/asyncSlides').remove().catch(() => {});
        }

        this.updatePermissionsUI();
        this.render();
        this.notify('🎉 新簡報已建立', '已清空並建立全新簡報！可點擊「+ 純色頁」或「+ 圖片頁」開始編排。');
      };

      if (this.slides.length > 0) {
        this.showConfirm('➕', '建立新簡報', '確定要建立新簡報嗎？這將清空目前的簡報頁面與隨堂作答記錄。', doCreate);
      } else {
        doCreate();
      }
    }

    // 新增純色頁
    addColorSlide(color = '#1e293b') {
      if (!this.markAsHost()) return;
      const newSlide = {
        id: 'slide_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        type: 'color',
        bgColor: color,
        bgUrl: '',
        externalLinks: [],
        externalUrl: '',
        externalUrlTitle: '',
        urlPosition: 'center',
        urlTarget: 'iframe',
        displayMode: 'step',
        allowAsyncAnswer: false,
        questions: []
      };
      this.slides.push(newSlide);
      this.currentSlideIndex = this.slides.length - 1;
      this.updatePermissionsUI();
      this.render();
      if (this.isPresenting) this.broadcastLiveState(true);
      this.notify('已新增', `已新增第 ${this.slides.length} 頁純色簡報頁面！`);
    }

    // 處理圖片頁上傳 (可多選)
    handleImageSlideUpload(e) {
      if (!this.markAsHost()) return;
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      let loadedCount = 0;
      files.forEach((file) => {
        if (!file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = (event) => {
          const rawUrl = event.target.result;
          const img = new Image();
          img.onload = () => {
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            const maxDim = 1440;
            if (w > maxDim || h > maxDim) {
              const scale = maxDim / Math.max(w, h);
              w = Math.round(w * scale);
              h = Math.round(h * scale);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const compressedDataUrl = canvas.toDataURL('image/webp', 0.8);

            this.slides.push({
              id: 'slide_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
              type: 'image',
              bgColor: '#0f172a',
              bgUrl: compressedDataUrl,
              externalLinks: [],
              externalUrl: '',
              externalUrlTitle: '',
              urlPosition: 'center',
              urlTarget: 'iframe',
              displayMode: 'step',
              allowAsyncAnswer: false,
              questions: []
            });
            loadedCount++;
            if (loadedCount === files.length) {
              this.currentSlideIndex = this.slides.length - 1;
              this.updatePermissionsUI();
              this.render();
              if (this.isPresenting) this.broadcastLiveState(true);
              this.notify('成功', `已新增 ${files.length} 張圖片簡報頁面！`);
            }
          };
          img.onerror = () => {
            this.slides.push({
              id: 'slide_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
              type: 'image',
              bgColor: '#0f172a',
              bgUrl: rawUrl,
              externalLinks: [],
              externalUrl: '',
              externalUrlTitle: '',
              urlPosition: 'center',
              urlTarget: 'iframe',
              displayMode: 'step',
              allowAsyncAnswer: false,
              questions: []
            });
            loadedCount++;
            if (loadedCount === files.length) {
              this.currentSlideIndex = this.slides.length - 1;
              this.updatePermissionsUI();
              this.render();
              if (this.isPresenting) this.broadcastLiveState(true);
              this.notify('成功', `已新增 ${files.length} 張圖片簡報頁面！`);
            }
          };
          img.src = rawUrl;
        };
        reader.readAsDataURL(file);
      });

      e.target.value = '';
    }

    // 刪除指定頁面 (全螢幕友好)
    deleteSlide(index) {
      if (!this.markAsHost()) return;
      this.showConfirm('🗑️', '刪除簡報頁面', '確定要刪除第 ' + (index + 1) + ' 頁嗎？', () => {
        const deletedSlide = this.slides[index];
        if (deletedSlide) {
          delete this.annotations[deletedSlide.id];
        }

        this.slides.splice(index, 1);
        if (this.currentSlideIndex >= this.slides.length) {
          this.currentSlideIndex = Math.max(0, this.slides.length - 1);
        }

        this.updatePermissionsUI();
        this.render();
        if (this.isPresenting) this.broadcastLiveState(true);
        this.notify('已刪除', '已刪除第 ' + (index + 1) + ' 頁簡報。');
      });
    }

    // 主渲染流程
    render() {
      const { els } = this;
      if (!els.panel) return;
      if (this.draft) this.draft.schedule();

      const total = this.slides.length;
      const current = total > 0 ? this.currentSlideIndex + 1 : 0;
      const slide = this.getCurrentSlide();

      // 頁碼文字更新
      if (els.pageCounter) {
        els.pageCounter.textContent = `${current} / ${total}`;
      }

      // 翻頁按鈕可用狀態
      if (els.btnPrev) els.btnPrev.disabled = this.currentSlideIndex <= 0;
      if (els.btnNext) els.btnNext.disabled = this.currentSlideIndex >= total - 1;

      // 簡報畫面渲染
      if (!slide) {
        if (els.screenBg) els.screenBg.style.display = 'none';
        if (els.emptyHint) {
          if (!this.canControlPresentation() && !this.isPresenting) {
            els.emptyHint.innerHTML = `
              <span style="font-size: 38px;">🔒</span>
              <span style="font-weight: 700; color: var(--text-secondary); font-size: 16px;">目前設定為「僅老師進行簡報」</span>
              <span style="font-size: 14px; color: var(--text-muted);">請等待老師開啟同步簡報或開放操作權限</span>
            `;
          } else {
            els.emptyHint.innerHTML = `
              <span style="font-size: 36px;">📊</span>
              <span>從左側新增頁面開始建立簡報</span>
            `;
          }
          els.emptyHint.style.display = 'flex';
        }
        if (els.urlBadge) els.urlBadge.style.display = 'none';
        if (els.urlBadgesContainer) {
          els.urlBadgesContainer.style.display = 'none';
          els.urlBadgesContainer.innerHTML = '';
        }
      } else {
        if (els.emptyHint) els.emptyHint.style.display = 'none';
        if (els.screenBg) {
          els.screenBg.style.display = 'block';
          if (slide.type === 'image' && slide.bgUrl) {
            els.screenBg.style.backgroundImage = 'none';
            let image=els.screenBg.querySelector('.presentation-original-image');
            if(!image){image=document.createElement('img');image.className='presentation-original-image';image.alt='簡報投影片';image.draggable=false;els.screenBg.append(image);}
            if(image.getAttribute('src')!==slide.bgUrl)image.setAttribute('src',slide.bgUrl);
            image.hidden=false;
            els.screenBg.style.backgroundColor = '#0f172a';
          } else {
            els.screenBg.style.backgroundImage = 'none';
            const image=els.screenBg.querySelector('.presentation-original-image');if(image)image.hidden=true;
            els.screenBg.style.backgroundColor = slide.bgColor || '#1e293b';
          }
        }

        // 外部 URL 懸浮按鈕清單 (最多 3 個)
        this.renderExternalUrlBadges(slide);
      }

      // 更新畫布尺寸並重繪
      this.updateCanvasDimensions();

      // 側欄縮圖清單
      this.renderThumbnails();

      // 右側即時提交欄
      this.renderSubmissionsSidebar();

      // 學生端作答卡片 / 浮動表情回饋條
      this.renderStudentInteraction();
    }

    canReorderSlides() { return this.canControlPresentation() && !this.isRemoteBroadcastingActive; }

    resolveRemoteSlideIndex(data) {
      const index = data.currentSlideId ? this.slides.findIndex(slide => slide.id === data.currentSlideId) : -1;
      return index >= 0 ? index : Math.max(0, Math.min(Number(data.currentSlideIndex) || 0, this.slides.length - 1));
    }

    applyRemoteSlideOrder() {
      if (!this.isRemoteBroadcastingActive || !Array.isArray(this.remoteSlideSource)) return;
      const byId = new Map(this.remoteSlideSource.map(slide => [slide.id, slide]));
      const ordered = [];
      for (const id of Array.isArray(this.remoteSlideOrder) ? this.remoteSlideOrder : []) {
        if (byId.has(id)) { ordered.push(byId.get(id)); byId.delete(id); }
      }
      ordered.push(...byId.values()); this.slides = ordered;
      const index = ordered.findIndex(slide => slide.id === this.remoteCurrentSlideId);
      this.currentSlideIndex = index >= 0 ? index : Math.max(0, Math.min(this.currentSlideIndex, ordered.length - 1));
      this.render();
      if (this.els.modalGridOverview?.classList.contains('active')) this.renderGridOverviewCards();
    }

    async reorderSlides(slideId, targetId, after = false) {
      if (!this.canReorderSlides() || this.reorderingSlides || slideId === targetId) return false;
      const next = this.slides.slice(), from = next.findIndex(slide => slide.id === slideId);
      if (from < 0 || !next.some(slide => slide.id === targetId)) return false;
      const currentId = this.getCurrentSlide()?.id;
      const [moved] = next.splice(from, 1);
      next.splice(next.findIndex(slide => slide.id === targetId) + (after ? 1 : 0), 0, moved);
      if (next.every((slide, i) => slide === this.slides[i])) return false;
      this.slides = next; this.currentSlideIndex = Math.max(0, next.findIndex(slide => slide.id === currentId));
      const scroll = this.els.thumbnailsList?.scrollTop || 0;
      this.render();
      if (this.els.thumbnailsList) this.els.thumbnailsList.scrollTop = scroll;
      if (this.els.modalGridOverview?.classList.contains('active')) this.renderGridOverviewCards();
      this.draft?.schedule();
      if (this.canBroadcast()) {
        this.reorderingSlides = true;
        try {
          await db.ref('presentation').update({ slideOrder: next.map(slide => slide.id), 'live/currentSlideIndex': this.currentSlideIndex, 'live/currentSlideId': currentId || null, 'live/updatedAt': Date.now() });
        } catch (error) { this.notify('順序同步失敗', '本機順序已調整，請檢查連線後重新開始同步簡報。'); }
        finally { this.reorderingSlides = false; }
      }
      return true;
    }

    bindSlideReorderCard(card, slideId, layout) {
      card.dataset.presentationSlideId = slideId;
      card.dataset.presentationSortLayout = layout;
      card.querySelectorAll('img').forEach(image => image.draggable = false);
      if (!this.canReorderSlides()) return;
      // 統一以指標事件移動完整縮圖，避免瀏覽器原生拖曳只顯示小型影像。
      card.classList.add('presentation-sortable-slide'); card.draggable = false;
      const handle = document.createElement('button');
      handle.type = 'button'; handle.className = 'presentation-slide-drag-handle'; handle.textContent = '⠿';
      handle.title = '拖曳調整簡報順序'; handle.setAttribute('aria-label', '拖曳調整簡報順序');
      handle.onclick = event => { event.preventDefault(); event.stopPropagation(); };
      card.append(handle);
      card.addEventListener('pointerdown', event => {
        if (!this.canReorderSlides() || event.button !== 0) return;
        const pressedButton = event.target.closest('button');
        if (pressedButton && pressedButton !== handle) return;
        // 觸控仍可在縮圖上滑動捲頁，以把手調整順序。
        if (event.pointerType !== 'mouse' && pressedButton !== handle) return;
        event.preventDefault(); event.stopPropagation(); card.setPointerCapture(event.pointerId);
        const sourceRect = card.getBoundingClientRect();
        const offsetX = event.clientX - sourceRect.left, offsetY = event.clientY - sourceRect.top;
        const startX = event.clientX, startY = event.clientY;
        let target = null, ghost = null;
        const clearMarkers = () => document.querySelectorAll('.presentation-sort-before,.presentation-sort-after').forEach(el => el.classList.remove('presentation-sort-before','presentation-sort-after'));
        const move = ev => {
          if (!this.canReorderSlides()) { finish(ev); return; }
          if (!ghost && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
          if (!ghost) {
            ghost = card.cloneNode(true); ghost.classList.add('presentation-slide-drag-ghost'); ghost.removeAttribute('data-presentation-slide-id');
            ghost.style.width = sourceRect.width + 'px'; ghost.style.height = sourceRect.height + 'px';
            (document.fullscreenElement || document.body).append(ghost);
            card.classList.add('presentation-slide-dragging'); this.draggedSlideId = slideId;
          }
          ghost.style.left = ev.clientX - offsetX + 'px'; ghost.style.top = ev.clientY - offsetY + 'px';
          clearMarkers(); target = null;
          const hovered = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-presentation-slide-id]');
          if (hovered && hovered !== card && hovered.parentElement === card.parentElement) {
            const rect = hovered.getBoundingClientRect();
            const horizontal = layout === 'grid' || getComputedStyle(card.parentElement).flexDirection === 'row';
            const after = horizontal ? ev.clientX > rect.left + rect.width / 2 : ev.clientY > rect.top + rect.height / 2;
            hovered.classList.add(after ? 'presentation-sort-after' : 'presentation-sort-before');
            target = { id: hovered.dataset.presentationSlideId, after };
          }
          const area = card.parentElement.closest('.presentation-thumbnails-container') || card.parentElement.parentElement;
          if (area) {
            const rect = area.getBoundingClientRect();
            if (layout === 'list' && getComputedStyle(card.parentElement).flexDirection === 'row') {
              if (ev.clientX < rect.left + 35) area.scrollLeft -= 18;
              else if (ev.clientX > rect.right - 35) area.scrollLeft += 18;
            } else {
              if (ev.clientY < rect.top + 35) area.scrollTop -= 18;
              else if (ev.clientY > rect.bottom - 35) area.scrollTop += 18;
            }
          }
        };
        const finish = ev => {
          card.removeEventListener('pointermove', move); card.removeEventListener('pointerup', finish);
          card.removeEventListener('pointercancel', finish); card.removeEventListener('lostpointercapture', finish);
          if (card.hasPointerCapture(event.pointerId)) card.releasePointerCapture(event.pointerId);
          if (!ghost) return;
          ghost.remove(); clearMarkers(); card.classList.remove('presentation-slide-dragging');
          this.draggedSlideId = null; this.suppressSlideClickUntil = performance.now() + 300;
          if (ev.type === 'pointerup' && target && this.canReorderSlides()) this.reorderSlides(slideId, target.id, target.after);
        };
        card.addEventListener('pointermove', move); card.addEventListener('pointerup', finish);
        card.addEventListener('pointercancel', finish); card.addEventListener('lostpointercapture', finish);
      });
    }

    // 渲染左側縮圖列表
    renderThumbnails() {
      const container = this.els.thumbnailsList;
      if (!container) return;
      container.innerHTML = '';

      this.slides.forEach((slide, index) => {
        const card = document.createElement('div');
        card.className = `presentation-thumbnail-card ${index === this.currentSlideIndex ? 'active' : ''}`;
        card.onclick = () => {
          if (performance.now() < (this.suppressSlideClickUntil || 0)) return;
          if (this.isRemoteBroadcastingActive && !this.isTeacher()) {
            this.notify('提示', '目前正處於跟隨老師同步簡報中，頁面由老師統一控制。若老師停止同步即可自由點閱。');
            return;
          }
          this.goToSlide(index);
        };

        if (slide.type === 'image' && slide.bgUrl) {
          card.innerHTML = `<img class="presentation-thumbnail-img" src="${slide.bgUrl}" alt="第 ${index + 1} 頁">`;
        } else {
          card.innerHTML = `<div class="presentation-thumbnail-color" style="background-color: ${slide.bgColor || '#1e293b'}"></div>`;
        }

        card.innerHTML += `<div class="presentation-thumbnail-badge">${index + 1}</div>`;

        // 刪除按鈕 (僅授權主控者可見)
        if (this.canControlPresentation()) {
          const delBtn = document.createElement('button');
          delBtn.className = 'presentation-thumbnail-del';
          delBtn.innerHTML = '✕';
          delBtn.title = '刪除此頁';
          delBtn.onclick = (e) => {
            e.stopPropagation();
            this.deleteSlide(index);
          };
          card.appendChild(delBtn);
        }

        this.bindSlideReorderCard(card, slide.id, 'list');
        container.appendChild(card);
      });
    }

    // 渲染右側即時提交欄 (圖 4: 支援手繪作答縮圖卡片、勾選與並排比較)
    renderSubmissionsSidebar() {
      const { submissionsList, submissionsStats } = this.els;
      if (!submissionsList) return;
      this.els.publishRow?.replaceChildren();
      this.updateSelectionUI();

      const slide = this.getCurrentSlide();
      if (!slide) {
        submissionsList.innerHTML = '<div class="presentation-submissions-empty">尚未選取任何簡報頁面。</div>';
        if (submissionsStats) submissionsStats.textContent = '';
        return;
      }

      const hasQuestions = (slide.questions && slide.questions.length > 0) || slide.displayMode === 'floating';
      const pageSubs = (this.submissions && this.submissions[slide.id]) || {};
      const subEntries = Object.entries(pageSubs);
      for (const uid of this.selectedSubmissionIds) {
        if (!Object.hasOwn(pageSubs, uid)) this.selectedSubmissionIds.delete(uid);
      }

      if (!hasQuestions) {
        submissionsList.innerHTML = `
          <div class="presentation-submissions-empty">
            本頁未設定互動。<br>
            <span style="font-size: 14px; opacity: 0.8;">可點擊頂部「⚙️ 本頁設定」新增選擇題、手繪作答或心得回饋。</span>
          </div>
        `;
        if (submissionsStats) {
          let totalAll = 0;
          Object.values(this.submissions || {}).forEach(page => totalAll += Object.keys(page).length);
          submissionsStats.textContent = `全體回應：${totalAll}`;
        }
        return;
      }

      if (submissionsStats) {
        submissionsStats.textContent = `${subEntries.length} 則回應`;
        if (this.canPublishResults(slide)) {
          if (this.canBroadcast()) {
            this.els.publishRow?.appendChild(this.createPublishButton(slide));
            const reward = this.createRewardButton(slide);
            if (reward) this.els.publishRow?.appendChild(reward);
          } else if (!this.results[slide.id] && !this.isRemoteBroadcastingActive) {
            const hint = document.createElement('div');
            hint.className = 'presentation-publish-hint';
            hint.textContent = '開始同步簡報後，可在這裡公佈答案與統計。';
            this.els.publishRow?.appendChild(hint);
          }
        }
      }
      this.updateSelectionUI();

      if (subEntries.length === 0) {
        submissionsList.innerHTML = '<div class="presentation-submissions-empty">目前尚未有同學提交回應...</div>';
        return;
      }

      submissionsList.innerHTML = '';

      subEntries.reverse().forEach(([uid, sub]) => {
        const card = document.createElement('div');
        card.className = sub.drawDataUrl ? 'presentation-draw-submission-card' : 'presentation-submission-card';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = sub.drawDataUrl ? 'presentation-draw-submission-checkbox' : 'presentation-submission-checkbox';
        checkbox.setAttribute('aria-label', `選取 ${sub.userName || '同學'} 的回應`);
        checkbox.checked = this.selectedSubmissionIds.has(uid);
        card.classList.toggle('selected', checkbox.checked);
        checkbox.addEventListener('change', () => {
          if (checkbox.checked) this.selectedSubmissionIds.add(uid);
          else this.selectedSubmissionIds.delete(uid);
          card.classList.toggle('selected', checkbox.checked);
          this.updateSelectionUI();
        });
        this.fillSubmissionCard(card, sub, checkbox);
        // 公佈後才標示答對與否，避免投影時提前透露答案
        const score = this.results[slide.id] ? this.scoreText(slide, sub) : '';
        if (score) {
          const mark = document.createElement('div');
          mark.className = 'presentation-submission-score';
          mark.textContent = score;
          card.appendChild(mark);
        }
        if (this.canAward(uid)) this.appendAwardRow(card, slide, uid, sub);
        submissionsList.appendChild(card);
      });
    }

    // ===== 給點 =====
    // 老師自己的預覽作答不給點
    canAward(uid) {
      return this.isTeacher() && uid !== this.getUserInfo().uid;
    }

    getScoringConfig() {
      const config = window.app?.activityScoringConfig || {};
      return { mode: config.mode || 'individual', points: config.pointsPerReward || 1 };
    }

    onScoringConfigChanged() {
      if (this.isTeacher() && window.app?.activeTabId === 'panel-presentation') this.renderSubmissionsSidebar();
    }

    // 已選人數、全部選取與批次給點按鈕
    updateSelectionUI() {
      const { txtSelectedCountBadge, pointsBar, selectAllLabel, chkSelectAll, btnAwardSelected } = this.els;
      const uids = Object.keys(this.submissions?.[this.getCurrentSlide()?.id] || {});
      const selected = uids.filter(uid => this.selectedSubmissionIds.has(uid));
      const hasEntries = uids.length > 0, all = hasEntries && selected.length === uids.length;
      if (txtSelectedCountBadge) txtSelectedCountBadge.textContent = `已選 ${selected.length}`;
      if (pointsBar) pointsBar.hidden = !hasEntries || !this.isTeacher();
      if (selectAllLabel) {
        selectAllLabel.hidden = !hasEntries;
        selectAllLabel.querySelector('span').textContent = all ? '取消選取' : '全部選取';
      }
      if (chkSelectAll) {
        chkSelectAll.checked = all;
        chkSelectAll.indeterminate = selected.length > 0 && !all;
      }
      if (btnAwardSelected) {
        const count = selected.filter(uid => this.canAward(uid)).length;
        btnAwardSelected.hidden = !count;
        btnAwardSelected.disabled = Boolean(this._awarding);
        btnAwardSelected.textContent = this._awarding ? '給點中…' : `⭐ 為已選 ${count} 人給 ${this.getScoringConfig().points} 點`;
      }
    }

    selectAllSubmissions(checked) {
      this.selectedSubmissionIds.clear();
      if (checked) Object.keys(this.submissions?.[this.getCurrentSlide()?.id] || {}).forEach(uid => this.selectedSubmissionIds.add(uid));
      this.renderSubmissionsSidebar();
    }

    // 每則回應的組別、給點按鈕與已給點標示
    appendAwardRow(card, slide, uid, sub) {
      const row = document.createElement('div');
      row.className = 'presentation-award-row';
      const group = window.app?.getStudentGroupInfo?.(uid, sub.userName);
      const badge = document.createElement('span');
      badge.className = 'student-group-mini-badge';
      badge.textContent = group ? `👥 ${group.groupName}` : '未分組';
      if (group) { badge.style.borderColor = group.groupColor; badge.title = `所屬分組：${group.groupName}`; }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'presentation-tool-btn';
      button.disabled = Boolean(this._awarding);
      button.textContent = `⭐ 給 ${this.getScoringConfig().points} 點`;
      button.onclick = () => this.awardStudents(slide, [uid]);
      row.append(badge, button);
      card.appendChild(row);
      const given = this.awarded[slide.id]?.[uid];
      if (!given) return;
      const parts = [given.personal && `個人 ${given.personal} 點`, given.group && `${given.groupName} ${given.group} 點`].filter(Boolean);
      const note = document.createElement('div');
      note.className = 'presentation-submission-score';
      note.textContent = parts.length ? `✅ 已給${parts.join('、')}` : '⚠️ 尚未分組，沒有給點';
      card.appendChild(note);
    }

    // 給點給指定的同學；同組多人時，小組只加一次。傳回實際得到點數的同學
    async awardStudents(slide, uids, reason = '同步簡報互動獎勵') {
      const app = window.app, subs = this.submissions[slide?.id] || {};
      const targets = uids.filter(uid => subs[uid] && this.canAward(uid)).map(uid => ({ uid, name: subs[uid].userName }));
      if (this._awarding || !targets.length || !app?.rewardBatchTargets) return null;
      this._awarding = true;
      this.renderSubmissionsSidebar();
      try {
        const result = await app.rewardBatchTargets(targets, reason);
        const page = this.awarded[slide.id] ||= {}, received = [];
        for (const { uid, personalAwarded, groupInfo } of result?.details || []) {
          const given = page[uid] ||= { personal: 0, group: 0, groupName: '' };
          if (personalAwarded) given.personal += result.points;
          const groupAwarded = Boolean(groupInfo && result.awardedGroups.has(groupInfo.groupId));
          if (personalAwarded || groupAwarded) received.push(uid);
          if (groupAwarded) { given.group += result.points; given.groupName = groupInfo.groupName; }
        }
        return received;
      } catch (err) {
        console.warn('簡報給點失敗:', err);
        this.notify('給點失敗', '請檢查網路，並到點數記錄確認是否已有部分同學加點。');
        return null;
      } finally {
        this._awarding = false;
        this.renderSubmissionsSidebar();
      }
    }

    async awardSelected() {
      const slide = this.getCurrentSlide();
      if (!slide || !await this.awardStudents(slide, [...this.selectedSubmissionIds])) return;
      this.selectedSubmissionIds.clear(); // 避免重複按下時再次給點
      this.renderSubmissionsSidebar();
    }

    // 有設定正解的題目全部答對，且尚未獎勵的同學
    getUnrewardedCorrect(slide) {
      const graded = (slide.questions || []).filter(q => this.getCorrectAnswer(q));
      if (!graded.length) return [];
      return Object.entries(this.submissions[slide.id] || {}).filter(([uid, sub]) => this.canAward(uid) && !this.correctRewarded[slide.id]?.has(uid)
        && graded.every(q => this.isRightAnswer(q, sub))).map(([uid]) => uid);
    }

    isRightAnswer(q, sub) {
      const answer = sub.answers?.[q.id];
      return (answer === '○' ? '◯' : answer) === this.getCorrectAnswer(q);
    }

    createRewardButton(slide) {
      if (!(slide.questions || []).some(q => this.getCorrectAnswer(q))) return null;
      const published = Boolean(this.results[slide.id]), done = this.correctRewarded[slide.id]?.size || 0;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'presentation-tool-btn active';
      button.textContent = published ? (done ? '🏆 獎勵其餘' : '🏆 獎勵答對者') : '🏆 公佈並獎勵';
      button.title = '公佈答案，並給答對的同學點數';
      button.disabled = Boolean(this._awarding);
      if (published && !this.getUnrewardedCorrect(slide).length) {
        button.disabled = true;
        button.classList.remove('active');
        button.textContent = done ? `🏆 已獎勵 ${done} 人` : '🏆 沒有人答對';
      }
      button.onclick = () => this.rewardCorrect();
      return button;
    }

    // 獎勵答對者：尚未公佈時先停止作答並公佈答案，再給點
    rewardCorrect() {
      const slide = this.getCurrentSlide();
      if (!this.canBroadcast() || !slide || this._awarding) return;
      const run = async () => {
        if (!this.canBroadcast()) return;
        if (!this.results[slide.id] && !await this.showResultsToClass(slide)) return;
        const uids = this.getUnrewardedCorrect(slide);
        if (!uids.length) return;
        const received = await this.awardStudents(slide, uids, '同步簡報答對獎勵');
        if (!received) return;
        // 尚未分組而沒有得到點數的同學，可改選「個人」後再按一次
        const done = this.correctRewarded[slide.id] ||= new Set();
        received.forEach(uid => done.add(uid));
        this.renderSubmissionsSidebar();
      };
      if (this.results[slide.id]) { run(); return; }
      const { mode, points } = this.getScoringConfig(), several = slide.questions.filter(q => this.getCorrectAnswer(q)).length > 1;
      const target = { individual: '個人', group: '所屬小組', both: '個人與所屬小組' }[mode];
      this.showConfirm('🏆', '公佈答案並獎勵答對者', `會停止本頁作答、向全班公佈答案，並給${several ? '全部答對' : '答對'}同學的${target}各 ${points} 點。`, run);
    }

    fillSubmissionCard(card, sub, checkbox = null) {
      const head = document.createElement('div');
      head.className = 'presentation-submission-head';
      const name = document.createElement(checkbox && !sub.drawDataUrl ? 'label' : 'span');
      name.className = 'presentation-student-name';
      if (checkbox && !sub.drawDataUrl) name.append(checkbox);
      // 頭像為圖片編號時不顯示數字
      const avatar = sub.avatar == null || /^\d+$/.test(sub.avatar) ? '👤' : sub.avatar;
      name.append(`${avatar} ${sub.userName || '同學'}`);
      const time = document.createElement('span');
      time.className = 'presentation-submission-time';
      if (sub.timestamp) time.textContent = new Date(sub.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      head.append(name, time);
      if (sub.drawDataUrl) {
        const thumb = document.createElement('div');
        thumb.className = 'presentation-draw-submission-thumb-wrap';
        if (checkbox) thumb.append(checkbox);
        const img = document.createElement('img');
        img.className = 'presentation-draw-submission-img';
        img.src = sub.drawDataUrl;
        img.alt = `${sub.userName || '同學'} 的手繪作答`;
        img.title = '點擊放大查看';
        img.onclick = () => this.openZoomModal(sub.drawDataUrl, sub.userName || '同學');
        thumb.append(img);
        card.append(thumb, head);
        return;
      }
      const answer = document.createElement('div');
      answer.className = 'presentation-submission-answer';
      const text = typeof sub.answers === 'string' ? sub.answers : Object.values(sub.answers || {}).join(' | ');
      answer.textContent = text || '（無文字回應）';
      card.append(head, answer);
    }

    // 渲染學生端與老師端作答介面 (圖 1 & 圖 2: 可收合、自訂選擇題選項、圖 3: 手繪作答工具列)
    renderStudentInteraction() {
      const area = this.els.studentInteractionArea;
      if (!area) return;

      const slide = this.getCurrentSlide();
      if (!slide) {area.replaceChildren();this._studentInteractionKey=null;this._studentImeTarget=null;return;}

      const questions = Array.isArray(slide.questions) ? slide.questions : [];
      const mode = slide.displayMode || 'step';
      const hasQuestions = questions.length > 0;
      const isTeacherUser = this.isTeacher();

      // 檢查非同步廣播與互動權限 (需求 1：僅老師可進行 vs 同學可操作)
      // 1. 老師端隨時可預覽作答
      // 2. 學生端：必須在「學生可以參與簡報中的互動」(this.studentCanUsePresentation === true) 的授權下，且 (處於同步廣播中 或 本頁允許非同步作答)
      const isAllowedToAnswer = this.canAnswer(slide);

      if(!Number.isInteger(this.currentStudentQuestionIndex)||this.currentStudentQuestionIndex<0||this.currentStudentQuestionIndex>=questions.length)this.currentStudentQuestionIndex=0;
      const userId=this.getUserInfo().uid;
      const submitted=Boolean(this.submissions[slide.id]?.[userId]);
      const viewKey=JSON.stringify([slide.id,questions,mode,slide.floatingEmojis||[],isTeacherUser,isAllowedToAnswer,this.studentCanUsePresentation,isTeacherUser?this.isTeacherCollapsed:this.isStudentCollapsed,this.currentStudentQuestionIndex||0,submitted,userId,this.results[slide.id]||null,this.canBroadcast()]);
      const focused=document.activeElement;
      const isEditing=area.contains(focused)&&focused.matches('textarea,input,[contenteditable="true"]');
      const isComposing=this._studentImeTarget?.isConnected&&area.contains(this._studentImeTarget);
      if(this._studentInteractionKey===viewKey&&this._studentRenderedAnswers===this.myAnswers&&(isEditing||isComposing))return;
      this._studentInteractionKey=viewKey;this._studentRenderedAnswers=this.myAnswers;this._studentImeTarget=null;
      area.replaceChildren();

      // 已公佈：以統計結果取代作答
      if (this.results[slide.id]) {
        this.renderPublishedResults(area, slide, isTeacherUser);
        return;
      }

      // 若不允許作答
      if (!isAllowedToAnswer) {
        if (this.els.studentDrawBar) this.els.studentDrawBar.style.display = 'none';
        if (this.els.studentDrawCanvas) {
          this.els.studentDrawCanvas.style.display = 'none';
          this.els.studentDrawCanvas.style.pointerEvents = 'none';
        }

        if (hasQuestions) {
          const lockedCard = document.createElement('div');
          lockedCard.className = 'presentation-student-dialog';
          lockedCard.style.cssText = 'padding: 16px 20px; text-align: center; background: rgba(255, 255, 255, 0.96); border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,0.08); border-left: 4px solid #f59e0b; max-width: 360px;';
          if (!this.studentCanUsePresentation) {
            lockedCard.innerHTML = `
              <div style="font-size: 26px; margin-bottom: 6px;">🔒</div>
              <div style="font-weight: 700; color: var(--text-primary); font-size: 14px;">目前為觀摩模式</div>
              <div style="font-size: 14px; color: var(--text-secondary); margin-top: 6px; line-height: 1.5;">
                目前設定為「<strong>僅老師操作簡報，同學不能參與簡報中的互動</strong>」，同學僅能觀看簡報。
              </div>
            `;
          } else {
            lockedCard.innerHTML = `
              <div style="font-size: 26px; margin-bottom: 6px;">🔒</div>
              <div style="font-weight: 700; color: var(--text-primary); font-size: 14px;">隨堂作答暫未開放</div>
              <div style="font-size: 14px; color: var(--text-secondary); margin-top: 6px; line-height: 1.5;">
                本頁互動題目設定為「<strong>僅限老師同步廣播時作答</strong>」。<br>
                請等待老師開啟同步簡報，系統將自動開啟作答！
              </div>
            `;
          }
          area.appendChild(lockedCard);
        }
        return;
      }

      // 手繪作答工具列與畫布狀態控制 (圖 3)
      const hasDrawQuestion = questions.some(q => q.type === 'draw');
      if (this.els.studentDrawBar) {
        this.els.studentDrawBar.style.display = hasDrawQuestion ? 'flex' : 'none';
      }
      if (this.els.studentDrawCanvas) {
        this.els.studentDrawCanvas.style.display = hasDrawQuestion ? 'block' : 'none';
        this.els.studentDrawCanvas.style.pointerEvents = hasDrawQuestion ? 'auto' : 'none';
        if (hasDrawQuestion) {
          this.updateCanvasDimensions();
        }
      }

      // 若完全無題目且不是 floating 模式，不需顯示對話框
      if (!hasQuestions && mode !== 'floating') return;

      // 檢查收合狀態 (圖 1: 同學端可收合；項目 2: 老師端亦可看見互動作答區塊且可收合)
      const isCollapsed = isTeacherUser ? this.isTeacherCollapsed : this.isStudentCollapsed;
      if (isCollapsed && hasQuestions) {
        const pill = document.createElement('div');
        pill.className = 'presentation-collapsed-pill';
        pill.id = 'btnExpandInteractionPill';
        pill.innerHTML = `
          <span>📝</span>
          <span>${isTeacherUser ? '👀 老師預覽作答 (展開 ▴)' : `互動作答 (${questions.length} 題，展開 ▴)`}</span>
        `;
        pill.onclick = () => {
          if (isTeacherUser) this.isTeacherCollapsed = false;
          else this.isStudentCollapsed = false;
          this.renderStudentInteraction();
        };
        area.appendChild(pill);
        return;
      }

      const userInfo = this.getUserInfo();
      const mySub = this.submissions[slide.id]?.[userInfo.uid];
      const isSubmitted = Boolean(mySub);

      // 1. 浮動表情回饋條 (Floating Mode：僅顯示老師勾選設定的表情符號，不附加題目作答)
      if (mode === 'floating') {
        const wrap = document.createElement('div');
        wrap.className = 'presentation-floating-drawer-wrap';

        const bar = document.createElement('div');
        bar.className = 'presentation-floating-reaction-bar';

        const emojis = (Array.isArray(slide.floatingEmojis) && slide.floatingEmojis.length > 0)
          ? slide.floatingEmojis
          : ['👍', '💡', '❓', '❤️', '👏', '😂'];
        emojis.forEach(emo => {
          const btn = document.createElement('button');
          btn.type = 'button';
          const isTextItem = Array.from(String(emo)).length > 2 || /[\u4e00-\u9fa5a-zA-Z0-9]/.test(String(emo));
          btn.className = `presentation-reaction-btn ${isTextItem ? 'is-custom-text' : ''}`;
          btn.textContent = emo;
          btn.title = `點擊送出「${emo}」回饋`;
          btn.onclick = () => this.submitStudentAnswer({ reaction: emo });
          bar.appendChild(btn);
        });
        wrap.appendChild(bar);
        area.appendChild(wrap);
        return;
      }

      // 2. 題目作答對話框 (Step 模式、Scroll 模式、或 Floating 展開時)
      if (!hasQuestions) return;

      const dialog = document.createElement('div');
      dialog.className = 'presentation-student-dialog';

      const totalQ = questions.length;
      if (typeof this.currentStudentQuestionIndex !== 'number' || this.currentStudentQuestionIndex >= totalQ) {
        this.currentStudentQuestionIndex = 0;
      }
      const qIdx = this.currentStudentQuestionIndex;

      // 標題列
      let headTitle = '📝 隨堂互動作答';
      if (mode === 'step') {
        headTitle = `📝 隨堂作答 (第 ${qIdx + 1} / ${totalQ} 題)`;
      } else {
        headTitle = `📝 隨堂作答 (共 ${totalQ} 題)`;
      }
      if (isTeacherUser) {
        headTitle = `👀 老師作答預覽 (${headTitle})`;
      }

      dialog.innerHTML = `
        <div class="presentation-student-dialog-head">
          <span class="presentation-student-dialog-title">${headTitle}</span>
          <div style="display: flex; align-items: center; gap: 6px;">
            ${isSubmitted ? '<span style="color: #10b981; font-size: 14px; font-weight: 700;">✅ 已提交</span>' : ''}
            <button type="button" class="presentation-collapse-dialog-btn" id="btnCollapseInteraction" title="收合作答視窗" aria-label="收合">▼</button>
            ${mode === 'floating' ? '<button type="button" class="presentation-btn-close-sub" id="btnCloseStudentDrawer" style="background:none;border:none;cursor:pointer;color:#64748b;font-size:14px;" title="收合">✕</button>' : ''}
          </div>
        </div>
        ${mode === 'step' ? `
          <div style="padding: 0 16px;">
            <div class="presentation-step-progress">
              <span>進度 ${qIdx + 1} / ${totalQ}</span>
              <span>${Math.round(((qIdx + 1) / totalQ) * 100)}%</span>
            </div>
            <div class="presentation-step-progress-bar">
              <div class="presentation-step-progress-fill" style="width: ${((qIdx + 1) / totalQ) * 100}%;"></div>
            </div>
          </div>
        ` : ''}
        <div class="presentation-student-dialog-body" id="presStudentDialogBody"></div>
        <div class="presentation-student-dialog-footer" id="presStudentDialogFooter"></div>
      `;

      area.appendChild(dialog);

      // 收合按鈕事件綁定 (圖 1 & 項目 2)
      const collapseBtn = dialog.querySelector('#btnCollapseInteraction');
      if (collapseBtn) {
        collapseBtn.onclick = () => {
          if (isTeacherUser) this.isTeacherCollapsed = true;
          else this.isStudentCollapsed = true;
          this.renderStudentInteraction();
        };
      }

      if (mode === 'floating') {
        const closeBtn = dialog.querySelector('#btnCloseStudentDrawer');
        if (closeBtn) {
          closeBtn.onclick = () => {
            this.isFloatingDrawerOpen = false;
            this.renderStudentInteraction();
          };
        }
      }

      const body = dialog.querySelector('#presStudentDialogBody');
      const footer = dialog.querySelector('#presStudentDialogFooter');

      // 渲染題目函數
      const renderQuestionBlock = (q, displayIndex) => {
        const qContainer = document.createElement('div');
        if (q.type !== 'draw') {
          qContainer.innerHTML = `<div class="presentation-student-q-title">${displayIndex + 1}. ${this.escapeHtml(q.title || '請作答')}</div>`;
        }

        // 快速色塊選擇題 (圖 2: 支援設定選項數量 2~6 與色塊標籤樣式)
        if (q.type === 'quick_choice') {
          const grid = document.createElement('div');
          grid.className = 'presentation-quick-color-options';

          const optCount = q.optCount || 4;
          const optStyle = q.optStyle || 'abcd';
          const labels = this.getOptionLabels(optCount, optStyle);
          const colorClasses = ['opt-red', 'opt-yellow', 'opt-blue', 'opt-green', 'opt-purple', 'opt-orange'];

          labels.forEach((label, i) => {
            const cls = colorClasses[i % colorClasses.length];
            const btn = document.createElement('button');
            btn.type = 'button';
            const isSelected = this.myAnswers[q.id] === label || 
              (label === '◯' && this.myAnswers[q.id] === '○') || 
              (label === '○' && this.myAnswers[q.id] === '◯');
            btn.className = `presentation-color-opt-btn ${cls} ${isSelected ? 'selected' : ''}`;
            if (label === '◯' || label === '○') {
              btn.classList.add('is-circle-btn');
            } else if (label === '✕' || label === '╳' || label === 'X' || label === 'x') {
              btn.classList.add('is-cross-btn');
            }
            btn.textContent = label;
            btn.onclick = () => {
              this.myAnswers[q.id] = label;
              grid.querySelectorAll('.presentation-color-opt-btn').forEach(b => b.classList.remove('selected'));
              btn.classList.add('selected');
            };
            grid.appendChild(btn);
          });
          qContainer.appendChild(grid);
        }
        // 手繪標記作答題 (圖 5: 移除題幹標題與下方重複按鈕，說明文字指向畫面上方「送出作答」)
        else if (q.type === 'draw') {
          const drawNotice = document.createElement('div');
          drawNotice.style.background = '#e0f2fe';
          drawNotice.style.border = '1px dashed #0284c7';
          drawNotice.style.borderRadius = '8px';
          drawNotice.style.padding = '12px';
          drawNotice.style.fontSize = '14px';
          drawNotice.style.color = '#0369a1';
          drawNotice.style.lineHeight = '1.6';
          drawNotice.style.textAlign = 'center';
          drawNotice.innerHTML = `
            🎨 <b>手繪標記作答模式</b><br>
            請直接於簡報畫布上手繪作答，完成後點選畫面上方的「送出作答」。
          `;
          qContainer.appendChild(drawNotice);
        }
        // 自訂文字選擇題
        else if (q.type === 'choice') {
          const list = document.createElement('div');
          list.className = 'presentation-choice-list';
          (q.options || ['A', 'B', 'C', 'D']).forEach(optText => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `presentation-choice-btn ${this.myAnswers[q.id] === optText ? 'selected' : ''}`;
            btn.textContent = optText;
            btn.onclick = () => {
              this.myAnswers[q.id] = optText;
              list.querySelectorAll('.presentation-choice-btn').forEach(b => b.classList.remove('selected'));
              btn.classList.add('selected');
            };
            list.appendChild(btn);
          });
          qContainer.appendChild(list);
        }
        // 文字心得回覆
        else if (q.type === 'text') {
          const textarea = document.createElement('textarea');
          textarea.className = 'presentation-text-answer-input';
          textarea.placeholder = '請在此輸入您的想法或回答...';
          textarea.maxLength = 5000;
          textarea.value = this.myAnswers[q.id] || '';
          textarea.oncompositionstart=()=>{this._studentImeTarget=textarea;};
          textarea.oncompositionend=()=>{this.myAnswers[q.id]=textarea.value;if(this._studentImeTarget===textarea)this._studentImeTarget=null;};
          textarea.oninput = (e) => {
            this.myAnswers[q.id] = e.target.value;
          };
          qContainer.appendChild(textarea);
        }
        // 評分 (1~5 星)
        else if (q.type === 'rating') {
          const ratingWrap = document.createElement('div');
          ratingWrap.style.display = 'flex';
          ratingWrap.style.gap = '8px';
          [1, 2, 3, 4, 5].forEach(star => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `presentation-tool-btn ${this.myAnswers[q.id] === `${star} 顆星` ? 'active' : ''}`;
            btn.textContent = `⭐ ${star}`;
            btn.onclick = () => {
              this.myAnswers[q.id] = `${star} 顆星`;
              ratingWrap.querySelectorAll('button').forEach(b => b.classList.remove('active'));
              btn.classList.add('active');
            };
            ratingWrap.appendChild(btn);
          });
          qContainer.appendChild(ratingWrap);
        }

        return qContainer;
      };

      // 根據模式渲染題目本體
      if (mode === 'step') {
        body.appendChild(renderQuestionBlock(questions[qIdx], qIdx));

        // Footer 按鈕: 上一題 / 下一題 / 送出
        if (qIdx > 0) {
          const prevBtn = document.createElement('button');
          prevBtn.type = 'button';
          prevBtn.className = 'presentation-tool-btn';
          prevBtn.textContent = '◀ 上一題';
          prevBtn.onclick = () => {
            this.currentStudentQuestionIndex--;
            this.renderStudentInteraction();
          };
          footer.appendChild(prevBtn);
        }

        if (qIdx < totalQ - 1) {
          const nextBtn = document.createElement('button');
          nextBtn.type = 'button';
          nextBtn.className = 'presentation-tool-btn active';
          nextBtn.textContent = '下一題 ▶';
          nextBtn.onclick = () => {
            this.currentStudentQuestionIndex++;
            this.renderStudentInteraction();
          };
          footer.appendChild(nextBtn);
        } else if (questions[qIdx].type !== 'draw') {
          const submitBtn = document.createElement('button');
          submitBtn.type = 'button';
          submitBtn.className = 'presentation-tool-btn active';
          submitBtn.textContent = isSubmitted ? '重新送出' : '🚀 完成送出';
          submitBtn.onclick = () => {
            if (Object.keys(this.myAnswers).length === 0 && !hasDrawQuestion) {
              this.notify('提示', '請先選擇或填寫答案再送出喔！');
              return;
            }
            this.submitStudentAnswer(this.myAnswers);
          };
          footer.appendChild(submitBtn);
        }
      } else {
        // scroll 模式：展示全部題目
        questions.forEach((q, index) => {
          body.appendChild(renderQuestionBlock(q, index));
        });

        const hasNonDrawQuestion = questions.some(q => q.type !== 'draw');
        if (hasNonDrawQuestion) {
          const submitBtn = document.createElement('button');
          submitBtn.type = 'button';
          submitBtn.className = 'presentation-tool-btn active';
          submitBtn.textContent = isSubmitted ? '重新送出' : '🚀 送出全部答案';
          submitBtn.onclick = () => {
            if (Object.keys(this.myAnswers).length === 0 && !hasDrawQuestion) {
              this.notify('提示', '請先選擇或填寫答案再送出喔！');
              return;
            }
            this.submitStudentAnswer(this.myAnswers);
          };
          footer.appendChild(submitBtn);
        }
      }

      if (isTeacherUser && this.canBroadcast() && this.canPublishResults(slide)) footer.prepend(this.createPublishButton(slide));

      if (footer.children.length === 0) {
        footer.style.display = 'none';
      }
    }

    renderPublishedResults(area, slide, isTeacherUser) {
      const results = this.results[slide.id];
      if (this.els.studentDrawBar) this.els.studentDrawBar.style.display = 'none';
      if (this.els.studentDrawCanvas) {
        this.els.studentDrawCanvas.style.display = 'none';
        this.els.studentDrawCanvas.style.pointerEvents = 'none';
      }
      const setCollapsed = value => {
        if (isTeacherUser) this.isTeacherCollapsed = value; else this.isStudentCollapsed = value;
        this.renderStudentInteraction();
      };
      if (isTeacherUser ? this.isTeacherCollapsed : this.isStudentCollapsed) {
        const pill = document.createElement('div');
        pill.className = 'presentation-collapsed-pill';
        pill.textContent = '📊 作答統計（展開 ▴）';
        pill.onclick = () => setCollapsed(false);
        area.appendChild(pill);
        return;
      }
      const dialog = document.createElement('div');
      dialog.className = 'presentation-student-dialog';
      dialog.innerHTML = `
        <div class="presentation-student-dialog-head">
          <span class="presentation-student-dialog-title">${(results.questions || []).some(q => q.correct) ? '📊 答案與統計' : '📊 作答統計'}</span>
          <button type="button" class="presentation-collapse-dialog-btn" title="收合統計視窗" aria-label="收合">▼</button>
        </div>
        <div class="presentation-student-dialog-body"></div>`;
      dialog.querySelector('button').onclick = () => setCollapsed(true);
      const mine = isTeacherUser ? null : (this.submissions[slide.id]?.[this.getUserInfo().uid]?.answers || {});
      dialog.querySelector('.presentation-student-dialog-body').appendChild(this.renderResults(results, mine));
      if (isTeacherUser && this.canBroadcast()) {
        const footer = document.createElement('div');
        footer.className = 'presentation-student-dialog-footer';
        footer.appendChild(this.createPublishButton(slide));
        dialog.appendChild(footer);
      }
      area.appendChild(dialog);
    }

    // 綁定學生端手繪作答工具列事件 (圖 3)
    bindStudentDrawBarEvents() {
      const { studentDrawBar, selStudentDrawWidth, btnStudentDrawClear, btnStudentDrawSubmit } = this.els;
      if (!studentDrawBar) return;

      const colorBtns = studentDrawBar.querySelectorAll('.presentation-draw-color-btn');
      colorBtns.forEach(btn => {
        btn.onclick = () => {
          colorBtns.forEach(b => b.classList.remove('active-color'));
          btn.classList.add('active-color');
          this.studentDrawColor = btn.dataset.color || '#ef4444';
        };
      });

      if (selStudentDrawWidth) {
        selStudentDrawWidth.onchange = (e) => {
          this.studentDrawWidth = parseInt(e.target.value, 10) || 4;
        };
      }

      if (btnStudentDrawClear) {
        btnStudentDrawClear.onclick = () => {
          this.studentDrawStrokes = [];
          this.redrawStudentDrawCanvas();
        };
      }

      if (btnStudentDrawSubmit) {
        btnStudentDrawSubmit.onclick = () => {
          this.submitStudentDrawing();
        };
      }
    }

    // 綁定學生端手繪畫布事件 (圖 3)
    bindStudentDrawCanvasEvents() {
      const { screen, studentDrawCanvas } = this.els;
      if (!screen || !studentDrawCanvas) return;

      const getRatioPos = (e) => {
        const rect = screen.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const zoom = this.slideZoom || 1;
        const panX = this.slidePanX || 0;
        const panY = this.slidePanY || 0;
        const localX = (clientX - rect.left - panX) / zoom;
        const localY = (clientY - rect.top - panY) / zoom;
        const rx = Math.max(0, Math.min(1, localX / rect.width));
        const ry = Math.max(0, Math.min(1, localY / rect.height));
        return { rx, ry };
      };

      let activeStroke = null;

      const onPointerDown = (e) => {
        if (this.isSlidePinching || (e.touches && e.touches.length >= 2)) return;
        const slide = this.getCurrentSlide();
        if (!slide || !slide.questions || !slide.questions.some(q => q.type === 'draw')) return;
        this.updateCanvasDimensions();
        const { rx, ry } = getRatioPos(e);
        this.isStudentDrawing = true;
        activeStroke = {
          color: this.studentDrawColor || '#ef4444',
          width: this.studentDrawWidth || 4,
          points: [[rx, ry]]
        };
        this.studentDrawStrokes.push(activeStroke);
        this.drawStudentStrokeSegment(activeStroke, [rx, ry], [rx, ry]);
      };

      const onPointerMove = (e) => {
        if (this.isSlidePinching || (e.touches && e.touches.length >= 2)) return;
        if (!this.isStudentDrawing || !activeStroke) return;
        const { rx, ry } = getRatioPos(e);
        const prevPt = activeStroke.points[activeStroke.points.length - 1];
        activeStroke.points.push([rx, ry]);
        this.drawStudentStrokeSegment(activeStroke, prevPt, [rx, ry]);
      };

      const onPointerUp = () => {
        this.isStudentDrawing = false;
        activeStroke = null;
      };

      studentDrawCanvas.addEventListener('mousedown', onPointerDown);
      studentDrawCanvas.addEventListener('mousemove', onPointerMove);
      window.addEventListener('mouseup', onPointerUp);

      studentDrawCanvas.addEventListener('touchstart', onPointerDown, { passive: true });
      studentDrawCanvas.addEventListener('touchmove', onPointerMove, { passive: true });
      window.addEventListener('touchend', onPointerUp);
    }

    // 繪製學生端筆劃段
    drawStudentStrokeSegment(stroke, p1, p2) {
      const { studentDrawCanvas } = this.els;
      if (!studentDrawCanvas) return;
      const ctx = studentDrawCanvas.getContext('2d');
      const w = studentDrawCanvas.width;
      const h = studentDrawCanvas.height;

      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(p1[0] * w, p1[1] * h);
      ctx.lineTo(p2[0] * w, p2[1] * h);
      ctx.stroke();
      ctx.restore();
    }

    // 重繪學生端手繪畫布
    redrawStudentDrawCanvas() {
      const { studentDrawCanvas } = this.els;
      if (!studentDrawCanvas) return;
      const ctx = studentDrawCanvas.getContext('2d');
      const w = studentDrawCanvas.width;
      const h = studentDrawCanvas.height;
      ctx.clearRect(0, 0, w, h);

      if (!this.studentDrawStrokes || this.studentDrawStrokes.length === 0) return;

      this.studentDrawStrokes.forEach(stroke => {
        if (!stroke.points || stroke.points.length === 0) return;
        ctx.save();
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        stroke.points.forEach((pt, i) => {
          if (i === 0) ctx.moveTo(pt[0] * w, pt[1] * h);
          else ctx.lineTo(pt[0] * w, pt[1] * h);
        });
        ctx.stroke();
        ctx.restore();
      });
    }

    // 提交學生端手繪作答 (圖 1: 依據老師設定決定是否包含簡報畫面底圖，預設為不包含)
    submitStudentDrawing() {
      const slide = this.getCurrentSlide();
      if (!slide) return;
      if (!this.studentDrawStrokes || this.studentDrawStrokes.length === 0) {
        this.notify('提示', '請先在畫面上進行手繪標記後再送出作答！');
        return;
      }
      const { studentDrawCanvas } = this.els;
      if (!studentDrawCanvas) return;

      const drawQ = (slide.questions || []).find(q => q.type === 'draw') || { id: 'q_draw' };
      const shouldIncludeBg = Boolean(drawQ.includeSlideBg);

      const doSubmit = (dataUrl) => {
        this.sendSubmission(slide, { answers: { [drawQ.id]: '手繪標記作答' }, drawDataUrl: dataUrl }, '您的手繪標記作答已成功傳送給老師！');
      };

      if (shouldIncludeBg) {
        // 包含簡報畫面底圖：合成投影片內容與手繪筆劃
        // 手機畫面較小，底圖至少輸出 1280 像素寬，老師才看得清楚文字
        const exportCanvas = document.createElement('canvas');
        const scale = Math.max(1, 1280 / studentDrawCanvas.width);
        exportCanvas.width = Math.round(studentDrawCanvas.width * scale);
        exportCanvas.height = Math.round(studentDrawCanvas.height * scale);
        const ctx = exportCanvas.getContext('2d');

        if (slide.type === 'image' && slide.bgUrl) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            // 與簡報畫面相同：維持圖片原有比例置中，空白處填底色
            const fit = Math.min(exportCanvas.width / img.naturalWidth, exportCanvas.height / img.naturalHeight);
            const width = img.naturalWidth * fit, height = img.naturalHeight * fit;
            ctx.fillStyle = slide.bgColor || '#0f172a';
            ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
            ctx.drawImage(img, (exportCanvas.width - width) / 2, (exportCanvas.height - height) / 2, width, height);
            ctx.drawImage(studentDrawCanvas, 0, 0, exportCanvas.width, exportCanvas.height);
            doSubmit(exportCanvas.toDataURL('image/webp', 0.8));
          };
          img.onerror = () => {
            ctx.fillStyle = slide.bgColor || '#0f172a';
            ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
            ctx.drawImage(studentDrawCanvas, 0, 0, exportCanvas.width, exportCanvas.height);
            doSubmit(exportCanvas.toDataURL('image/webp', 0.8));
          };
          img.src = slide.bgUrl;
        } else {
          ctx.fillStyle = slide.bgColor || '#1e293b';
          ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
          ctx.drawImage(studentDrawCanvas, 0, 0, exportCanvas.width, exportCanvas.height);
          doSubmit(exportCanvas.toDataURL('image/webp', 0.8));
        }
      } else {
        // 預設為不包含簡報底圖 (圖 1: 僅深色底襯托學生手繪筆劃)
        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = studentDrawCanvas.width;
        exportCanvas.height = studentDrawCanvas.height;
        const ctx = exportCanvas.getContext('2d');
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
        ctx.drawImage(studentDrawCanvas, 0, 0);
        doSubmit(exportCanvas.toDataURL('image/webp', 0.8));
      }
    }

    // 開啟並排對比視窗 (圖 4)
    openComparisonModal() {
      const modal = this.els.modalComparison;
      const container = this.els.comparisonContainer;
      if (!modal || !container) return;

      const slide = this.getCurrentSlide();
      if (!slide) return;
      const pageSubs = (this.submissions && this.submissions[slide.id]) || {};

      const selectedList = Object.entries(pageSubs).filter(([uid]) => this.selectedSubmissionIds.has(uid));
      if (selectedList.length === 0) {
        this.notify('提示', '請先在「即時回應」勾選要比較的作答。');
        return;
      }

      container.replaceChildren();
      for (const [, sub] of selectedList) {
        const card = document.createElement('div');
        card.className = 'presentation-submission-card';
        this.fillSubmissionCard(card, sub);
        container.appendChild(card);
      }

      this.openModal(modal);
    }

    closeComparisonModal() {
      this.closeModal(this.els.modalComparison);
    }

    // 開啟放大檢視作品彈窗
    openZoomModal(dataUrl, studentName = '同學') {
      const modal = this.els.modalImageZoom;
      const img = this.els.imgZoomPreview;
      const title = this.els.txtZoomStudentTitle;
      if (!modal || !img) return;

      img.src = dataUrl;
      if (title) title.textContent = `🔍 ${studentName} 的手繪作答`;
      this.openModal(modal);
    }

    closeZoomModal() {
      this.closeModal(this.els.modalImageZoom);
    }

    // 送出作答至 Firebase
    submitStudentAnswer(answers) {
      this.sendSubmission(this.getCurrentSlide(), { answers: typeof answers === 'object' ? { ...answers } : answers }, '您的作答已即時傳送給老師！');
    }

    // 老師可隨時預覽作答；同學須由老師開放，且在同步廣播中或本頁允許非同步作答
    canAnswer(slide) {
      if (this.isTeacher()) return true;
      return Boolean(slide && !this.results[slide.id] && this.studentCanUsePresentation && (this.isRemoteBroadcastingActive || slide.allowAsyncAnswer));
    }

    // 送出作答：每位同學只寫入自己的位置，重新送出會取代前一次
    async sendSubmission(slide, content, message) {
      if (!slide) return;
      if (!this.canAnswer(slide)) {
        this.notify('無法送出', '老師目前沒有開放作答。');
        return;
      }
      const user = this.getUserInfo();
      const payload = { userName: String(user.name || '同學').slice(0, 40), avatar: user.avatar, ...content };
      try {
        if (typeof db !== 'undefined') {
          await db.ref(`presentation/submissions/${slide.id}/${user.uid}`).set({ ...payload, timestamp: firebase.database.ServerValue.TIMESTAMP });
        }
        // 同學不下載全班作答，自己的作答記在本機以顯示「已提交」
        if (!this._isSubmissionsListenerAttached) {
          (this.submissions[slide.id] ||= {})[user.uid] = { ...payload, timestamp: Date.now() };
        }
        this.notify('✅ 送出成功', message);
        this.render();
      } catch (err) {
        console.warn('簡報作答送出失敗:', err);
        this.notify('❌ 送出失敗', '老師可能已結束簡報或關閉作答，請稍後再試。');
      }
    }

    // 可統計的選項；文字與手繪題沒有固定選項
    getAnswerOptions(q) {
      if (q.type === 'quick_choice') return this.getOptionLabels(q.optCount || 4, q.optStyle || 'abcd');
      if (q.type === 'choice') return q.options || ['A', 'B', 'C', 'D'];
      if (q.type === 'rating') return [1, 2, 3, 4, 5].map(star => `${star} 顆星`);
      return [];
    }

    // 題目的正解；調整選項後已不存在的正解視為沒有設定
    getCorrectAnswer(q) {
      return ['quick_choice', 'choice'].includes(q.type) && this.getAnswerOptions(q).includes(q.correctAnswer) ? q.correctAnswer : '';
    }

    canPublishResults(slide) {
      return Boolean(slide && slide.displayMode !== 'floating' && (slide.questions || []).some(q => this.getAnswerOptions(q).length));
    }

    // 統計本頁作答，不含同學姓名
    buildResults(slide) {
      const answers = Object.values(this.submissions[slide.id] || {}).map(sub => sub?.answers).filter(item => item && typeof item === 'object');
      return {
        questions: (slide.questions || []).map((q, index) => ({ q, index })).filter(({ q }) => this.getAnswerOptions(q).length).map(({ q, index }) => {
          const options = this.getAnswerOptions(q);
          const picked = answers.map(item => (item[q.id] === '○' ? '◯' : item[q.id])).filter(value => options.includes(value));
          const correct = this.getCorrectAnswer(q);
          return { id: q.id, no: index + 1, type: q.type, title: q.title || '', options, counts: options.map(option => picked.filter(value => value === option).length), answered: picked.length, ...(correct ? { correct } : {}) };
        })
      };
    }

    // 某位同學在已公佈頁面的答對題數；沒有設定正解時不顯示
    scoreText(slide, sub) {
      const graded = (slide.questions || []).filter(q => this.getCorrectAnswer(q));
      if (!graded.length) return '';
      const right = graded.filter(q => this.isRightAnswer(q, sub)).length;
      return graded.length === 1 ? (right ? '✅ 答對' : '❌ 未答對') : `${right === graded.length ? '✅' : (right ? '☑️' : '❌')} 答對 ${right}／${graded.length} 題`;
    }

    async writeResults(slideId, results) {
      const previous = this.results[slideId];
      if (results) this.results[slideId] = results; else delete this.results[slideId];
      try {
        await db.ref(`presentation/results/${slideId}`).set(results);
        return true;
      } catch (err) {
        console.warn('簡報統計寫入失敗:', err);
        if (previous) this.results[slideId] = previous; else delete this.results[slideId];
        this.notify('更新失敗', '請檢查網路，或重新登入管理後台後再試一次。');
        return false;
      }
    }

    // 公佈答案：停止本頁作答，並把統計與正解顯示在全班的畫面上
    publishResults() {
      const slide = this.getCurrentSlide();
      if (!this.canBroadcast() || !this.canPublishResults(slide)) return;
      const graded = slide.questions.some(q => this.getCorrectAnswer(q));
      this.showConfirm('📢', graded ? '公佈答案' : '公佈統計', `公佈後會停止本頁作答，並把統計結果${graded ? '與正確答案' : ''}顯示在全班同學的畫面上。`, () => this.showResultsToClass(slide));
    }

    async showResultsToClass(slide) {
      if (!this.canBroadcast()) return false;
      if (!await this.writeResults(slide.id, { ...this.buildResults(slide), publishedAt: Date.now() })) return false;
      this.isTeacherCollapsed = false;
      this.broadcastLiveState(false); // 同學若在其他頁面，會回到老師目前的頁面
      this.render();
      return true;
    }

    // 重新開放作答：收回已公佈的結果
    async reopenAnswers(slideId) {
      if (!this.isTeacher() || !this.results[slideId]) return;
      if (typeof db === 'undefined' || !await this.writeResults(slideId, null)) return;
      this.broadcastLiveState(false);
      this.render();
    }

    // 公佈後作答、題目或正解有變動時更新統計
    refreshResults() {
      if (!this.canBroadcast()) return;
      for (const [slideId, shown] of Object.entries(this.results)) {
        const slide = this.slides.find(item => item.id === slideId);
        if (!slide) continue;
        if (!this.canPublishResults(slide)) { this.reopenAnswers(slideId); continue; }
        const { publishedAt, ...current } = shown, next = this.buildResults(slide);
        if (JSON.stringify(current) !== JSON.stringify(next)) this.writeResults(slideId, { ...next, publishedAt }).then(() => this.render());
      }
    }

    async loadMyAnswers(slideId) {
      const uid = this.getUserInfo().uid;
      if (this.isTeacher() || this.submissions[slideId]?.[uid]) return;
      try {
        const answers = (await db.ref(`presentation/submissions/${slideId}/${uid}/answers`).once('value')).val();
        if (!answers) return;
        (this.submissions[slideId] ||= {})[uid] = { answers };
        this.render();
      } catch (err) { console.warn('讀取自己的簡報作答失敗:', err); }
    }

    // 統計結果；myAnswers 只在同學端傳入，用來標示自己的答案
    renderResults(results, myAnswers) {
      const list = document.createElement('div');
      list.className = 'presentation-results';
      const add = (parent, className, text) => {
        const node = document.createElement('div');
        node.className = className;
        if (text !== undefined) node.textContent = text;
        parent.appendChild(node);
        return node;
      };
      for (const q of results.questions || []) {
        const block = add(list, 'presentation-result-question');
        add(block, 'presentation-student-q-title', `${q.no}. ${q.title || '請作答'}`);
        q.options.forEach((option, index) => {
          const count = Number(q.counts?.[index]) || 0, percent = q.answered ? Math.round(count / q.answered * 100) : 0;
          const row = add(block, `presentation-result-row${option === q.correct ? ' is-correct' : ''}`);
          add(row, 'presentation-result-bar').style.width = `${percent}%`;
          add(row, 'presentation-result-label', `${option === q.correct ? '✅ ' : ''}${option}`);
          add(row, 'presentation-result-count', `${count} 人（${percent}%）`);
        });
        let summary = `${q.answered} 人作答`;
        if (q.correct) {
          const right = Number(q.counts?.[q.options.indexOf(q.correct)]) || 0;
          summary = `答對率 ${q.answered ? Math.round(right / q.answered * 100) : 0}%（${right}／${q.answered} 人）`;
        } else if (q.type === 'rating' && q.answered) {
          summary = `平均 ${(q.counts.reduce((sum, count, index) => sum + count * (index + 1), 0) / q.answered).toFixed(1)} 顆星，${summary}`;
        }
        add(block, 'presentation-result-summary', summary);
        if (myAnswers) {
          const mine = myAnswers[q.id] === '○' ? '◯' : myAnswers[q.id];
          add(block, 'presentation-result-mine', mine ? `您的答案：${mine}${q.correct ? (mine === q.correct ? '　✅ 答對了' : '　❌ 未答對') : ''}` : '您沒有作答這一題');
        }
      }
      return list;
    }

    // 老師端：公佈或重新開放按鈕
    createPublishButton(slide) {
      const published = this.results[slide.id];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `presentation-tool-btn presentation-publish-btn${published ? '' : ' active'}`;
      button.textContent = published ? '🔓 重新開放' : (slide.questions.some(q => this.getCorrectAnswer(q)) ? '📢 公佈答案' : '📢 公佈統計');
      if (published) button.title = '收回結果，讓同學重新作答';
      button.onclick = () => (published ? this.reopenAnswers(slide.id) : this.publishResults());
      return button;
    }

    // 重設本頁提交記錄 (全螢幕友好)
    resetSubmissions() {
      if (!this.isTeacher()) return;
      const slide = this.getCurrentSlide();
      if (!slide) return;

      this.showConfirm('🗑️', '重置本頁回應', '確定要清空本頁所有同學的作答回應記錄嗎？此動作無法復原。', () => {
        if (typeof db !== 'undefined') {
          db.ref(`presentation/submissions/${slide.id}`).remove().catch(() => {});
        }
        delete this.submissions[slide.id];
        delete this.awarded[slide.id];
        delete this.correctRewarded[slide.id];
        if (this.results[slide.id]) this.reopenAnswers(slide.id);
        this.renderSubmissionsSidebar();
        this.notify('已重置', '本頁作答記錄已清空！');
      });
    }

    // 下載回應 CSV 表格
    downloadResponsesCsv() {
      const slide = this.getCurrentSlide();
      if (!slide) return;
      const pageSubs = (this.submissions && this.submissions[slide.id]) || {};
      const entries = Object.values(pageSubs);

      if (entries.length === 0) {
        this.notify('提示', '目前本頁尚無任何提交記錄可下載。');
        return;
      }

      const graded = (slide.questions || []).some(q => this.getCorrectAnswer(q));
      let csvContent = `\uFEFF學生姓名,作答內容,${graded ? '答對情形,' : ''}提交時間\n`;
      entries.forEach(sub => {
        const name = (sub.userName || '').replace(/"/g, '""');
        let ansStr = '';
        if (typeof sub.answers === 'string') {
          ansStr = sub.answers;
        } else if (typeof sub.answers === 'object') {
          ansStr = Object.values(sub.answers).join('; ');
        }
        if (sub.drawDataUrl) {
          ansStr += (ansStr ? ' ; ' : '') + '[手繪標記作答作品]';
        }
        ansStr = ansStr.replace(/"/g, '""');
        const time = sub.timestamp ? new Date(sub.timestamp).toLocaleString() : '';
        csvContent += `"${name}","${ansStr}",${graded ? `"${this.scoreText(slide, sub).replace(/^\S+ /, '')}",` : ''}"${time}"\n`;
      });

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `簡報第${this.currentSlideIndex + 1}頁作答統計_${Date.now()}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    // 更新全螢幕切換按鈕文字與狀態 (項目 4：全螢幕 <-> 恢復為視窗)
    updateFullscreenButtonUI() {
      const btn = this.els.btnFullscreen || document.getElementById('btnSlideFullscreen');
      if (!btn) return;
      const isFullscreen = Boolean(
        document.fullscreenElement && (
          document.fullscreenElement === this.els.panel ||
          (this.els.panel && this.els.panel.contains(document.fullscreenElement))
        )
      );

      if (isFullscreen) {
        btn.innerHTML = '🗗 恢復為視窗';
        btn.title = '點擊結束全螢幕，恢復為一般視窗 (或按 Esc)';
        btn.classList.add('is-fullscreen-active');
      } else {
        btn.innerHTML = '⛶ 全螢幕';
        btn.title = '進入全螢幕同步簡報';
        btn.classList.remove('is-fullscreen-active');
      }
    }

    // 追蹤開啟系統檔案選取器前的全螢幕狀態
    trackFullscreenBeforeFile() {
      const panel = this.els.panel;
      this.wasFullscreenBeforeFile = Boolean(
        document.fullscreenElement && (
          document.fullscreenElement === panel ||
          (panel && panel.contains(document.fullscreenElement))
        )
      );
    }

    // 嘗試無縫恢復全螢幕狀態
    tryRestoreFullscreen() {
      const panel = this.els.panel;
      if (this.wasFullscreenBeforeFile && panel && !document.fullscreenElement) {
        panel.requestFullscreen().then(() => {
          this.updateFullscreenButtonUI();
        }).catch(() => {});
      }
    }

    // 全螢幕切換
    toggleFullscreen() {
      const panel = this.els.panel;
      if (!panel) return;

      if (!document.fullscreenElement) {
        panel.requestFullscreen().then(() => {
          this.updateFullscreenButtonUI();
        }).catch(err => {
          console.error('Fullscreen request error:', err);
        });
      } else {
        this.wasFullscreenBeforeFile = false;
        document.exitFullscreen().then(() => {
          this.updateFullscreenButtonUI();
        }).catch(() => {});
      }
    }

    // 收合 / 展開左側簡報縮圖側欄（教師端與學生端皆支援）
    toggleLeftSidebar(expand = null) {
      const sidebar = document.getElementById('presentationLeftSidebar');
      const expandBtn = document.getElementById('btnExpandLeftSidebar');
      if (!sidebar) return;
      const isCurrentlyCollapsed = sidebar.classList.contains('is-collapsed');
      const shouldExpand = expand !== null ? Boolean(expand) : isCurrentlyCollapsed;

      if (shouldExpand) {
        sidebar.classList.remove('is-collapsed');
        if (expandBtn) expandBtn.style.display = 'none';
      } else {
        sidebar.classList.add('is-collapsed');
        if (expandBtn) expandBtn.style.display = 'inline-flex';
      }

      setTimeout(() => this.updateCanvasDimensions(), 60);
      setTimeout(() => this.updateCanvasDimensions(), 280);
    }

    // 收合 / 展開右側即時回應側欄（教師端支援）
    toggleRightSidebar(expand = null) {
      const sidebar = document.getElementById('presentationRightSidebar');
      const expandBtn = document.getElementById('btnExpandRightSidebar');
      if (!sidebar) return;
      const isCurrentlyCollapsed = sidebar.classList.contains('is-collapsed');
      const shouldExpand = expand !== null ? Boolean(expand) : isCurrentlyCollapsed;

      if (shouldExpand) {
        sidebar.classList.remove('is-collapsed');
        if (expandBtn) expandBtn.style.display = 'none';
      } else {
        sidebar.classList.add('is-collapsed');
        if (expandBtn && this.canControlPresentation()) {
          expandBtn.style.display = 'inline-flex';
        }
      }

      setTimeout(() => this.updateCanvasDimensions(), 60);
      setTimeout(() => this.updateCanvasDimensions(), 280);
    }

    // ===== 彈窗邏輯：匯入 / 匯出 (圖 3，修復 Item 2) =====
    openImportExportModal() {
      this.openModal(this.els.modalImportExport);
    }

    closeImportExportModal() {
      this.closeModal(this.els.modalImportExport);
    }

    // 觸發 PDF 上傳 (使用 pdf.js 逐頁解析)
    triggerPdfUpload() {
      if (!this.markAsHost()) return;
      if (!window.pdfjsLib) {
        this.notify('錯誤', 'PDF.js 解析庫載入中，請稍候重試。');
        return;
      }
      this.trackFullscreenBeforeFile();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf';
      input.onchange = (e) => {
        this.tryRestoreFullscreen();
        this.handlePdfFile(e.target.files[0]);
      };
      input.click();
    }

    // 解析 PDF 檔案並開啟選頁彈窗
    async handlePdfFile(file) {
      if (!file) return;
      this.closeImportExportModal();
      this.notify('解析中', '正在逐頁讀取 PDF 內容，請稍候...');

      try {
        const buffer = await file.arrayBuffer();
        this.currentPdfDoc = await pdfjsLib.getDocument({ data: buffer }).promise;
        this.selectedPdfPages.clear();
        this.openPdfPickerModal();
      } catch (err) {
        console.error('PDF parsing error:', err);
        this.notify('解析失敗', '無法讀取 PDF 檔案，請確認檔案格式是否正確。');
      }
    }

    // 開啟 PDF 逐頁勾選彈窗
    openPdfPickerModal() {
      const modal = this.els.modalPdfPicker;
      const container = this.els.pdfPagesContainer;
      if (!modal || !container || !this.currentPdfDoc) return;

      container.innerHTML = '';
      const resolution = document.getElementById('presentationPdfResolution');
      const customWrap = document.getElementById('presentationPdfCustomWrap');
      const customWidth = document.getElementById('presentationPdfCustomWidth');
      if (resolution && customWrap && customWidth) {
        resolution.value = '1000';
        customWidth.value = '1000';
        customWrap.hidden = true;
        resolution.onchange = () => { customWrap.hidden = resolution.value !== 'custom'; };
      }
      this.openModal(modal);
      const numPages = this.currentPdfDoc.numPages;

      for (let i = 1; i <= numPages; i++) {
        const pageItem = document.createElement('div');
        pageItem.style.display = 'flex';
        pageItem.style.flexDirection = 'column';
        pageItem.style.alignItems = 'center';
        pageItem.style.gap = '6px';
        pageItem.style.padding = '8px';
        pageItem.style.background = '#f8fafc';
        pageItem.style.borderRadius = '8px';
        pageItem.style.border = '1px solid #cbd5e1';
        pageItem.style.cursor = 'pointer';

        pageItem.innerHTML = `
          <canvas id="pdfPreviewCanvas_${i}" style="width: 140px; aspect-ratio: 16/9; object-fit: contain; background: white; border: 1px solid var(--border-color); border-radius: 4px;"></canvas>
          <label style="font-size: 14px; font-weight: 600; color: var(--text-primary); cursor: pointer; display: flex; align-items: center; gap: 4px;">
            <input type="checkbox" class="pdf-page-checkbox" data-page="${i}" checked> 第 ${i} 頁
          </label>
        `;

        this.selectedPdfPages.add(i);

        const chk = pageItem.querySelector('.pdf-page-checkbox');
        chk.onchange = () => {
          if (chk.checked) this.selectedPdfPages.add(i);
          else this.selectedPdfPages.delete(i);
        };

        pageItem.onclick = (e) => {
          if (e.target !== chk) {
            chk.checked = !chk.checked;
            chk.dispatchEvent(new Event('change'));
          }
        };

        container.appendChild(pageItem);

        // 渲染縮圖
        this.currentPdfDoc.getPage(i).then(page => {
          const canvas = document.getElementById(`pdfPreviewCanvas_${i}`);
          if (!canvas) return;
          const viewport = page.getViewport({ scale: 0.3 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport });
        });
      }
    }

    closePdfPickerModal() {
      this.closeModal(this.els.modalPdfPicker);
      this.currentPdfDoc = null;
      this.tryRestoreFullscreen();
    }

    // 確認將勾選的 PDF 頁數轉換並加入簡報
    async confirmImportPdfPages() {
      if (!this.isTeacher()) return;
      if (!this.currentPdfDoc || this.selectedPdfPages.size === 0) {
        this.notify('提示', '請至少勾選一頁 PDF！');
        return;
      }
      const resolution = document.getElementById('presentationPdfResolution');
      const customWidth = document.getElementById('presentationPdfCustomWidth');
      const requestedWidth = Number(resolution?.value === 'custom' ? customWidth?.value : resolution?.value);
      if (!Number.isInteger(requestedWidth) || requestedWidth < 100 || requestedWidth > 4096) {
        this.notify('解析度不正確', '圖片寬度請輸入 100～4096 的整數像素。');
        return;
      }
      this.tryRestoreFullscreen();

      const sortedPages = Array.from(this.selectedPdfPages).sort((a, b) => a - b);
      this.notify('轉換中', `正在將 ${sortedPages.length} 頁 PDF 轉為簡報內容...`);

      for (const pageNum of sortedPages) {
        const page = await this.currentPdfDoc.getPage(pageNum);
        const unscaledViewport = page.getViewport({ scale: 1.0 });
        // 使用所選圖片寬度，頁面高度依 PDF 原始比例計算。
        const viewport = page.getViewport({ scale: requestedWidth / unscaledViewport.width });
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = requestedWidth;
        tempCanvas.height = Math.max(1, Math.round(viewport.height));
        await page.render({ canvasContext: tempCanvas.getContext('2d'), viewport }).promise;

        // 使用 0.75 品質 WebP，相較原 JPEG 畫質更清晰但體積大幅縮減 40% 以上
        const imgDataUrl = tempCanvas.toDataURL('image/webp', 0.75);
        this.slides.push({
          id: 'slide_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          type: 'image',
          bgColor: '#0f172a',
          bgUrl: imgDataUrl,
          externalLinks: [],
          externalUrl: '',
          externalUrlTitle: '',
          urlPosition: 'center',
          urlTarget: 'iframe',
          displayMode: 'step',
          allowAsyncAnswer: false,
          questions: []
        });
      }

      this.closePdfPickerModal();
      this.currentSlideIndex = this.slides.length - sortedPages.length;
      this.render();
      if (this.isPresenting) this.broadcastLiveState(true);
      this.notify('匯入成功', `已將 ${sortedPages.length} 頁 PDF 成功設為簡報頁面！`);
    }

    async ensureBackupZipLibrary() {
      if (window.JSZip) return window.JSZip;
      if (!this.backupZipLibraryPromise) {
        this.backupZipLibraryPromise = new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
          script.onload = () => window.JSZip ? resolve(window.JSZip) : reject(new Error('ZIP 元件無法使用'));
          script.onerror = () => reject(new Error('無法載入 ZIP 元件，請檢查網路連線'));
          document.head.appendChild(script);
        }).catch(error => { this.backupZipLibraryPromise = null; throw error; });
      }
      return this.backupZipLibraryPromise;
    }

    async exportZipBackup() {
      if (!this.slides.length) { this.notify('提示', '目前簡報無任何內容可匯出！'); return; }
      try {
        const JSZip = await this.ensureBackupZipLibrary();
        const zip = new JSZip();
        zip.file('presentation_data.json', JSON.stringify({ version: '1.0', exportedAt: new Date().toISOString(), slides: this.slides }));
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `同步簡報備份_${Date.now()}.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.closeImportExportModal();
        this.notify('匯出成功', '簡報 ZIP 壓縮備份已下載完成！');
      } catch (error) { this.notify('匯出失敗', error.message || '無法建立 ZIP 備份'); }
    }

    // 匯出 JSON 備份
    exportJsonBackup() {
      if (this.slides.length === 0) {
        this.notify('提示', '目前簡報無任何內容可匯出！');
        return;
      }

      const backupData = {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        slides: this.slides
      };

      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `同步簡報備份_${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      this.closeImportExportModal();
      this.notify('匯出成功', '簡報 JSON 備份檔案已下載完成！');
    }

    // 從 JSON 或 ZIP 匯入
    triggerJsonImport() {
      if (!this.markAsHost()) return;
      this.trackFullscreenBeforeFile();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,.zip,application/json,application/zip';
      input.onchange = async (event) => {
        this.tryRestoreFullscreen();
        const file = event.target.files[0];
        if (!file) return;
        try {
          let json;
          if (/\.zip$/i.test(file.name)) {
            const JSZip = await this.ensureBackupZipLibrary();
            const zip = await JSZip.loadAsync(await file.arrayBuffer());
            const entry = zip.file('presentation_data.json');
            if (!entry) throw new Error('壓縮檔中找不到簡報資料');
            json = await entry.async('string');
          } else {
            json = await file.text();
          }
          const data = JSON.parse(json);
          if (!data || !Array.isArray(data.slides)) throw new Error('簡報資料格式不正確');
          this.slides = data.slides;
          this.currentSlideIndex = 0;
          this.render();
          if (this.isPresenting) this.broadcastLiveState(true);
          this.closeImportExportModal();
          this.notify('匯入成功', `成功匯入 ${this.slides.length} 頁簡報！`);
        } catch (error) {
          this.notify('匯入失敗', error.message || '無法讀取簡報備份檔案');
        }
      };
      input.click();
    }

    // ===== 雲端教材庫核心方法 (存檔、載入、跨班複製、刪除) =====
    openCloudBankModal() {
      if (!this.markAsHost()) return;
      const modal = this.els.modalCloudBank || document.getElementById('modalPresentationCloudBank');
      if (!modal) return;
      this.openModal(modal);
      this.loadCloudBankData(false);
    }

    closeCloudBankModal() {
      const modal = this.els.modalCloudBank || document.getElementById('modalPresentationCloudBank');
      if (!modal) return;
      this.closeModal(modal);
    }

    async loadCloudBankData(showNotification = false) {
      if (typeof db === 'undefined' || !this.isTeacher()) return;
      const container = document.getElementById('presentationBankListContainer');
      if (container && (!this.materialsBank || Object.keys(this.materialsBank).length === 0)) {
        container.innerHTML = '<div style="text-align: center; padding: 40px; color: var(--text-muted); font-size: 14px;">⏳ 正在連線讀取雲端教材清單...</div>';
      }
      try {
        const snap = await db.ref('presentation_materials').once('value');
        this.materialsBank = snap.val() || {};
        this.renderCloudBankList();
        if (showNotification) {
          this.notify('🔄 已更新', '已重新整理雲端教材清單！');
        }
      } catch (err) {
        console.error('loadCloudBankData error:', err);
        if (container) {
          container.innerHTML = `<div style="text-align: center; padding: 40px; color: var(--danger-color); font-size: 14px;">❌ 讀取教材失敗：${err.message || '網路逾時'}</div>`;
        }
      }
    }

    mountCloudBankListener() {
      this.loadCloudBankData(false);
    }

    unmountCloudBankListener() {
      // 保持空函式相容
    }

    onBankSearchInput(query) {
      this.materialSearchQuery = query || '';
      this.renderCloudBankList();
    }

    refreshCloudBankList() {
      this.loadCloudBankData(true);
    }

    // 彈出儲存目前簡報對話框 (支援建立新教材或更新現有教材)
    promptSaveCurrentPresentation() {
      if (!this.slides || this.slides.length === 0) {
        this.notify('提示', '目前無任何簡報內容可儲存！請先上傳 PDF 或新增簡報頁面。');
        return;
      }
      this.openSaveChoiceModal();
    }

    // 開啟儲存教材選擇彈窗 (建立新教材 vs 更新現有教材)
    openSaveChoiceModal() {
      const modal = document.getElementById('modalPresentationSaveChoice');
      if (!modal) return;

      const now = new Date();
      const defaultTitle = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} 簡報教材`;

      const newTitleInput = document.getElementById('presSaveNewTitleInput');
      if (newTitleInput) {
        newTitleInput.value = this.currentLoadedMaterialTitle || defaultTitle;
      }

      // 填充現有教材下拉選單
      const selectEl = document.getElementById('presSaveTargetMaterialSelect');
      const updateCard = document.getElementById('presSaveOptionUpdateCard');
      const bankItems = Object.values(this.materialsBank || {});

      if (selectEl) {
        selectEl.innerHTML = '';
        if (bankItems.length > 0) {
          const sortedItems = bankItems.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          sortedItems.forEach(item => {
            const opt = document.createElement('option');
            opt.value = item.id;
            const sCount = item.slideCount || (item.slides ? item.slides.length : 0);
            opt.textContent = `${item.title || '未命名教材'} (${sCount} 頁)`;
            if (this.currentLoadedMaterialId && item.id === this.currentLoadedMaterialId) {
              opt.selected = true;
            }
            selectEl.appendChild(opt);
          });
        }
      }

      // 若教材庫目前無任何現有檔案，更新選項反灰或隱藏
      if (updateCard) {
        if (bankItems.length === 0) {
          updateCard.style.opacity = '0.5';
          updateCard.style.pointerEvents = 'none';
        } else {
          updateCard.style.opacity = '1';
          updateCard.style.pointerEvents = 'auto';
        }
      }

      // 預設選取狀態：若是由某教材載入且該教材存在，預設選取「更新現有教材」，否則選取「建立新教材」
      if (this.currentLoadedMaterialId && this.materialsBank && this.materialsBank[this.currentLoadedMaterialId]) {
        this.selectSaveMode('update');
      } else {
        this.selectSaveMode('new');
      }

      this.openModal(modal);
    }

    // 切換儲存模式 (new | update)
    selectSaveMode(mode) {
      const radioNew = document.getElementById('presSaveRadioNew');
      const radioUpdate = document.getElementById('presSaveRadioUpdate');
      const newCard = document.getElementById('presSaveOptionNewCard');
      const updateCard = document.getElementById('presSaveOptionUpdateCard');
      const newWrap = document.getElementById('presSaveNewNameWrap');
      const updateWrap = document.getElementById('presSaveUpdateSelectWrap');

      if (mode === 'update') {
        const bankItems = Object.keys(this.materialsBank || {});
        if (bankItems.length === 0) {
          mode = 'new';
        }
      }

      if (mode === 'new') {
        if (radioNew) radioNew.checked = true;
        if (radioUpdate) radioUpdate.checked = false;
        if (newCard) {
          newCard.style.borderColor = 'var(--accent-color)';
          newCard.style.backgroundColor = 'rgba(102, 126, 234, 0.05)';
        }
        if (updateCard) {
          updateCard.style.borderColor = 'var(--border-color)';
          updateCard.style.backgroundColor = 'var(--bg-card)';
        }
        if (newWrap) newWrap.style.display = 'block';
        if (updateWrap) updateWrap.style.display = 'none';
      } else {
        if (radioNew) radioNew.checked = false;
        if (radioUpdate) radioUpdate.checked = true;
        if (newCard) {
          newCard.style.borderColor = 'var(--border-color)';
          newCard.style.backgroundColor = 'var(--bg-card)';
        }
        if (updateCard) {
          updateCard.style.borderColor = 'var(--accent-color)';
          updateCard.style.backgroundColor = 'rgba(102, 126, 234, 0.05)';
        }
        if (newWrap) newWrap.style.display = 'none';
        if (updateWrap) updateWrap.style.display = 'block';
      }
    }

    // 關閉儲存模式選擇彈窗
    closeSaveChoiceModal() {
      const modal = document.getElementById('modalPresentationSaveChoice');
      if (modal) {
        this.closeModal(modal);
      }
    }

    // 確認執行儲存 (建立新教材或更新現有教材)
    async confirmSaveChoice() {
      const isNew = document.getElementById('presSaveRadioNew')?.checked;
      if (isNew) {
        const inputEl = document.getElementById('presSaveNewTitleInput');
        const title = (inputEl ? inputEl.value : '').trim();
        if (!title) {
          this.notify('提示', '請輸入教材名稱！');
          if (inputEl) inputEl.focus();
          return;
        }
        this.closeSaveChoiceModal();
        await this.saveCurrentPresentationToCloud(title, null);
      } else {
        const selectEl = document.getElementById('presSaveTargetMaterialSelect');
        const targetId = selectEl ? selectEl.value : null;
        if (!targetId || !this.materialsBank || !this.materialsBank[targetId]) {
          this.notify('提示', '請選擇要更新覆蓋的現有教材！');
          return;
        }
        const targetMaterial = this.materialsBank[targetId];
        const targetTitle = targetMaterial.title || '現有教材';
        this.closeSaveChoiceModal();
        await this.saveCurrentPresentationToCloud(targetTitle, targetId);
      }
    }

    // 儲存目前簡報至雲端教材庫 (targetMaterialId 為 null 時建立新教材；傳入 ID 時更新現有教材)
    async saveCurrentPresentationToCloud(title, targetMaterialId = null) {
      if (!this.markAsHost()) return;
      if (!this.slides || this.slides.length === 0) {
        this.notify('提示', '目前無任何簡報內容可儲存！');
        return;
      }

      const finalTitle = (title || '').trim();
      if (!finalTitle) return;

      const isUpdate = Boolean(targetMaterialId);
      this.notify('處理中', isUpdate ? `正在覆蓋更新簡報教材「${finalTitle}」至雲端...` : '正在打包儲存全新簡報教材至雲端...');

      try {
        let totalQuestions = 0;
        this.slides.forEach(s => {
          if (Array.isArray(s.interactiveQuestions)) {
            totalQuestions += s.interactiveQuestions.length;
          }
        });

        let totalAnnotations = 0;
        if (this.annotations) {
          Object.values(this.annotations).forEach(arr => {
            if (Array.isArray(arr)) totalAnnotations += arr.length;
          });
        }

        const materialId = targetMaterialId || `pres_mat_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const myUser = this.getUserInfo();
        const existingData = (isUpdate && this.materialsBank) ? this.materialsBank[materialId] : null;

        const materialData = {
          id: materialId,
          title: finalTitle,
          createdAt: existingData?.createdAt || Date.now(),
          updatedAt: Date.now(),
          createdBy: existingData?.createdBy || (myUser.name || '老師'),
          updatedBy: myUser.name || '老師',
          slideCount: this.slides.length,
          annotationCount: totalAnnotations,
          questionCount: totalQuestions,
          slides: this.slides,
          annotations: this.annotations || {}
        };

        if (typeof db === 'undefined') throw new Error('資料庫未連線');

        const { slides, annotations, ...metadata } = materialData;
        const summary = await BoardArchiveStore.save(db.ref(), 'presentation_materials', 'presentation_material_data', materialId, metadata, { slides, annotations });

        // 記錄當前載入的教材資訊
        this.currentLoadedMaterialId = materialId;
        this.currentLoadedMaterialTitle = finalTitle;

        this.notify('🎉 儲存成功', isUpdate ? `已成功覆蓋更新簡報教材「${finalTitle}」！` : `簡報教材「${finalTitle}」已成功儲存為全新雲端教材！`);
        if (!this.materialsBank) this.materialsBank = {};
        this.materialsBank[materialId] = summary;
        this.renderCloudBankList();
      } catch (err) {
        console.error('saveCurrentPresentationToCloud error:', err);
        this.notify('儲存失敗', err.message || '儲存簡報教材時發生錯誤');
      }
    }

    // 渲染雲端教材卡片清單
    renderCloudBankList() {
      const container = document.getElementById('presentationBankListContainer');
      const countBadge = document.getElementById('presentationBankCountBadge');
      if (!container) return;

      const keys = Object.keys(this.materialsBank || {});
      if (countBadge) {
        countBadge.textContent = `共 ${keys.length} 筆簡報教材`;
      }

      if (keys.length === 0) {
        container.innerHTML = `
          <div style="color: var(--text-muted); text-align: center; font-size: 14px; padding: 36px 20px; background: var(--bg-card); border-radius: 10px; border: 1.5px dashed var(--border-color); line-height: 1.6;">
            目前尚無儲存的簡報教材。<br>
            您可以點選上方「➕ 儲存目前簡報為教材」將課堂的簡報內容永久儲存在雲端！
          </div>
        `;
        return;
      }

      const query = (this.materialSearchQuery || '').toLowerCase().trim();
      const sortedKeys = keys.sort((a, b) => {
        const itemA = this.materialsBank[a];
        const itemB = this.materialsBank[b];
        return (itemB.createdAt || 0) - (itemA.createdAt || 0);
      });

      const filteredKeys = sortedKeys.filter(k => {
        if (!query) return true;
        const item = this.materialsBank[k];
        if (!item) return false;
        const title = (item.title || '').toLowerCase();
        const creator = (item.createdBy || '').toLowerCase();
        return title.includes(query) || creator.includes(query);
      });

      if (filteredKeys.length === 0) {
        container.innerHTML = `
          <div style="color: var(--text-muted); text-align: center; font-size: 14px; padding: 24px 20px; background: var(--bg-card); border-radius: 10px; border: 1px dashed var(--border-color);">
            查無符合「${this.escapeHtml(this.materialSearchQuery)}」的簡報教材
          </div>
        `;
        return;
      }

      container.innerHTML = filteredKeys.map(k => {
        const item = this.materialsBank[k];
        const sCount = item.slideCount || (item.slides ? item.slides.length : 0);
        const aCount = item.annotationCount !== undefined ? item.annotationCount : 0;
        const qCount = item.questionCount !== undefined ? item.questionCount : 0;
        const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleString('zh-TW', { hour12: false }) : '未知時間';

        return `
          <div class="presentation-bank-card">
            <div style="display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0;">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-weight: 700; font-size: 15px; color: var(--text-primary);">${this.escapeHtml(item.title || '簡報教材')}</span>
                <span style="background: rgba(102, 126, 234, 0.12); color: var(--accent-color); font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">📑 ${sCount} 頁簡報</span>
                ${aCount > 0 ? `<span style="background: rgba(249, 115, 22, 0.12); color: #f97316; font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">✏️ ${aCount} 處標記</span>` : ''}
                ${qCount > 0 ? `<span style="background: rgba(52, 199, 89, 0.12); color: var(--success-color); font-size: 14px; padding: 2px 8px; border-radius: 6px; font-weight: 600;">❓ ${qCount} 道互動題</span>` : ''}
              </div>
              <div style="display: flex; align-items: center; gap: 14px; font-size: 14px; color: var(--text-secondary); flex-wrap: wrap;">
                <span>👤 建立者：${this.escapeHtml(item.createdBy || '老師')}</span>
                <span>🕒 建立時間：${dateStr}</span>
              </div>
            </div>
            <div style="display: flex; gap: 6px; flex-shrink: 0; align-items: center; flex-wrap: wrap;">
              <button type="button" class="presentation-tool-btn active" onclick="window.presentationManager.openLoadChoiceModal('${k}')" style="height: 32px; padding: 0 12px; font-size: 14px; border-radius: 10px; font-weight: bold;" title="載入此簡報檔案">🚀 載入</button>
              <button type="button" class="presentation-tool-btn" onclick="window.presentationManager.copyPresentationMaterial('${k}')" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px; font-weight: bold; color: var(--accent-color); border-color: var(--accent-color);" title="複製此簡報教材到其他班級">📤 複製</button>
              <button type="button" class="presentation-tool-btn" onclick="window.presentationManager.downloadMaterialJson('${k}')" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px; font-weight: bold;" title="下載此教材的 JSON 備份檔案">📥 下載</button>
              <button type="button" class="presentation-tool-btn danger" onclick="window.presentationManager.deletePresentationMaterial('${k}')" style="height: 32px; padding: 0 10px; font-size: 14px; border-radius: 10px;" title="刪除此教材">🗑️</button>
            </div>
          </div>
        `;
      }).join('');
    }

    // 開啟載入模式選擇彈窗 (共編 vs 唯讀)
    openLoadChoiceModal(materialId) {
      const material = this.materialsBank && this.materialsBank[materialId];
      if (!material) return;
      this.pendingLoadMaterialId = materialId;

      const titleEl = document.getElementById('presentationLoadChoiceTitle');
      if (titleEl) {
        titleEl.textContent = material.title || '簡報教材';
      }

      const modal = this.els.modalLoadChoice || document.getElementById('modalPresentationLoadChoice');
      if (modal) {
        this.openModal(modal);
      }
    }

    // 關閉載入模式選擇彈窗
    closeLoadChoiceModal() {
      this.pendingLoadMaterialId = null;
      const modal = this.els.modalLoadChoice || document.getElementById('modalPresentationLoadChoice');
      if (modal) {
        this.closeModal(modal);
      }
    }

    // 確認載入教材
    async confirmLoadMaterial(mode = 'edit') {
      if (!this.pendingLoadMaterialId) return;
      const materialId = this.pendingLoadMaterialId;
      const material = this.materialsBank && this.materialsBank[materialId];
      if (!material) {
        this.notify('錯誤', '找不到該教材資料！');
        this.closeLoadChoiceModal();
        return;
      }

      if (!this.markAsHost()) return;
      this.notify('載入中', `正在載入簡報「${material.title}」...`);

      try {
        // 1. 僅在載入時下載壓縮教材並檢查內容
        // 支援 2026-11-07 前的舊版內嵌教材，並於背景自動轉存為新格式
        const content = await BoardArchiveStore.loadItem(db.ref(), 'presentation_materials', 'presentation_material_data', materialId, material, 'presentation',
          summary => { if (this.materialsBank) this.materialsBank[materialId] = summary; });
        if (!content || !Array.isArray(content.slides)) throw new Error('教材內容不完整');
        this.slides = JSON.parse(JSON.stringify(content.slides));
        this.annotations = JSON.parse(JSON.stringify(content.annotations || {}));
        this.currentSlideIndex = 0;
        this.currentLoadedMaterialId = materialId;
        this.currentLoadedMaterialTitle = material.title || '';

        // 2. 依模式更新權限 (需求 3：學生可以參與互動 vs 僅老師操作簡報)
        const isReadOnly = mode === 'readonly';
        this.studentCanUsePresentation = !isReadOnly;
        if (typeof db !== 'undefined') {
          await db.ref('presentation/settings').update({
            studentCanUsePresentation: !isReadOnly
          });
        }
        this.updatePermissionsUI();

        // 3. 渲染本地畫面 (需求 1：載入後先不自動開啟同步廣播，待老師點擊開始同步再廣播)
        this.isPresenting = false;
        this.updateSyncButtonUI();
        this.render();

        this.closeLoadChoiceModal();
        this.closeCloudBankModal();

        this.notify(
          '載入完成',
          isReadOnly
            ? `簡報「${material.title}」已載入！已設定為「僅老師操作簡報，同學不能參與簡報中的互動」。點擊上方「🚀 開始同步」即可向全班廣播。`
            : `簡報「${material.title}」已載入！已設定為「學生可以參與簡報中的互動」。點擊上方「🚀 開始同步」即可向全班廣播。`
        );
      } catch (err) {
        console.error('confirmLoadMaterial error:', err);
        this.notify('載入失敗', err.message || '載入簡報時發生錯誤');
      }
    }

    // 下載教材備份 JSON
    async downloadMaterialJson(materialId) {
      const material = this.materialsBank && this.materialsBank[materialId];
      if (!material) return;
      let content;
      try {
        content = await BoardArchiveStore.loadItem(db.ref(), 'presentation_materials', 'presentation_material_data', materialId, material, 'presentation',
          summary => { if (this.materialsBank) this.materialsBank[materialId] = summary; });
        if (!content || !Array.isArray(content.slides)) throw new Error('教材內容不完整');
      } catch (error) { this.notify('下載失敗', error.message); return; }
      const backupData = {
        version: '1.0',
        title: material.title,
        exportedAt: new Date().toISOString(),
        slideCount: material.slideCount,
        questionCount: material.questionCount,
        slides: content.slides,
        annotations: content.annotations
      };
      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${material.title || '簡報教材'}_備份.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      this.notify('匯出成功', `已下載「${material.title}」的 JSON 備份檔案！`);
    }

    // 刪除教材
    deletePresentationMaterial(materialId) {
      if (!this.isTeacher()) return;
      const material = this.materialsBank && this.materialsBank[materialId];
      if (!material) return;

      const doDelete = async () => {
        try {
          if (typeof db !== 'undefined') {
            await BoardArchiveStore.remove(db.ref(), 'presentation_materials', 'presentation_material_data', materialId);
          }
          if (this.materialsBank) {
            delete this.materialsBank[materialId];
          }
          this.renderCloudBankList();
          this.notify('🗑️ 刪除成功', `已刪除教材「${material.title || '簡報教材'}」！`);
        } catch (err) {
          this.notify('刪除失敗', err.message || '刪除教材時發生錯誤');
        }
      };

      if (window.app && typeof window.app.showConfirmModal === 'function') {
        window.app.showConfirmModal(
          '🗑️',
          '刪除簡報教材',
          `確定要刪除簡報教材「${material.title || '此教材'}」嗎？刪除後無法復原。`,
          doDelete
        );
      } else {
        window.boardDialog.confirm(`確定要刪除簡報教材「${material.title || '此教材'}」嗎？`, { danger: true }).then(ok => { if (ok) doDelete(); });
      }
    }

    // 跨班級複製簡報教材
    copyPresentationMaterial(materialId) {
      if (window.app && typeof window.app.openSingleItemCopyModal === 'function') {
        window.app.openSingleItemCopyModal('presentationMaterial', materialId);
      } else {
        this.notify('提示', '跨班級複製中心未就緒');
      }
    }

    // ===== 彈窗邏輯：本頁設定 (圖 5 + 多題擴充，修復 Item 2) =====
    openSlideSettingsModal() {
      if (!this.markAsHost()) return;
      const slide = this.getCurrentSlide();
      if (!slide) {
        this.notify('提示', '請先新增簡報頁面後再進行設定。');
        return;
      }
      const modal = this.els.modalSlideSettings;
      if (!modal) return;

      // 初始化外部連結清單暫存 (相容舊版 externalUrl)
      if (Array.isArray(slide.externalLinks) && slide.externalLinks.length > 0) {
        this.tempExternalLinks = JSON.parse(JSON.stringify(slide.externalLinks));
      } else if (slide.externalUrl && slide.externalUrl.trim()) {
        this.tempExternalLinks = [{
          title: slide.externalUrlTitle || '外部連結 1',
          url: slide.externalUrl.trim()
        }];
      } else {
        this.tempExternalLinks = [];
      }
      this.renderExternalLinksConfigList();

      const selUrlPos = document.getElementById('selPresUrlPosition');
      if (selUrlPos) selUrlPos.value = slide.urlPosition || 'center';

      const selUrlTarget = document.getElementById('selPresUrlTarget');
      if (selUrlTarget) selUrlTarget.value = slide.urlTarget || 'iframe';

      const selDisplay = document.getElementById('selPresDisplayMode');
      if (selDisplay) selDisplay.value = slide.displayMode || 'step';

      const selAsync = document.getElementById('selPresAllowAsyncAnswer');
      if (selAsync) selAsync.value = slide.allowAsyncAnswer ? 'true' : 'false';

      this.tempFloatingEmojis = (Array.isArray(slide.floatingEmojis) && slide.floatingEmojis.length > 0)
        ? [...slide.floatingEmojis]
        : ['👍', '💡', '❓', '❤️', '👏', '😂'];

      this.tempQuestions = JSON.parse(JSON.stringify(slide.questions || []));
      this.renderQuestionsBuilderList();
      this.onDisplayModeChange(slide.displayMode || 'step');

      // 分區收合（一次只展開一個）：預設展開學生端互動區
      const linksSection = document.getElementById('presSettingsLinksSection');
      const interactionSection = document.getElementById('presSettingsInteractionSection');
      [linksSection, interactionSection].forEach((section) => {
        if (!section || section.dataset.accordionBound) return;
        section.dataset.accordionBound = '1';
        section.addEventListener('toggle', () => {
          if (!section.open) return;
          [linksSection, interactionSection].forEach((other) => {
            if (other && other !== section) other.open = false;
          });
        });
      });
      if (linksSection) linksSection.open = false;
      if (interactionSection) interactionSection.open = true;
      this.updateSlideSettingsSectionMeta();

      this.openModal(modal);
    }

    /** 更新本頁設定兩個收合分區標題右側的摘要文字 */
    updateSlideSettingsSectionMeta() {
      const linksMeta = document.getElementById('presSettingsLinksMeta');
      if (linksMeta) {
        const count = Array.isArray(this.tempExternalLinks)
          ? this.tempExternalLinks.filter(item => item && String(item.url || '').trim()).length
          : 0;
        linksMeta.textContent = count > 0 ? `已設定 ${count} 個連結` : '未設定';
      }
      const interactionMeta = document.getElementById('presSettingsInteractionMeta');
      if (interactionMeta) {
        const mode = (document.getElementById('selPresDisplayMode') || {}).value || 'step';
        const modeLabel = { step: '分步卡片', scroll: '整頁捲動', floating: '浮動表情條' }[mode] || '分步卡片';
        const qCount = Array.isArray(this.tempQuestions) ? this.tempQuestions.length : 0;
        interactionMeta.textContent = mode === 'floating' ? modeLabel : `${modeLabel}・${qCount} 題`;
      }
    }

    onDisplayModeChange(mode) {
      if (typeof this.updateSlideSettingsSectionMeta === 'function') this.updateSlideSettingsSectionMeta();
      const emojiSection = document.getElementById('presFloatingEmojiConfigSection');
      const questionsSection = document.getElementById('presQuestionsBuilderSection');
      if (mode === 'floating') {
        if (emojiSection) emojiSection.style.display = 'block';
        if (questionsSection) questionsSection.style.display = 'none';
        this.renderFloatingEmojiPicker();
      } else {
        if (emojiSection) emojiSection.style.display = 'none';
        if (questionsSection) questionsSection.style.display = 'block';
      }
    }

    renderFloatingEmojiPicker() {
      const grid = document.getElementById('presFloatingEmojiPickerGrid');
      if (!grid) return;
      grid.innerHTML = '';

      // 預設 16 款常用表情符號 + 老師自訂加入的表情或文字 (Item 7A)
      const default16Emojis = [
        '👍', '💡', '❓', '❤️', '👏', '😂', '🎉', '🤔',
        '😮', '🔥', '✅', '🆘', '🙌', '💯', '🤩', '🙏'
      ];
      if (!Array.isArray(this.tempFloatingEmojis) || this.tempFloatingEmojis.length === 0) {
        this.tempFloatingEmojis = ['👍', '💡', '❓', '❤️', '👏', '😂'];
      }
      if (!Array.isArray(this.customFloatingEmojis)) {
        this.customFloatingEmojis = [];
      }

      const allCandidateEmojis = [...default16Emojis];
      this.customFloatingEmojis.forEach(item => {
        if (item && !allCandidateEmojis.includes(item)) {
          allCandidateEmojis.push(item);
        }
      });
      this.tempFloatingEmojis.forEach(item => {
        if (item && !allCandidateEmojis.includes(item)) {
          allCandidateEmojis.push(item);
        }
      });

      allCandidateEmojis.forEach(emo => {
        const isChecked = this.tempFloatingEmojis.includes(emo);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = `
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 999px;
          border: 2px solid ${isChecked ? '#0ea5e9' : '#cbd5e1'};
          background: ${isChecked ? '#e0f2fe' : '#ffffff'};
          color: ${isChecked ? '#0369a1' : '#64748b'};
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s ease;
        `;
        btn.innerHTML = `<span>${this.escapeHtml(emo)}</span><span style="font-size: 14px;">${isChecked ? '✓' : ''}</span>`;
        btn.onclick = () => this.toggleFloatingEmoji(emo);
        grid.appendChild(btn);
      });

      this.renderStandardEmojiLibrary();
    }

    addCustomFloatingEmoji() {
      if (!this.markAsHost()) return;
      const input = document.getElementById('inputCustomFloatingEmoji');
      if (!input) return;
      const val = (input.value || '').trim();
      if (!val) {
        this.notify('提示', '請先輸入要新增的文字或表情符號！');
        return;
      }
      if (!Array.isArray(this.customFloatingEmojis)) {
        this.customFloatingEmojis = [];
      }
      if (!this.customFloatingEmojis.includes(val)) {
        this.customFloatingEmojis.push(val);
      }
      if (!Array.isArray(this.tempFloatingEmojis)) {
        this.tempFloatingEmojis = [];
      }
      if (!this.tempFloatingEmojis.includes(val)) {
        this.tempFloatingEmojis.push(val);
      }
      input.value = '';
      this.renderFloatingEmojiPicker();
      this.notify('已新增', `已將「${val}」加入浮動表情條並勾選啟用！`);
    }

    toggleStandardEmojiLibrary() {
      const lib = document.getElementById('presStandardEmojiLibrary');
      if (!lib) return;
      const isHidden = lib.style.display === 'none' || !lib.style.display;
      lib.style.display = isHidden ? 'block' : 'none';
      if (isHidden) {
        this.renderStandardEmojiLibrary();
      }
    }

    renderStandardEmojiLibrary() {
      const libGrid = document.getElementById('presStandardEmojiLibraryGrid');
      if (!libGrid) return;
      libGrid.innerHTML = '';

      const standardEmojis = [
        '😀', '😄', '😁', '😆', '😅', '🤣', '😊', '😇', '🙂', '😉', '😍', '🥰',
        '😘', '😎', '🤓', '🧐', '🤨', '😐', '😑', '😶', '🙄', '😏', '😣', '😥',
        '😮', '🤐', '😯', '😪', '😫', '🥱', '😴', '😌', '😛', '😜', '😝', '🤤',
        '😒', '😓', '😔', '😕', '🙃', '🫠', '🫡', '🫢', '🫣', '🫤', '🫨', '🤯',
        '😳', '🥺', '😢', '😭', '😱', '😖', '😣', '😞', '😟', '😤', '😡', '🤬',
        '👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👋', '🤚', '🖐️', '✋',
        '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💪', '🧠', '👀', '❤️', '🧡',
        '💛', '💚', '💙', '💜', '💖', '💯', '💥', '💫', '⭐', '🌟', '✨', '⚡',
        '🔥', '🎉', '🎊', '🎈', '🏆', '🥇', '🎯', '💡', '❓', '❔', '❗', '❕',
        '✅', '☑️', '❌', '⭕', '🆘', '🆗', '🆙', '🆕', '🆒', '🆓', '➕', '➖'
      ];

      standardEmojis.forEach(emo => {
        const isSelected = Array.isArray(this.tempFloatingEmojis) && this.tempFloatingEmojis.includes(emo);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = isSelected ? `點擊取消「${emo}」` : `點擊加入並勾選「${emo}」`;
        btn.style.cssText = `
          width: 34px;
          height: 34px;
          border-radius: 8px;
          border: 1.5px solid ${isSelected ? '#0284c7' : '#e2e8f0'};
          background: ${isSelected ? '#e0f2fe' : '#f8fafc'};
          font-size: 18px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: transform 0.12s;
        `;
        btn.textContent = emo;
        btn.onclick = () => {
          if (!Array.isArray(this.customFloatingEmojis)) this.customFloatingEmojis = [];
          if (!this.customFloatingEmojis.includes(emo)) {
            this.customFloatingEmojis.push(emo);
          }
          this.toggleFloatingEmoji(emo);
        };
        libGrid.appendChild(btn);
      });
    }

    toggleFloatingEmoji(emo) {
      if (!this.markAsHost()) return;
      if (!Array.isArray(this.tempFloatingEmojis)) {
        this.tempFloatingEmojis = ['👍', '💡', '❓', '❤️', '👏', '😂'];
      }
      const idx = this.tempFloatingEmojis.indexOf(emo);
      if (idx >= 0) {
        if (this.tempFloatingEmojis.length <= 1) {
          this.notify('提示', '請至少保留 1 個表情符號！');
          return;
        }
        this.tempFloatingEmojis.splice(idx, 1);
      } else {
        this.tempFloatingEmojis.push(emo);
      }
      this.renderFloatingEmojiPicker();
    }

    closeSlideSettingsModal() {
      this.closeModal(this.els.modalSlideSettings);
    }

    // 渲染本頁外部連結設定清單 (需求 1: 最多可設定 3 個外部連結，並可自訂名稱)
    renderExternalLinksConfigList() {
      if (typeof this.updateSlideSettingsSectionMeta === 'function') this.updateSlideSettingsSectionMeta();
      const container = document.getElementById('presExternalLinksList');
      const addBtn = document.getElementById('btnAddExternalLink');
      if (!container) return;

      container.innerHTML = '';
      if (!Array.isArray(this.tempExternalLinks)) {
        this.tempExternalLinks = [];
      }

      if (this.tempExternalLinks.length >= 3) {
        if (addBtn) addBtn.style.display = 'none';
      } else {
        if (addBtn) addBtn.style.display = 'inline-flex';
      }

      if (this.tempExternalLinks.length === 0) {
        container.innerHTML = `
          <div style="color: var(--text-muted); font-size: 14px; padding: 6px 0; font-style: italic;">
            尚未設定外部連結，點擊上方「➕ 新增連結」即可加入（最多 3 個）。
          </div>
        `;
        return;
      }

      this.tempExternalLinks.forEach((item, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.gap = '8px';
        row.style.alignItems = 'center';
        row.style.background = '#f8fafc';
        row.style.padding = '8px';
        row.style.borderRadius = '8px';
        row.style.border = '1px solid #e2e8f0';

        row.innerHTML = `
          <div style="flex: 0 0 110px;">
            <input type="text" placeholder="連結名稱" value="${this.escapeHtml(item.title || '')}"
              oninput="window.presentationManager.updateExternalLinkTitle(${idx}, this.value)"
              style="width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1.5px solid #cbd5e1; border-radius: 6px; font-size: 14px;">
          </div>
          <div style="flex: 1;">
            <input type="url" placeholder="https://..." value="${this.escapeHtml(item.url || '')}"
              oninput="window.presentationManager.updateExternalLinkUrl(${idx}, this.value)"
              onblur="window.presentationManager.onExternalLinkUrlBlur(${idx}, this.value)"
              style="width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1.5px solid #cbd5e1; border-radius: 6px; font-size: 14px;">
          </div>
          <button type="button" onclick="window.presentationManager.deleteExternalLinkItem(${idx})"
            title="刪除此連結"
            style="border: none; background: #fee2e2; color: #ef4444; border-radius: 6px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 14px; font-weight: bold; flex-shrink: 0;">
            ✕
          </button>
        `;
        container.appendChild(row);
      });
    }

    addExternalLinkItem() {
      if (!this.markAsHost()) return;
      if (!Array.isArray(this.tempExternalLinks)) {
        this.tempExternalLinks = [];
      }
      if (this.tempExternalLinks.length >= 3) {
        this.notify('提示', '每頁簡報最多設定 3 個外部連結。');
        return;
      }
      this.tempExternalLinks.push({
        title: `外部連結 ${this.tempExternalLinks.length + 1}`,
        url: ''
      });
      this.renderExternalLinksConfigList();
    }

    deleteExternalLinkItem(idx) {
      if (!this.markAsHost()) return;
      if (Array.isArray(this.tempExternalLinks) && this.tempExternalLinks[idx] !== undefined) {
        this.tempExternalLinks.splice(idx, 1);
        this.renderExternalLinksConfigList();
      }
    }

    updateExternalLinkTitle(idx, val) {
      if (Array.isArray(this.tempExternalLinks) && this.tempExternalLinks[idx]) {
        this.tempExternalLinks[idx].title = val;
      }
    }

    updateExternalLinkUrl(idx, val) {
      if (Array.isArray(this.tempExternalLinks) && this.tempExternalLinks[idx]) {
        this.tempExternalLinks[idx].url = val;
      }
    }

    onExternalLinkUrlBlur(idx, val) {
      if (Array.isArray(this.tempExternalLinks) && this.tempExternalLinks[idx]) {
        const converted = this.convertYoutubeToEmbedUrl(val);
        if (converted && converted !== val) {
          this.tempExternalLinks[idx].url = converted;
          this.renderExternalLinksConfigList();
          this.notify('網址自動轉換', '已自動將 YouTube 影片轉換為可嵌入播放網址！');
        }
      }
    }

    // 渲染本頁多題互動建構清單 (圖 2: 選擇題選項設定、圖 3: 手繪標記作答)
    renderQuestionsBuilderList() {
      if (typeof this.updateSlideSettingsSectionMeta === 'function') this.updateSlideSettingsSectionMeta();
      const container = document.getElementById('presQuestionsBuilderList');
      if (!container) return;
      container.innerHTML = '';

      if (this.tempQuestions.length === 0) {
        container.innerHTML = '<div style="color: var(--text-muted); font-size: 14px; padding: 10px 0;">目前本頁無設定互動題目，點擊下方「+ 新增題目」開始建立！</div>';
        return;
      }

      this.tempQuestions.forEach((q, idx) => {
        const item = document.createElement('div');
        item.style.background = 'var(--bg-input)';
        item.style.border = '1px solid var(--border-color)';
        item.style.borderRadius = '10px';
        item.style.padding = '12px';
        item.style.display = 'flex';
        item.style.flexDirection = 'column';
        item.style.gap = '8px';

        const optCount = q.optCount || 4;
        const optStyle = q.optStyle || 'abcd';
        const optLabels = this.getOptionLabels(optCount, optStyle);

        item.innerHTML = `
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <span style="font-weight: 700; font-size: 14px; color: var(--text-primary);">題目 ${idx + 1}</span>
            <button type="button" style="color: #ef4444; border: none; background: none; font-size: 14px; cursor: pointer; font-weight: 600;" onclick="window.presentationManager.deleteQuestionItem(${idx})">✕ 刪除</button>
          </div>
          <div style="display: flex; gap: 8px;">
            <select style="padding: 6px 10px; border: 1px solid var(--border-color); border-radius: 6px; font-size: 14px; width: 100%;" onchange="window.presentationManager.updateQuestionType(${idx}, this.value)">
              <option value="quick_choice" ${q.type === 'quick_choice' ? 'selected' : ''}>選擇題 (學生按色塊作答，可設正解)</option>
              <option value="draw" ${q.type === 'draw' ? 'selected' : ''}>手繪標記作答 (學生於畫面繪圖提交)</option>
              <option value="choice" ${q.type === 'choice' ? 'selected' : ''}>自訂文字選擇題</option>
              <option value="text" ${q.type === 'text' ? 'selected' : ''}>文字回覆 / 簡答心得</option>
              <option value="rating" ${q.type === 'rating' ? 'selected' : ''}>評分 (1~5 星級)</option>
            </select>
          </div>
          ${q.type !== 'draw' ? `
            <input type="text" style="width: 100%; box-sizing: border-box; padding: 6px 10px; border: 1px solid var(--border-color); border-radius: 6px; font-size: 14px;" placeholder="輸入題幹或題目說明..." value="${this.escapeHtml(q.title || '')}" oninput="window.presentationManager.updateQuestionTitle(${idx}, this.value)">
          ` : ''}
          
          ${q.type === 'quick_choice' ? `
            <div style="display: flex; gap: 8px; flex-wrap: wrap; background: var(--bg-card); padding: 8px 10px; border-radius: 6px; border: 1px dashed var(--border-color);">
              <div style="display: flex; align-items: center; gap: 4px; font-size: 14px; color: var(--text-secondary);">
                <span>選項數：</span>
                <select style="padding: 4px 6px; border-radius: 4px; border: 1px solid var(--border-color); font-size: 14px;" onchange="window.presentationManager.updateQuestionOptCount(${idx}, this.value)">
                  <option value="2" ${optCount == 2 ? 'selected' : ''}>2 個選項</option>
                  <option value="3" ${optCount == 3 ? 'selected' : ''}>3 個選項</option>
                  <option value="4" ${optCount == 4 ? 'selected' : ''}>4 個選項</option>
                  <option value="5" ${optCount == 5 ? 'selected' : ''}>5 個選項</option>
                  <option value="6" ${optCount == 6 ? 'selected' : ''}>6 個選項</option>
                </select>
              </div>
              <div style="display: flex; align-items: center; gap: 4px; font-size: 14px; color: var(--text-secondary);">
                <span>標籤：</span>
                <select style="padding: 4px 6px; border-radius: 4px; border: 1px solid var(--border-color); font-size: 14px;" onchange="window.presentationManager.updateQuestionOptStyle(${idx}, this.value)">
                  <option value="abcd" ${optStyle === 'abcd' ? 'selected' : ''}>A B C D</option>
                  <option value="1234" ${optStyle === '1234' ? 'selected' : ''}>1 2 3 4</option>
                  <option value="ox" ${optStyle === 'ox' ? 'selected' : ''}>◯ ✕ (是非)</option>
                  <option value="cjk" ${optStyle === 'cjk' ? 'selected' : ''}>甲 乙 丙 丁</option>
                </select>
              </div>
              <div style="display: flex; align-items: center; gap: 4px; font-size: 14px; color: var(--text-secondary);">
                <span>正解：</span>
                <select style="padding: 4px 6px; border-radius: 4px; border: 1px solid var(--border-color); font-size: 14px;" onchange="window.presentationManager.updateQuestionCorrectAnswer(${idx}, this.value)">
                  <option value="" ${!q.correctAnswer ? 'selected' : ''}>無正解 (調查/回饋)</option>
                  ${optLabels.map(lbl => `<option value="${lbl}" ${q.correctAnswer === lbl ? 'selected' : ''}>正解：${lbl}</option>`).join('')}
                </select>
              </div>
            </div>
          ` : ''}

          ${q.type === 'draw' ? `
            <div style="display: flex; flex-direction: column; gap: 6px; font-size: 14px; color: #0284c7; background: #e0f2fe; padding: 8px 10px; border-radius: 6px; border: 1px dashed #7dd3fc;">
              <div>🎨 學生端將在畫面上方顯示手繪工具列，可直接在投影片上進行標記並送出。</div>
              <div style="display: flex; align-items: center; gap: 8px; color: #0369a1; background: var(--bg-card); padding: 6px 10px; border-radius: 6px; border: 1px solid #bae6fd;">
                <span style="font-weight: 700; white-space: nowrap;">繳交作品底圖 (圖 1)：</span>
                <select style="padding: 4px 8px; border-radius: 4px; border: 1px solid var(--border-color); font-size: 14px; flex: 1;" onchange="window.presentationManager.updateQuestionIncludeBg(${idx}, this.value)">
                  <option value="false" ${!q.includeSlideBg ? 'selected' : ''}>不包含簡報畫面（僅手繪筆劃，預設）</option>
                  <option value="true" ${q.includeSlideBg ? 'selected' : ''}>包含簡報畫面底圖</option>
                </select>
              </div>
            </div>
          ` : ''}

          ${q.type === 'choice' ? `
            <input type="text" style="width: 100%; box-sizing: border-box; padding: 6px 10px; border: 1px dashed var(--border-color); border-radius: 6px; font-size: 14px; background: var(--bg-card);" placeholder="選項清單 (以逗號分隔，例如：選項A, 選項B, 選項C, 選項D)" value="${this.escapeHtml((q.options || ['A', 'B', 'C', 'D']).join(', '))}" onchange="window.presentationManager.updateQuestionOptions(${idx}, this.value)">
            <div class="choice-sort-list" aria-label="調整選項順序">
              ${this.getAnswerOptions(q).map(option => `<div data-sort-row data-value="${this.escapeHtml(option)}"><span>${this.escapeHtml(option)}</span></div>`).join('')}
            </div>
            <label style="display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--text-secondary);">
              <span style="white-space: nowrap;">正解：</span>
              <select style="flex: 1; min-width: 0; padding: 4px 6px; border-radius: 4px; border: 1px solid var(--border-color); font-size: 14px;" onchange="window.presentationManager.updateQuestionCorrectAnswer(${idx}, this.value)">
                <option value="">無正解（調查／回饋）</option>
                ${this.getAnswerOptions(q).map(option => `<option value="${this.escapeHtml(option)}" ${q.correctAnswer === option ? 'selected' : ''}>${this.escapeHtml(option)}</option>`).join('')}
              </select>
            </label>
          ` : ''}
        `;
        const sortList = item.querySelector('.choice-sort-list');
        if (sortList) {
          window.optionSort?.refresh(sortList);
          sortList.addEventListener('optionsort', () => {
            const rows = [...sortList.children];
            const focused = rows.findIndex(row => row.contains(document.activeElement));
            this.tempQuestions[idx].options = rows.map(row => row.dataset.value);
            this.renderQuestionsBuilderList();
            if (focused >= 0) container.children[idx]?.querySelectorAll('.option-drag-handle')[focused]?.focus();
          });
        }

        container.appendChild(item);
      });
    }

    // 取得選項標籤清單
    getOptionLabels(optCount = 4, optStyle = 'abcd') {
      let labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      if (optStyle === '1234') labels = ['1', '2', '3', '4', '5', '6'];
      else if (optStyle === 'ox') labels = ['◯', '✕'];
      else if (optStyle === 'cjk') labels = ['甲', '乙', '丙', '丁', '戊', '己'];
      return labels.slice(0, Math.min(optCount, labels.length));
    }

    addQuestionItem() {
      if (!this.markAsHost()) return;
      if (!this.tempQuestions) this.tempQuestions = [];
      this.tempQuestions.push({
        id: 'q_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        type: 'quick_choice',
        title: '請在下方選擇您的答案',
        optCount: 4,
        optStyle: 'abcd',
        correctAnswer: '',
        includeSlideBg: false,
        options: ['A', 'B', 'C', 'D']
      });
      this.renderQuestionsBuilderList();
    }

    deleteQuestionItem(idx) {
      this.tempQuestions.splice(idx, 1);
      this.renderQuestionsBuilderList();
    }

    updateQuestionType(idx, type) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].type = type;
        if (type === 'quick_choice') {
          if (!this.tempQuestions[idx].optCount) this.tempQuestions[idx].optCount = 4;
          if (!this.tempQuestions[idx].optStyle) this.tempQuestions[idx].optStyle = 'abcd';
        }
        this.renderQuestionsBuilderList();
      }
    }

    updateQuestionOptCount(idx, count) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].optCount = parseInt(count, 10) || 4;
        this.renderQuestionsBuilderList();
      }
    }

    updateQuestionOptStyle(idx, style) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].optStyle = style;
        this.renderQuestionsBuilderList();
      }
    }

    updateQuestionCorrectAnswer(idx, ans) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].correctAnswer = ans;
      }
    }

    updateQuestionIncludeBg(idx, val) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].includeSlideBg = (val === 'true');
      }
    }

    updateQuestionTitle(idx, title) {
      if (this.tempQuestions[idx]) {
        this.tempQuestions[idx].title = title;
      }
    }

    updateQuestionOptions(idx, optionsStr) {
      if (this.tempQuestions[idx]) {
        const arr = optionsStr.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        this.tempQuestions[idx].options = arr.length > 0 ? [...new Set(arr)] : ['A', 'B', 'C', 'D'];
        this.renderQuestionsBuilderList(); // 更新可選的正解
      }
    }

    // 儲存本頁設定 (需求 1 & 2: 外部連結最多 3 個、自訂名稱、開啟方式)
    saveSlideSettings() {
      if (!this.markAsHost()) return;
      const slide = this.getCurrentSlide();
      if (!slide) return;

      const cleanLinks = [];
      if (Array.isArray(this.tempExternalLinks)) {
        this.tempExternalLinks.slice(0, 3).forEach((link, i) => {
          const rawUrl = (link.url || '').trim();
          if (rawUrl) {
            cleanLinks.push({
              title: (link.title || '').trim() || `外部連結 ${i + 1}`,
              url: this.convertYoutubeToEmbedUrl(rawUrl)
            });
          }
        });
      }

      slide.externalLinks = cleanLinks;
      // 向後相容舊版單一外部網址屬性
      slide.externalUrl = cleanLinks.length > 0 ? cleanLinks[0].url : '';
      slide.externalUrlTitle = cleanLinks.length > 0 ? cleanLinks[0].title : '';

      const selUrlPos = document.getElementById('selPresUrlPosition');
      slide.urlPosition = selUrlPos ? selUrlPos.value : 'center';

      const selUrlTarget = document.getElementById('selPresUrlTarget');
      slide.urlTarget = selUrlTarget ? selUrlTarget.value : 'iframe';

      const selDisplay = document.getElementById('selPresDisplayMode');
      slide.displayMode = selDisplay ? selDisplay.value : 'step';
      
      const selAsync = document.getElementById('selPresAllowAsyncAnswer');
      slide.allowAsyncAnswer = selAsync ? (selAsync.value === 'true') : false;

      slide.floatingEmojis = (Array.isArray(this.tempFloatingEmojis) && this.tempFloatingEmojis.length > 0)
        ? [...this.tempFloatingEmojis]
        : ['👍', '💡', '❓', '❤️', '👏', '😂'];

      if (slide.displayMode === 'floating') {
        slide.questions = [];
      } else {
        slide.questions = this.tempQuestions || [];
      }

      this.closeSlideSettingsModal();
      this.updatePermissionsUI();
      this.render();
      if (this.isPresenting) this.broadcastLiveState(true);
      this.refreshResults();
      this.notify('儲存成功', '本頁互動設定已成功套用！');
    }

    // 渲染本頁外部 URL 懸浮按鈕清單 (支援最多 3 個連結按鈕並排)
    renderExternalUrlBadges(slide) {
      const container = this.els.urlBadgesContainer || document.getElementById('presentationUrlBadgesContainer');
      if (!container) return;

      if (!slide) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
      }

      let links = [];
      if (Array.isArray(slide.externalLinks) && slide.externalLinks.length > 0) {
        links = slide.externalLinks.filter(l => l && l.url && l.url.trim());
      } else if (slide.externalUrl && slide.externalUrl.trim()) {
        links = [{
          title: slide.externalUrlTitle || '開啟外部連結',
          url: slide.externalUrl.trim()
        }];
      }

      if (links.length === 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
      }

      const pos = slide.urlPosition || 'center';
      const target = slide.urlTarget || 'iframe';

      container.className = `presentation-url-badges-container presentation-url-pos-${pos}`;
      container.style.display = 'inline-flex';
      container.innerHTML = '';

      links.forEach((link, idx) => {
        const titleText = (link.title && link.title.trim()) ? link.title.trim() : (links.length > 1 ? `連結 ${idx + 1}` : '開啟外部連結');
        const badge = document.createElement('a');
        badge.href = 'javascript:void(0)';
        badge.className = 'presentation-url-badge';
        badge.title = `${titleText} (${target === 'blank' ? '開新分頁瀏覽' : '頁面內嵌入開啟'})`;
        badge.innerHTML = `🔗 <span>${this.escapeHtml(titleText)}</span>`;
        badge.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.handleOpenExternalLink(link.url, titleText, target);
        };
        container.appendChild(badge);
      });
    }

    // 點擊外部連結按鈕處理 (需求 2: 支援在頁面內 iframe 或開新分頁開啟)
    handleOpenExternalLink(rawUrl, title, targetMode) {
      if (!rawUrl) return;
      const embedUrl = this.convertYoutubeToEmbedUrl(rawUrl);
      if (targetMode === 'blank') {
        window.open(embedUrl, '_blank');
      } else {
        this.openExternalUrlViewer(embedUrl, title);
      }
    }

    // 縮圖九宮格總覽彈窗
    openGridOverviewModal() {
      if (!this.els.modalGridOverview || !this.els.gridOverviewContainer) return;
      this.renderGridOverviewCards();
      this.openModal(this.els.modalGridOverview);
    }

    renderGridOverviewCards() {
      const modal = this.els.modalGridOverview;
      const container = this.els.gridOverviewContainer;
      if (!modal || !container) return;

      container.innerHTML = '';
      this.slides.forEach((slide, idx) => {
        const item = document.createElement('div');
        item.style.position = 'relative';
        item.style.aspectRatio = '16/9';
        item.style.borderRadius = '8px';
        item.style.overflow = 'hidden';
        item.style.cursor = 'pointer';
        item.style.border = idx === this.currentSlideIndex ? '3px solid var(--accent-color)' : '1px solid var(--border-color)';
        item.onclick = () => {
          if (performance.now() < (this.suppressSlideClickUntil || 0)) return;
          if (this.isRemoteBroadcastingActive && !this.isTeacher()) {
            this.notify('提示', '目前正處於跟隨老師同步簡報中，頁面由老師統一控制。');
            return;
          }
          this.goToSlide(idx);
          this.closeGridOverviewModal();
        };

        if (slide.type === 'image' && slide.bgUrl) {
          item.innerHTML = `<img src="${slide.bgUrl}" style="width: 100%; height: 100%; object-fit: cover;">`;
        } else {
          item.innerHTML = `<div style="width: 100%; height: 100%; background: ${slide.bgColor || '#1e293b'};"></div>`;
        }
        item.innerHTML += `<div style="position: absolute; bottom: 4px; left: 4px; background: rgba(0,0,0,0.7); color: white; padding: 1px 6px; border-radius: 4px; font-size: 14px; font-weight: 700;">${idx + 1}</div>`;
        this.bindSlideReorderCard(item, slide.id, 'grid');
        container.appendChild(item);
      });
    }

    closeGridOverviewModal() {
      this.closeModal(this.els.modalGridOverview);
    }

    // 自動將 YouTube / Google Drive 影片網址轉換為可嵌入播放格式 (Item 1)
    convertYoutubeToEmbedUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return '';
      let url = rawUrl.trim();
      if (!url) return '';

      // 支援 Google Drive 檔案轉換為預覽嵌入
      if (url.includes('drive.google.com/file/d/')) {
        return url.replace(/\/view(\?.*)?$/, '/preview');
      }

      // 支援各種 YouTube 格式（watch?v=、youtu.be/、shorts/、embed/ 等）
      const ytMatch = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|shorts\/|watch\?v=|watch\?.+&v=))([\w-]{11})/i);
      if (ytMatch && ytMatch[1]) {
        const videoId = ytMatch[1];
        let timeParam = '';
        const timeMatch = url.match(/[?&](?:t|start)=([0-9hms]+)/i);
        if (timeMatch && timeMatch[1]) {
          const tVal = timeMatch[1];
          let seconds = 0;
          if (/^\d+$/.test(tVal)) {
            seconds = parseInt(tVal, 10);
          } else {
            const h = tVal.match(/(\d+)h/i);
            const m = tVal.match(/(\d+)m/i);
            const s = tVal.match(/(\d+)s/i);
            if (h) seconds += parseInt(h[1], 10) * 3600;
            if (m) seconds += parseInt(m[1], 10) * 60;
            if (s) seconds += parseInt(s[1], 10);
          }
          if (seconds > 0) {
            timeParam = `&start=${seconds}`;
          }
        }
        return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0${timeParam}`;
      }

      // 乾淨世界影片：轉為官方嵌入播放器（支援 t= 起始秒數；自動播放時為靜音，需點播放器內「TAP TO UNMUTE」）
      const gjwMatch = url.match(/ganjing(?:world)?\.com\/(?:[a-z]{2}-[a-z]{2}\/)?(?:video|embed|shorts|live|s)\/([A-Za-z0-9]{10,40})/i);
      if (gjwMatch && gjwMatch[1]) {
        const tMatch = url.match(/[?&]t=(\d+)/);
        return `https://www.ganjingworld.com/embed/${gjwMatch[1]}${tMatch ? '?t=' + tMatch[1] : ''}`;
      }
      return url;
    }

    // 開啟外部 URL 嵌入視窗
    openExternalUrlViewer(customUrl, customTitle) {
      const slide = this.getCurrentSlide();
      let targetUrl = customUrl;
      let displayTitle = customTitle;

      if (!targetUrl) {
        if (slide && Array.isArray(slide.externalLinks) && slide.externalLinks.length > 0) {
          targetUrl = slide.externalLinks[0].url;
          displayTitle = slide.externalLinks[0].title;
        } else if (slide && slide.externalUrl) {
          targetUrl = slide.externalUrl;
          displayTitle = slide.externalUrlTitle || '外部連結';
        }
      }

      if (!targetUrl) return;

      const embedUrl = this.convertYoutubeToEmbedUrl(targetUrl);
      const modal = this.els.modalIframeViewer;
      const iframe = this.els.iframeViewerFrame;
      const titleEl = document.getElementById('txtPresIframeViewerTitle');
      if (titleEl) {
        titleEl.textContent = `🔗 ${displayTitle || '外部網頁瀏覽'}`;
      }

      if (!modal || !iframe) {
        window.open(embedUrl, '_blank');
        return;
      }

      iframe.src = embedUrl;
      this.openModal(modal);
    }

    closeExternalUrlViewer() {
      const modal = this.els.modalIframeViewer;
      const iframe = this.els.iframeViewerFrame;
      this.closeModal(modal);
      if (iframe) iframe.src = 'about:blank';
    }

    // 系統提示吐司通知 (相容全螢幕容器動態掛載)
    notify(title, msg) {
      if (window.app && window.app.showNotification) {
        window.app.showNotification(title, msg);
      } else {
        alert(`${title}\n${msg}`);
      }
    }

    // 自訂對話確認視窗 (完全取代原生 confirm，徹底避免全螢幕被強制中斷退回視窗)
    showConfirm(icon, title, subtitle, onConfirm) {
      if (window.app && typeof window.app.showConfirmModal === 'function') {
        window.app.showConfirmModal(icon, title, subtitle, onConfirm);
      } else {
        window.boardDialog.confirm(subtitle || '', { title, icon }).then(ok => { if (ok && typeof onConfirm === 'function') onConfirm(); });
      }
    }

    // 安全跳脫 HTML
    escapeHtml(str) {
      if (str == null) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  }

  // 掛載至全域
  global.PresentationManager = PresentationManager;
  global.presentationManager = new PresentationManager();

})(window);
