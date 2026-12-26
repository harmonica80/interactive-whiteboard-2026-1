// 班級代碼與智慧雙軌管理器 (ClassRoomManager)
window.ClassRoomManager = {
  // 清理並標準化班級代碼（移除 Firebase 禁止字元 . $ # [ ] /）
  sanitizeClassCode(code) {
    if (!code) return '';
    return String(code).trim().replace(/[.$#\[\]\/]/g, '_').toUpperCase();
  },

  // 取得當前班級代碼 (優先順序: URL 參數 > localStorage)
  getActiveClassCode() {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fromUrl = urlParams.get('class') || urlParams.get('room');
      if (fromUrl) {
        const sanitized = this.sanitizeClassCode(fromUrl);
        if (sanitized) {
          window.boardStorage.local.setItem('active_class_code', sanitized);
          this.addToHistory(sanitized);
          return sanitized;
        }
      }
      const stored = window.boardStorage.local.getItem('active_class_code');
      return stored ? this.sanitizeClassCode(stored) : '';
    } catch (e) {
      return '';
    }
  },

  // 是否為一次性課堂（無特定班級代碼）
  isOneOffClass() {
    return !this.getActiveClassCode();
  },

  // 是否處於專屬班級模式
  isClassMode() {
    return Boolean(this.getActiveClassCode());
  },

  // 儲存並切換班級代碼 (若傳入空值則切換回一次性課堂)
  setActiveClassCode(code) {
    const sanitized = this.sanitizeClassCode(code);
    if (sanitized) {
      window.boardStorage.local.setItem('active_class_code', sanitized);
      this.addToHistory(sanitized);
      window.currentClassCode = sanitized;
    } else {
      window.boardStorage.local.removeItem('active_class_code');
      window.currentClassCode = '';
    }
    return sanitized;
  },

  // 記錄最近使用過的班級列表（最多保留 5 個）
  addToHistory(code) {
    if (!code) return;
    try {
      let history = this.getClassHistory();
      history = [code, ...history.filter(c => c !== code)].slice(0, 5);
      window.boardStorage.local.setItem('class_code_history', JSON.stringify(history));
    } catch (e) {}
  },

  getClassHistory() {
    try {
      const h = window.boardStorage.local.getItem('class_code_history');
      return h ? JSON.parse(h) : [];
    } catch (e) {
      return [];
    }
  },

  // 使用者姓名管理
  getUserName() {
    return (window.boardStorage.local.getItem('user_nickname') || window.boardStorage.local.getItem('user_name') || '').trim();
  },

  setUserName(name) {
    if (name) {
      const trimmed = name.trim();
      window.boardStorage.local.setItem('user_nickname', trimmed);
      window.boardStorage.local.setItem('user_name', trimmed);
    }
  },

  // 身分管理 (student / teacher)
  getUserRole() {
    return window.boardStorage.local.getItem('user_role') || 'student';
  },

  setUserRole(role) {
    window.boardStorage.local.setItem('user_role', role === 'teacher' ? 'teacher' : 'student');
  },

  // 班級不存在會觸發切換，必須以伺服器回應為準，不能採用本機快取的空資料。
  async checkClassExists(code) {
    if (!code) return false;
    const sanitized = this.sanitizeClassCode(code);
    if (!sanitized) return false;
    const target = window.boardTarget;
    const base = target?.config?.databaseURL;
    if (!base) throw new Error('資料庫連線設定尚未就緒');

    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 6000);
      try {
        const url = new URL(`${base.replace(/\/+$/, '')}/registered_classes/${encodeURIComponent(sanitized)}.json`);
        if (target.mode === 'secure') {
          const user = window.firebaseAuth?.currentUser;
          if (!user) throw new Error('Firebase 登入尚未完成');
          const token = await Promise.race([
            user.getIdToken(attempt > 0),
            new Promise((_, reject) => abort.signal.addEventListener('abort', () => reject(new Error('Firebase 驗證逾時')), { once: true }))
          ]);
          url.searchParams.set('auth', token);
        }
        // Firebase REST 回傳伺服器結果；token 僅用於此請求，不寫入畫面或日誌。
        const response = await fetch(url.toString(), { signal: abort.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? '資料庫權限不足或登入已失效' : `班級查詢失敗（HTTP ${response.status}）`);
        const value = await response.json();
        window.boardVerifiedClassInfo=value!==null?{code:sanitized,name:String(value.name||sanitized)}:null;
        return value !== null;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
    console.warn('班級查詢失敗，保留原班級代碼');
    throw new Error(lastError?.name === 'AbortError' ? '班級查詢逾時' : (lastError?.message || '無法連線至資料庫'));
  },

  // 老師登記新班級 (開課)
  async registerClass(code, name = '', createdBy = '老師', ownerTeacherId = '', requireRealName = false) {
    const sanitized = this.sanitizeClassCode(code);
    if (!sanitized) throw new Error('班級代碼不可為空或包含不合法字元！');
    
    // 檢查是否已存在
    const exists = await this.checkClassExists(sanitized);
    if (exists) {
      throw new Error(`班級代碼【${sanitized}】已存在，無需重複開課！`);
    }

    const classData = {
      code: sanitized,
      name: (name || sanitized).trim(),
      createdAt: Date.now(),
      createdBy: createdBy || '老師',
      ownerTeacherId: ownerTeacherId || '',
      status: 'active',
      requireRealName: Boolean(requireRealName)
    };

    await rawRef(`registered_classes/${sanitized}`).set(classData);
    return classData;
  },

  // 刪除已登記的班級
  async deleteClass(code, deleteSpaceData = true) {
    const sanitized = this.sanitizeClassCode(code);
    if (!sanitized) return;
    await window.teacherAuthManager?.assertCanManageClasses([sanitized]);

    // 登記與專屬資料同時刪除，不會只刪到一半
    const updates = { [`registered_classes/${sanitized}`]: null };
    if (deleteSpaceData) updates[`classes/${sanitized}`] = null;
    await rawRef('/').update(updates);
  },

  // 修改已登記班級之代碼與名稱（防範重複代碼與無損遷移資料空間）
  async updateClass(oldCode, newCode, newName = '', requireRealName = false) {
    const sanitizedOld = this.sanitizeClassCode(oldCode);
    const sanitizedNew = this.sanitizeClassCode(newCode);
    if (!sanitizedOld) throw new Error('原始班級代碼無效！');
    if (!sanitizedNew) throw new Error('新班級代碼不可為空或包含不合法字元！');
    await window.teacherAuthManager?.assertCanManageClasses([sanitizedOld]);

    const nameToSet = (newName || sanitizedNew).trim();
    const codeChanged = sanitizedOld !== sanitizedNew;

    if (codeChanged) {
      // 檢查新代碼是否已被其他已註冊班級使用
      const exists = await this.checkClassExists(sanitizedNew);
      if (exists) {
        throw new Error(`班級代碼【${sanitizedNew}】已存在，無法使用此代碼！請更換其他代碼。`);
      }

      // 取得舊註冊資料以繼承建立資訊
      const oldSnap = await rawRef(`registered_classes/${sanitizedOld}`).once('value');
      const oldData = oldSnap.val() || {};

      const newClassData = {
        ...oldData,
        ownerTeacherId: oldData.ownerTeacherId || window.teacherAuthManager?.getActiveTeacherId() || '',
        code: sanitizedNew,
        name: nameToSet,
        requireRealName: Boolean(requireRealName),
        updatedAt: Date.now()
      };
      const updates = {
        [`registered_classes/${sanitizedNew}`]: newClassData,
        [`registered_classes/${sanitizedOld}`]: null
      };
      // 班級資料與登記一次搬移：全部成功或全部不變，避免搬到一半遺失資料
      const classSpace = (await rawRef(`classes/${sanitizedOld}`).once('value')).val();
      if (classSpace) {
        delete classSpace.device_links; // 裝置登記會在同學重新進入時自動建立
        updates[`classes/${sanitizedNew}`] = classSpace;
        updates[`classes/${sanitizedOld}`] = null;
      }
      await rawRef('/').update(updates);

      // 更新本機歷史記錄
      try {
        let history = this.getClassHistory();
        history = history.map(c => c === sanitizedOld ? sanitizedNew : c);
        history = [...new Set(history)].slice(0, 5);
        window.boardStorage.local.setItem('class_code_history', JSON.stringify(history));
      } catch (e) {}

      // 若目前活躍的班級代碼為舊代碼，切換至新代碼
      if (this.getActiveClassCode() === sanitizedOld) {
        this.setActiveClassCode(sanitizedNew);
      }

      return {
        oldCode: sanitizedOld,
        newCode: sanitizedNew,
        name: nameToSet,
        codeChanged: true
      };
    } else {
      // 代碼未變更，僅更新班級名稱
      await rawRef(`registered_classes/${sanitizedOld}`).update({
        name: nameToSet,
        requireRealName: Boolean(requireRealName),
        updatedAt: Date.now()
      });
      return {
        oldCode: sanitizedOld,
        newCode: sanitizedOld,
        name: nameToSet,
        codeChanged: false
      };
    }
  },

  // 監聽所有已開課班級清單 (僅供老師登入後的管理後台使用)，回傳停止監聽的函式
  onClassesChange(callback, onError) {
    const ref = rawRef('registered_classes');
    const listener = ref.on('value', (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val).map(key => ({ id: key, ...val[key] }));
      // 依建立時間倒序
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      callback(list);
    }, onError);
    return () => ref.off('value', listener);
  },

  // 取得特定班級各模組資源數量（用於複製中心即時統計）
  async getModuleCounts(classCode = '') {
    const code = this.sanitizeClassCode(classCode);
    const getPath = (p) => code ? `classes/${code}/${p}` : p;

    const counts = {
      questions: 0,
      questionFolders: 0,
      images: 0,
      imageFolders: 0,
      videos: 0,
      videoFolders: 0,
      teacherShares: 0,
      teacherShareFolders: 0,
      quiz: 0,
      videoQuizSets: 0,
      wordCloud: 0,
      whiteboard: 0,
      presentation: 0
    };

    try {
      const [qSnap, qfSnap, imgSnap, imgfSnap, vidSnap, vidfSnap, tsSnap, tsfSnap, qzSnap, vqSnap, wcSnap] = await Promise.all([
        rawRef(getPath('questions')).once('value'),
        rawRef(getPath('quiz/questionFolders')).once('value'),
        rawRef(getPath('images')).once('value'),
        rawRef(getPath('quiz/imageFolders')).once('value'),
        rawRef(getPath('videos')).once('value'),
        rawRef(getPath('quiz/videoFolders')).once('value'),
        rawRef(getPath('teacherShares')).once('value'),
        rawRef(getPath('quiz/teacherShareFolders')).once('value'),
        rawRef(getPath('quiz/questionBank')).once('value'),
        rawRef(getPath('quiz/videoQuizCustomSets')).once('value'),
        rawRef(getPath('quiz/wordCloud/questionBank')).once('value')
      ]);
      const [wbSnap, presSnap] = await Promise.all([
        rawRef(getPath('whiteboard_archives')).once('value'),
        rawRef(getPath('presentation_materials')).once('value')
      ]);

      const countVal = (val) => {
        if (!val) return 0;
        if (Array.isArray(val)) return val.filter(Boolean).length;
        return Object.keys(val).length;
      };

      counts.questions = countVal(qSnap.val());
      counts.questionFolders = countVal(qfSnap.val());
      counts.images = countVal(imgSnap.val());
      counts.imageFolders = countVal(imgfSnap.val());
      counts.videos = countVal(vidSnap.val());
      counts.videoFolders = countVal(vidfSnap.val());
      counts.teacherShares = countVal(tsSnap.val());
      counts.teacherShareFolders = countVal(tsfSnap.val());
      counts.quiz = countVal(qzSnap.val());
      counts.videoQuizSets = countVal(vqSnap.val());
      counts.wordCloud = countVal(wcSnap.val());
      counts.whiteboard = countVal(wbSnap.val());
      counts.presentation = countVal(presSnap.val());
    } catch (err) {
      console.warn('getModuleCounts error:', err);
    }

    return counts;
  },

  // 跨班複製核心方法（支援提問、圖片、影片、教師分享、選擇題庫、影片測驗組合、文字雲題庫、互動白板歷程、同步簡報教材與分類資料夾）
  async copyModuleData({
    sourceCode = '',
    targetCodes = [],
    modules = { questions: true, images: true, videos: true, teacherShares: true, quiz: true, videoQuiz: true, wordCloud: true },
    copyMode = 'append' // 'append' | 'overwrite'
  }) {
    const sCode = this.sanitizeClassCode(sourceCode);
    const targets = (targetCodes || []).map(c => this.sanitizeClassCode(c));
    if (!targets.length) throw new Error('請至少選擇一個目標班級！');
    await window.teacherAuthManager?.assertCanManageClasses([sCode, ...targets]);

    const srcPath = (p) => sCode ? `classes/${sCode}/${p}` : p;
    const tgtPath = (tCode, p) => tCode ? `classes/${tCode}/${p}` : p;

    // 1. 讀取來源班級資料
    const readPromises = {};
    if (modules.questions) {
      readPromises.questions = rawRef(srcPath('questions')).once('value');
      readPromises.questionFolders = rawRef(srcPath('quiz/questionFolders')).once('value');
    }
    if (modules.images) {
      readPromises.images = rawRef(srcPath('images')).once('value');
      readPromises.imageFolders = rawRef(srcPath('quiz/imageFolders')).once('value');
    }
    if (modules.videos) {
      readPromises.videos = rawRef(srcPath('videos')).once('value');
      readPromises.videoFolders = rawRef(srcPath('quiz/videoFolders')).once('value');
    }
    if (modules.teacherShares) {
      readPromises.teacherShares = rawRef(srcPath('teacherShares')).once('value');
      readPromises.teacherShareFolders = rawRef(srcPath('quiz/teacherShareFolders')).once('value');
    }
    if (modules.quiz) {
      readPromises.quizQuestionBank = rawRef(srcPath('quiz/questionBank')).once('value');
    }
    if (modules.videoQuiz) {
      readPromises.videoQuizCustomSets = rawRef(srcPath('quiz/videoQuizCustomSets')).once('value');
      readPromises.videoQuizzes = rawRef(srcPath('quiz/videoQuizzes')).once('value');
    }
    if (modules.wordCloud) {
      readPromises.wordCloudQuestionBank = rawRef(srcPath('quiz/wordCloud/questionBank')).once('value');
    }
    if (modules.whiteboard) {
      readPromises.whiteboardArchives = rawRef(srcPath('whiteboard_archives')).once('value');
    }
    if (modules.presentation) {
      readPromises.presentationMaterials = rawRef(srcPath('presentation_materials')).once('value');
    }

    const srcData = {};
    for (const [key, promise] of Object.entries(readPromises)) {
      srcData[key] = (await promise).val();
    }

    // 輔助函式：轉換與重整
    const toArray = (val) => {
      if (!val) return [];
      if (Array.isArray(val)) return val.filter(Boolean);
      return Object.entries(val).map(([id, item]) => {
        if (typeof item === 'object' && item !== null) {
          return { id: item.id || id, ...item };
        }
        return { id, val: item };
      });
    };

    const toMap = (arr) => {
      const obj = {};
      arr.forEach((item, idx) => {
        const id = item.id || `item_${idx}_${Date.now()}`;
        obj[id] = item;
      });
      return obj;
    };

    const results = [];

    // 互動白板歷程／同步簡報教材：清單只存摘要，內容另存壓縮檔；舊版內嵌格式複製時轉為新格式（不變更來源）
    const archiveDefs = [
      { flag: 'whiteboard', srcKey: 'whiteboardArchives', kind: 'whiteboard', list: 'whiteboard_archives', data: 'whiteboard_archive_data' },
      { flag: 'presentation', srcKey: 'presentationMaterials', kind: 'presentation', list: 'presentation_materials', data: 'presentation_material_data' }
    ];
    const archiveCache = {};
    const archiveSkipped = [];
    const getArchive = async (def, id, item) => {
      const cacheKey = `${def.kind}/${id}`;
      if (cacheKey in archiveCache) return archiveCache[cacheKey];
      let result = null;
      try {
        let meta, decoded = null, payload = null;
        if (item.format === 'zip-json-v1') {
          payload = (await rawRef(srcPath(`${def.data}/${id}`)).once('value')).val();
          if (typeof payload !== 'string' || !payload) throw new Error('缺少內容');
          if (def.kind === 'presentation') decoded = await BoardArchiveStore.unpack(payload);
          meta = { ...item };
        } else {
          decoded = BoardArchiveStore.legacyContent(item, def.kind);
          if (!decoded) throw new Error('內容不完整');
          meta = { ...BoardArchiveStore.legacyMetadata(item, def.kind), format: 'zip-json-v1' };
        }
        if (decoded) {
          if (def.kind === 'presentation') {
            if (!Array.isArray(decoded.slides)) throw new Error('內容不完整');
            delete decoded.submissions; // 不帶入學生作答
          }
          payload = await BoardArchiveStore.pack(decoded);
        }
        delete meta.submissions;
        result = { meta, payload };
      } catch (err) {
        console.warn(`跨班複製略過 ${def.kind} 項目 ${id}:`, err);
        archiveSkipped.push(item.title || item.name || id);
      }
      archiveCache[cacheKey] = result;
      return result;
    };

    // 2. 處理各目標班級寫入
    for (const tCode of targets) {
      if (sCode && sCode === tCode) continue;

      const writePromises = [];

      // A. 處理提問與分類資料夾
      if (modules.questions) {
        const srcFolders = toArray(srcData.questionFolders);
        const srcQuestions = toArray(srcData.questions);

        if (copyMode === 'overwrite') {
          const cleanedQuestions = srcQuestions.map(q => ({
            ...q,
            reactedBy: null,
            reactions: { like: 0, love: 0, laugh: 0, wow: 0 },
            commentCount: 0
          }));
          writePromises.push(rawRef(tgtPath(tCode, 'quiz/questionFolders')).set(toMap(srcFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'questions')).set(toMap(cleanedQuestions)));
        } else {
          const [existFoldersSnap, existQuestionsSnap] = await Promise.all([
            rawRef(tgtPath(tCode, 'quiz/questionFolders')).once('value'),
            rawRef(tgtPath(tCode, 'questions')).once('value')
          ]);
          const existFolders = toArray(existFoldersSnap.val());
          const existQuestions = toArray(existQuestionsSnap.val());

          const folderIdMap = {};
          srcFolders.forEach(sf => {
            const match = existFolders.find(ef => ef.name === sf.name);
            if (match) {
              folderIdMap[sf.id] = match.id;
            } else {
              const newFolderId = `qf_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              folderIdMap[sf.id] = newFolderId;
              existFolders.push({ ...sf, id: newFolderId });
            }
          });

          srcQuestions.forEach(sq => {
            const newQId = `q_copy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const mappedFolderId = sq.folderId ? (folderIdMap[sq.folderId] || sq.folderId) : null;
            existQuestions.push({
              ...sq,
              id: newQId,
              folderId: mappedFolderId,
              reactedBy: null,
              reactions: { like: 0, love: 0, laugh: 0, wow: 0 },
              commentCount: 0
            });
          });

          writePromises.push(rawRef(tgtPath(tCode, 'quiz/questionFolders')).set(toMap(existFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'questions')).set(toMap(existQuestions)));
        }
      }

      // B. 處理圖片與分類資料夾
      if (modules.images) {
        const srcFolders = toArray(srcData.imageFolders);
        const srcImages = toArray(srcData.images);

        if (copyMode === 'overwrite') {
          const cleanedImages = srcImages.map(img => ({
            ...img,
            reactedBy: null,
            reactions: { like: 0, love: 0, laugh: 0, wow: 0 }
          }));
          writePromises.push(rawRef(tgtPath(tCode, 'quiz/imageFolders')).set(toMap(srcFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'images')).set(toMap(cleanedImages)));
        } else {
          const [existFoldersSnap, existImagesSnap] = await Promise.all([
            rawRef(tgtPath(tCode, 'quiz/imageFolders')).once('value'),
            rawRef(tgtPath(tCode, 'images')).once('value')
          ]);
          const existFolders = toArray(existFoldersSnap.val());
          const existImages = toArray(existImagesSnap.val());

          const folderIdMap = {};
          srcFolders.forEach(sf => {
            const match = existFolders.find(ef => ef.name === sf.name);
            if (match) {
              folderIdMap[sf.id] = match.id;
            } else {
              const newFolderId = `imgf_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              folderIdMap[sf.id] = newFolderId;
              existFolders.push({ ...sf, id: newFolderId });
            }
          });

          srcImages.forEach(img => {
            const newId = `img_copy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const mappedFolderId = img.folderId ? (folderIdMap[img.folderId] || img.folderId) : null;
            existImages.push({
              ...img,
              id: newId,
              folderId: mappedFolderId,
              reactedBy: null,
              reactions: { like: 0, love: 0, laugh: 0, wow: 0 }
            });
          });

          writePromises.push(rawRef(tgtPath(tCode, 'quiz/imageFolders')).set(toMap(existFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'images')).set(toMap(existImages)));
        }
      }

      // C. 處理影片與分類資料夾
      if (modules.videos) {
        const srcFolders = toArray(srcData.videoFolders);
        const srcVideos = toArray(srcData.videos);

        if (copyMode === 'overwrite') {
          const cleanedVideos = srcVideos.map(vid => ({
            ...vid,
            reactedBy: null,
            reactions: { like: 0, love: 0, laugh: 0, wow: 0 }
          }));
          writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoFolders')).set(toMap(srcFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'videos')).set(toMap(cleanedVideos)));
        } else {
          const [existFoldersSnap, existVideosSnap] = await Promise.all([
            rawRef(tgtPath(tCode, 'quiz/videoFolders')).once('value'),
            rawRef(tgtPath(tCode, 'videos')).once('value')
          ]);
          const existFolders = toArray(existFoldersSnap.val());
          const existVideos = toArray(existVideosSnap.val());

          const folderIdMap = {};
          srcFolders.forEach(sf => {
            const match = existFolders.find(ef => ef.name === sf.name);
            if (match) {
              folderIdMap[sf.id] = match.id;
            } else {
              const newFolderId = `vidf_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              folderIdMap[sf.id] = newFolderId;
              existFolders.push({ ...sf, id: newFolderId });
            }
          });

          srcVideos.forEach(vid => {
            const newId = `vid_copy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const mappedFolderId = vid.folderId ? (folderIdMap[vid.folderId] || vid.folderId) : null;
            existVideos.push({
              ...vid,
              id: newId,
              folderId: mappedFolderId,
              reactedBy: null,
              reactions: { like: 0, love: 0, laugh: 0, wow: 0 }
            });
          });

          writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoFolders')).set(toMap(existFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'videos')).set(toMap(existVideos)));
        }
      }

      // D. 處理教師分享與分類資料夾
      if (modules.teacherShares) {
        const srcFolders = toArray(srcData.teacherShareFolders);
        const srcShares = toArray(srcData.teacherShares);

        if (copyMode === 'overwrite') {
          writePromises.push(rawRef(tgtPath(tCode, 'quiz/teacherShareFolders')).set(toMap(srcFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'teacherShares')).set(toMap(srcShares)));
        } else {
          const [existFoldersSnap, existSharesSnap] = await Promise.all([
            rawRef(tgtPath(tCode, 'quiz/teacherShareFolders')).once('value'),
            rawRef(tgtPath(tCode, 'teacherShares')).once('value')
          ]);
          const existFolders = toArray(existFoldersSnap.val());
          const existShares = toArray(existSharesSnap.val());

          const folderIdMap = {};
          srcFolders.forEach(sf => {
            const match = existFolders.find(ef => ef.name === sf.name);
            if (match) {
              folderIdMap[sf.id] = match.id;
            } else {
              const newFolderId = `tsf_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              folderIdMap[sf.id] = newFolderId;
              existFolders.push({ ...sf, id: newFolderId });
            }
          });

          srcShares.forEach(sh => {
            const newId = `share_copy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
            const mappedFolderId = sh.folderId ? (folderIdMap[sh.folderId] || sh.folderId) : null;
            existShares.push({
              ...sh,
              id: newId,
              folderId: mappedFolderId
            });
          });

          writePromises.push(rawRef(tgtPath(tCode, 'quiz/teacherShareFolders')).set(toMap(existFolders)));
          writePromises.push(rawRef(tgtPath(tCode, 'teacherShares')).set(toMap(existShares)));
        }
      }

      // E. 跨班只複製選擇題教材，不帶入出題歷史與作答。
      if (modules.quiz) {
        const source = toArray(srcData.quizQuestionBank);
        const targetRef = rawRef(tgtPath(tCode, 'quiz/questionBank'));
        const targetData = (await targetRef.once('value')).val() || {};
        const updates = {};
        if (copyMode === 'overwrite') for (const key of Object.keys(targetData)) updates[key] = null;
        const existing = copyMode === 'overwrite' ? [] : toArray(targetData);
        for (const q of source) {
          if (existing.some(eq => eq.question === q.question && JSON.stringify(eq.options) === JSON.stringify(q.options))) continue;
          const item = { question: q.question || '', options: q.options || [], quizType: q.quizType || 'single', createdAt: Date.now(), order: existing.length };
          for (const field of ['pairs', 'matchOptions', 'correctOptions', 'correctAnswer', 'chartType']) if (q[field] !== undefined) item[field] = q[field];
          updates[targetRef.push().key] = item;
          existing.push(item);
        }
        if (Object.keys(updates).length) await targetRef.update(updates);
      }

      // F. 處理影片測驗組合 (quiz/videoQuizCustomSets 與 quiz/videoQuizzes; 排除 answers & session)
      if (modules.videoQuiz) {
        const srcSets = toArray(srcData.videoQuizCustomSets);
        const srcQuizzes = toArray(srcData.videoQuizzes);

        if (copyMode === 'overwrite') {
          writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoQuizCustomSets')).set(toMap(srcSets)));
          if (srcQuizzes.length > 0) {
            writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).set(toMap(srcQuizzes)));
          }
        } else {
          const [existSetsSnap, existQuizzesSnap] = await Promise.all([
            rawRef(tgtPath(tCode, 'quiz/videoQuizCustomSets')).once('value'),
            rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).once('value')
          ]);
          const existSets = toArray(existSetsSnap.val());
          const existQuizzes = toArray(existQuizzesSnap.val());

          srcSets.forEach(set => {
            const match = existSets.find(es => es.name === set.name);
            if (!match) {
              const newSetId = `set_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              existSets.push({ ...set, id: newSetId });
            }
          });

          srcQuizzes.forEach(quiz => {
            const match = existQuizzes.find(eq => eq.title === quiz.title || eq.videoUrl === quiz.videoUrl);
            if (!match) {
              const newQuizId = `vq_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              existQuizzes.push({ ...quiz, id: newQuizId });
            }
          });

          writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoQuizCustomSets')).set(toMap(existSets)));
          if (srcQuizzes.length > 0) {
            writePromises.push(rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).set(toMap(existQuizzes)));
          }
        }
      }

      // G. 僅複製文字雲備課題庫，不帶入出題歷史、成果或目前活動。
      if (modules.wordCloud) {
        const source = toArray(srcData.wordCloudQuestionBank);
        const targetRef = rawRef(tgtPath(tCode, 'quiz/wordCloud/questionBank'));
        const targetData = (await targetRef.once('value')).val() || {}, updates = {};
        if (copyMode === 'overwrite') for (const key of Object.keys(targetData)) updates[key] = null;
        const existing = copyMode === 'overwrite' ? [] : toArray(targetData);
        for (const q of source) {
          if (existing.some(eq => eq.title === q.title && (eq.imageUrl || null) === (q.imageUrl || null))) continue;
          const record = { title: q.title || '即時互動文字雲', createdAt: Date.now(), order: existing.length };
          for (const field of ['imageUrl', 'limitPerStudent', 'wordOrientation', 'cloudShape', 'customMaskUrl']) if (q[field] !== undefined) record[field] = q[field];
          updates[targetRef.push().key] = record; existing.push(record);
        }
        if (Object.keys(updates).length) await targetRef.update(updates);
      }

      // H. 互動白板歷程與同步簡報教材（附加模式略過目標班級已有同名項目）
      for (const def of archiveDefs) {
        if (!modules[def.flag]) continue;
        const targetRoot = rawRef(tCode ? `classes/${tCode}` : '/');
        const existingTitles = new Set();
        if (copyMode === 'overwrite') {
          await targetRoot.update({ [def.list]: null, [def.data]: null });
        } else {
          const existList = (await rawRef(tgtPath(tCode, def.list)).once('value')).val() || {};
          Object.values(existList).forEach(item => { if (item && item.title) existingTitles.add(item.title); });
        }
        for (const [id, item] of Object.entries(srcData[def.srcKey] || {})) {
          if (!item || typeof item !== 'object') continue;
          if (copyMode !== 'overwrite' && item.title && existingTitles.has(item.title)) continue;
          const archive = await getArchive(def, id, item);
          if (!archive) continue;
          const newId = `${def.kind === 'whiteboard' ? 'wb' : 'pres'}_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
          await targetRoot.update({
            [`${def.list}/${newId}`]: { ...archive.meta, id: newId, createdAt: Date.now(), contentBytes: archive.payload.length },
            [`${def.data}/${newId}`]: archive.payload
          });
          if (item.title) existingTitles.add(item.title);
        }
      }

      await Promise.all(writePromises);
      results.push(tCode);
    }

    results.skipped = Array.from(new Set(archiveSkipped));
    return results;
  },

  // 複製單一測驗組合到指定多個班級
  async copySingleCustomSet(setId, targetCodes = [], sourceCode = '') {
    const sCode = this.sanitizeClassCode(sourceCode);
    const targets = (targetCodes || []).map(c => this.sanitizeClassCode(c)).filter(Boolean);
    if (!targets.length) throw new Error('請至少選擇一個目標班級！');
    await window.teacherAuthManager?.assertCanManageClasses([sCode, ...targets]);

    const srcPath = (p) => sCode ? `classes/${sCode}/${p}` : p;
    const tgtPath = (tCode, p) => tCode ? `classes/${tCode}/${p}` : p;

    // 讀取來源組合
    const snap = await rawRef(srcPath('quiz/videoQuizCustomSets')).once('value');
    const val = snap.val() || {};
    let targetSet = null;
    if (Array.isArray(val)) {
      targetSet = val.find(s => s && s.id === setId);
    } else if (val[setId]) {
      targetSet = val[setId];
    } else {
      targetSet = Object.values(val).find(s => s && s.id === setId);
    }

    // 若 Firebase 尚未儲存，嘗試由 LocalStorage 讀取
    if (!targetSet && typeof localStorage !== 'undefined') {
      try {
        const localSets = JSON.parse(window.boardStorage.local.getItem('video_quiz_custom_sets_v1') || '[]');
        targetSet = localSets.find(s => s && s.id === setId);
      } catch (e) {}
    }

    if (!targetSet) {
      throw new Error(`查無 ID 為【${setId}】的測驗組合！`);
    }

    // 讀取相關題目定義
    const vqSnap = await rawRef(srcPath('quiz/videoQuizzes')).once('value');
    let allQuizzes = vqSnap.val() || {};
    if (!allQuizzes && typeof localStorage !== 'undefined') {
      try {
        allQuizzes = JSON.parse(window.boardStorage.local.getItem('video_quizzes_v1') || '[]');
      } catch (e) {}
    }

    const toArray = (v) => {
      if (!v) return [];
      if (Array.isArray(v)) return v.filter(Boolean);
      return Object.values(v);
    };

    const toMap = (arr) => {
      const obj = {};
      arr.forEach((item, idx) => {
        const id = item.id || `item_${idx}_${Date.now()}`;
        obj[id] = item;
      });
      return obj;
    };

    const copiedCount = [];

    for (const tCode of targets) {
      if (sCode && sCode === tCode) continue;

      const [existSetsSnap, existQuizzesSnap] = await Promise.all([
        rawRef(tgtPath(tCode, 'quiz/videoQuizCustomSets')).once('value'),
        rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).once('value')
      ]);

      const existSets = toArray(existSetsSnap.val());
      const existQuizzes = toArray(existQuizzesSnap.val());

      // 檢查是否已有名稱相同的組合
      const matchIndex = existSets.findIndex(es => es.name === targetSet.name);
      const newSetId = `set_copy_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
      const setToAdd = {
        ...targetSet,
        id: newSetId,
        createdAt: Date.now()
      };

      if (matchIndex >= 0) {
        existSets[matchIndex] = setToAdd;
      } else {
        existSets.unshift(setToAdd);
      }

      // 合併關聯的影片題目
      const relatedQuizzes = toArray(allQuizzes).filter(q => {
        return (targetSet.quizIds || []).includes(q.id) || (targetSet.quizTitles || []).includes(q.title);
      });

      relatedQuizzes.forEach(rq => {
        const qMatch = existQuizzes.find(eq => eq.title === rq.title);
        if (!qMatch) {
          existQuizzes.push(rq);
        }
      });

      await Promise.all([
        rawRef(tgtPath(tCode, 'quiz/videoQuizCustomSets')).set(toMap(existSets)),
        rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).set(toMap(existQuizzes))
      ]);

      copiedCount.push(tCode);
    }

    return { set: targetSet, copiedCount };
  },

  // 複製單一項目到指定多個班級（提問、圖片、影片、教師分享、選擇題、影片出題）
  async copySingleItem({ moduleType, itemId, targetCodes = [], sourceCode = '' }) {
    const sCode = this.sanitizeClassCode(sourceCode);
    const targets = (targetCodes || []).map(c => this.sanitizeClassCode(c));
    if (!targets.length) throw new Error('請至少選擇一個目標班級！');
    await window.teacherAuthManager?.assertCanManageClasses([sCode, ...targets]);

    const srcPath = (p) => sCode ? `classes/${sCode}/${p}` : p;
    const tgtPath = (tCode, p) => tCode ? `classes/${tCode}/${p}` : p;

    const toArray = (v) => {
      if (!v) return [];
      if (Array.isArray(v)) return v.filter(Boolean);
      return Object.values(v);
    };

    const toMap = (arr) => {
      const obj = {};
      arr.forEach((item, idx) => {
        const id = item.id || `item_${idx}_${Date.now()}`;
        obj[id] = item;
      });
      return obj;
    };

    let itemData = null;
    let folderName = '';
    let folderTypePath = '';

    if (moduleType === 'questions') {
      const snap = await rawRef(srcPath(`questions/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('questions')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.app && window.app.questions) {
        itemData = window.app.questions.find(q => q && q.id === itemId);
      }
      folderTypePath = 'quiz/questionFolders';
    } else if (moduleType === 'images') {
      const snap = await rawRef(srcPath(`images/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('images')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.app && window.app.images) {
        itemData = window.app.images.find(img => img && img.id === itemId);
      }
      folderTypePath = 'quiz/imageFolders';
    } else if (moduleType === 'videos') {
      const snap = await rawRef(srcPath(`videos/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('videos')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.app && window.app.videos) {
        itemData = window.app.videos.find(v => v && v.id === itemId);
      }
      folderTypePath = 'quiz/videoFolders';
    } else if (moduleType === 'teacherShares') {
      const snap = await rawRef(srcPath(`teacherShares/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('teacherShares')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.app && window.app.shares) {
        itemData = window.app.shares.find(s => s && s.id === itemId);
      }
      folderTypePath = 'quiz/teacherShareFolders';
    } else if (moduleType === 'quiz') {
      const snap = await rawRef(srcPath(`quiz/questionBank/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('quiz/questionBank')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.quiz && window.quiz.questionBank) {
        itemData = window.quiz.questionBank[itemId];
      }
    } else if (moduleType === 'videoQuiz') {
      const snap = await rawRef(srcPath(`quiz/videoQuizzes/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('quiz/videoQuizzes')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.videoQuiz && window.videoQuiz.quizzes) {
        itemData = window.videoQuiz.quizzes.find(q => q && q.id === itemId);
      }
    } else if (moduleType === 'wordCloud') {
      const snap = await rawRef(srcPath(`quiz/wordCloud/questionBank/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('quiz/wordCloud/questionBank')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.wordCloud && window.wordCloud.questionBank) {
        itemData = window.wordCloud.questionBank[itemId];
      }
    } else if (moduleType === 'whiteboardArchive') {
      const snap = await rawRef(srcPath(`whiteboard_archives/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('whiteboard_archives')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.whiteboardArchives) {
        itemData = window.whiteboardArchives[itemId];
      }
      if (!itemData && window.parent && window.parent.whiteboardArchives) {
        itemData = window.parent.whiteboardArchives[itemId];
      }
    } else if (moduleType === 'presentationMaterial') {
      const snap = await rawRef(srcPath(`presentation_materials/${itemId}`)).once('value');
      itemData = snap.val();
      if (!itemData) {
        const pSnap = await rawRef(srcPath('presentation_materials')).once('value');
        const pVal = pSnap.val();
        if (pVal) itemData = pVal[itemId];
      }
      if (!itemData && window.presentationManager && window.presentationManager.materialsBank) {
        itemData = window.presentationManager.materialsBank[itemId];
      }
    }

    if (!itemData) {
      throw new Error(`找不到欲複製的項目（ID: ${itemId}）！`);
    }

    let archivePayload = null;
    if (moduleType === 'whiteboardArchive' || moduleType === 'presentationMaterial') {
      const archiveKind = moduleType === 'whiteboardArchive' ? 'whiteboard' : 'presentation';
      let decoded;
      if (itemData.format === 'zip-json-v1') {
        const dataPath = moduleType === 'whiteboardArchive' ? 'whiteboard_archive_data' : 'presentation_material_data';
        const payloadSnap = await rawRef(srcPath(`${dataPath}/${itemId}`)).once('value');
        archivePayload = payloadSnap.val();
        if (typeof archivePayload !== 'string' || !archivePayload) throw new Error('來源歷程內容不存在，無法複製');
        decoded = await BoardArchiveStore.unpack(archivePayload);
      } else {
        // 2026-11-07 前的舊版內嵌格式：取出內嵌內容壓縮後，以新格式複製到目標班級（不變更來源資料）
        decoded = BoardArchiveStore.legacyContent(itemData, archiveKind);
        if (!decoded) throw new Error('來源歷程內容不完整，無法複製');
        archivePayload = await BoardArchiveStore.pack(decoded);
        itemData = { ...BoardArchiveStore.legacyMetadata(itemData, archiveKind), format: 'zip-json-v1' };
      }
      if (!decoded || (moduleType === 'whiteboardArchive' ? (!decoded.canvases || !decoded.pages) : !Array.isArray(decoded.slides))) throw new Error('來源歷程內容不完整，無法複製');
      if (moduleType === 'presentationMaterial') { delete decoded.submissions; archivePayload = await BoardArchiveStore.pack(decoded); }
    }

    // 若有資料夾，取得來源資料夾名稱
    if (itemData.folderId && folderTypePath) {
      const fSnap = await rawRef(srcPath(`${folderTypePath}/${itemData.folderId}`)).once('value');
      let fVal = fSnap.val();
      if (!fVal) {
        const pfSnap = await rawRef(srcPath(folderTypePath)).once('value');
        const pfVal = pfSnap.val();
        if (pfVal) fVal = pfVal[itemData.folderId];
      }
      if (fVal && fVal.name) {
        folderName = fVal.name;
      } else if (window.app) {
        const folderList = moduleType === 'questions' ? window.app.questionFolders
          : moduleType === 'images' ? window.app.imageFolders
          : moduleType === 'videos' ? window.app.videoFolders
          : window.app.shareFolders;
        const found = (folderList || []).find(f => f && f.id === itemData.folderId);
        if (found) folderName = found.name;
      }
    }

    const copiedTargets = [];

    for (const tCode of targets) {
      if (sCode && sCode === tCode) continue;

      let mappedFolderId = null;
      if (folderName && folderTypePath) {
        const tgtFoldersSnap = await rawRef(tgtPath(tCode, folderTypePath)).once('value');
        const tgtFolders = toArray(tgtFoldersSnap.val());
        const matchFolder = tgtFolders.find(f => f && f.name === folderName);
        if (matchFolder) {
          mappedFolderId = matchFolder.id;
        } else {
          mappedFolderId = `folder_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
          tgtFolders.push({
            id: mappedFolderId,
            name: folderName,
            sortOrder: tgtFolders.length
          });
          await rawRef(tgtPath(tCode, folderTypePath)).set(toMap(tgtFolders));
        }
      }

      const newId = `${moduleType.slice(0, 4)}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

      if (moduleType === 'questions') {
        const newQuestion = {
          ...itemData,
          id: newId,
          folderId: mappedFolderId || null,
          timestamp: Date.now(),
          reactedBy: null,
          reactions: { like: 0, love: 0, laugh: 0, wow: 0 },
          comments: null
        };
        await rawRef(tgtPath(tCode, `questions/${newId}`)).set(newQuestion);
      } else if (moduleType === 'images') {
        const newImage = {
          ...itemData,
          id: newId,
          folderId: mappedFolderId || null,
          timestamp: Date.now(),
          reactedBy: null,
          reactions: { like: 0, love: 0, laugh: 0, wow: 0 },
          comments: null
        };
        await rawRef(tgtPath(tCode, `images/${newId}`)).set(newImage);
      } else if (moduleType === 'videos') {
        const newVideo = {
          ...itemData,
          id: newId,
          folderId: mappedFolderId || null,
          timestamp: Date.now(),
          reactedBy: null,
          reactions: { like: 0, love: 0, laugh: 0, wow: 0 },
          comments: null
        };
        await rawRef(tgtPath(tCode, `videos/${newId}`)).set(newVideo);
      } else if (moduleType === 'teacherShares') {
        const newShare = {
          ...itemData,
          id: newId,
          folderId: mappedFolderId || null,
          timestamp: Date.now(),
          comments: null
        };
        await rawRef(tgtPath(tCode, `teacherShares/${newId}`)).set(newShare);
      } else if (moduleType === 'quiz') {
        const newQuizItem = { question: itemData.question || '', options: itemData.options || [], quizType: itemData.quizType || 'single', createdAt: Date.now() };
        for (const field of ['pairs', 'matchOptions', 'correctOptions', 'correctAnswer', 'chartType']) if (itemData[field] !== undefined) newQuizItem[field] = itemData[field];
        await rawRef(tgtPath(tCode, `quiz/questionBank/${newId}`)).set(newQuizItem);
      } else if (moduleType === 'videoQuiz') {
        const existQuizzesSnap = await rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).once('value');
        const existQuizzes = toArray(existQuizzesSnap.val());
        const cleanedQuiz = {
          ...itemData,
          id: newId,
          createdAt: Date.now()
        };
        delete cleanedQuiz.answers;
        delete cleanedQuiz.studentScores;
        const matchIdx = existQuizzes.findIndex(q => q && q.title === cleanedQuiz.title);
        if (matchIdx >= 0) {
          existQuizzes[matchIdx] = cleanedQuiz;
        } else {
          existQuizzes.unshift(cleanedQuiz);
        }
        await rawRef(tgtPath(tCode, 'quiz/videoQuizzes')).set(toMap(existQuizzes));
      } else if (moduleType === 'wordCloud') {
        const newWcItem = { title: itemData.title || '即時互動文字雲', createdAt: Date.now() };
        for (const field of ['imageUrl', 'limitPerStudent', 'wordOrientation', 'cloudShape', 'customMaskUrl']) if (itemData[field] !== undefined) newWcItem[field] = itemData[field];
        await rawRef(tgtPath(tCode, `quiz/wordCloud/questionBank/${newId}`)).set(newWcItem);
      } else if (moduleType === 'whiteboardArchive') {
        const newArchiveItem = {
          ...itemData,
          id: newId,
          createdAt: Date.now()
        };
        newArchiveItem.contentBytes = archivePayload.length;
        await rawRef(tCode ? `classes/${tCode}` : '/').update({ [`whiteboard_archives/${newId}`]: newArchiveItem, [`whiteboard_archive_data/${newId}`]: archivePayload });
      } else if (moduleType === 'presentationMaterial') {
        const newMaterialItem = {
          ...itemData,
          id: newId,
          createdAt: Date.now()
        };
        delete newMaterialItem.submissions;
        newMaterialItem.contentBytes = archivePayload.length;
        await rawRef(tCode ? `classes/${tCode}` : '/').update({ [`presentation_materials/${newId}`]: newMaterialItem, [`presentation_material_data/${newId}`]: archivePayload });
      }

      copiedTargets.push(tCode);
    }

    return { item: itemData, copiedTargets };
  }
};

// 同一班級的所有模組共用一個已就緒的資料庫與路徑規則。
var db = null;
var rawDb = null;
var rawRef = null;
var storage = null;

function bindBoardDatabase(database, parentPage) {
  rawDb = database;
  db = database;
  if (parentPage) {
    window.currentClassCode = parentPage.currentClassCode;
    rawRef = parentPage.rawRef;
    window.firebaseAuth = parentPage.firebaseAuth;
    return;
  }
  window.currentClassCode = ClassRoomManager.getActiveClassCode();
  rawRef = rawDb.ref.bind(rawDb);
  rawDb.rawRef = rawRef;

  // 若先前記錄此網路環境需走備用通道 (Long-Polling)，可直接調用加快連線
  try {
    if (window.boardStorage.local.getItem('fb_prefer_long_polling') === 'true' && rawDb.INTERNAL && typeof rawDb.INTERNAL.forceLongPolling === 'function') {
      console.log('偵測到先前校園網路偏好，直接啟用備用通訊協定 (Long-Polling)');
      rawDb.INTERNAL.forceLongPolling();
    }
  } catch (e) {}

  // 透過透明代理 (Transparent Routing)，支援「一次性課堂」與「專屬班級」雙軌自動分流
  rawDb.ref = function(path) {
    if (!path || path === '/') {
      const code = window.currentClassCode;
      return code ? rawRef(`classes/${code}`) : rawRef();
    }
    // 系統內部保留路徑不加班級前綴 (如連線檢測 .info/connected、班級名單 registered_classes)
    if (path.startsWith('.info/') || path.startsWith('system/') || path.startsWith('classes/') || path.startsWith('registered_classes')) {
      return rawRef(path);
    }
    const cleanPath = path.startsWith('/') ? path.substring(1) : path;
    const code = window.currentClassCode;

    // 雙軌分流核心：
    // 1. 若處於專屬班級（有班級代碼）：自動導向 classes/{classCode}/{cleanPath}
    // 2. 若處於一次性課堂（無班級代碼）：維持原本的 cleanPath（零破壞、100% 相容既有課堂資料！）
    if (code) {
      return rawRef(`classes/${code}/${cleanPath}`);
    } else {
      return rawRef(cleanPath);
    }
  };
}
