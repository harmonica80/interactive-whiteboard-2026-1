/**
 * teacher-db-auth.js - 老師密碼由資料庫規則檢查（安全模式）
 *
 * teacher_secrets/{老師}  ：密碼證明，規則禁止任何人讀取
 * teacher_sessions/{裝置} ：這台裝置的老師登記，密碼證明相符才寫得進去，12 小時未更新即失效
 * teachers/{老師}         ：姓名、密碼提示、鹽值等公開資料
 *
 * 只有資料庫已發布新版規則（firebase-rules.secure.json）時才會啟用，否則沿用原本的瀏覽器比對。
 */
(function (window) {
  'use strict';

  const SESSION_REFRESH_MS = 30 * 60 * 1000;
  const auth = window.teacherAuthManager;
  const isDenied = error => /permission/i.test(String((error && (error.code || error.message)) || error));
  const deviceUid = () => (window.boardTarget && window.boardTarget.mode === 'secure' && window.firebaseAuth && window.firebaseAuth.currentUser && window.firebaseAuth.currentUser.uid) || '';
  const serverTime = () => window.firebase.database.ServerValue.TIMESTAMP;
  const newSalt = () => Array.from(window.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const toBytes = hex => Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16));
  const isSalt = value => /^[0-9a-f]{32}$/.test(value || '');

  async function canRead(path) {
    try {
      await window.rawRef(path).once('value');
      return true;
    } catch (error) {
      if (isDenied(error)) return false;
      throw error;
    }
  }

  let activeCheck = null;
  let refreshTimer = null;

  const dbAuth = {
    /**
     * 資料庫是否已換上新版規則：密碼區讀不到，但讀得到自己裝置的登記。網路錯誤時拋出例外。
     * @param {boolean} recheck 重新檢查，不沿用這個頁面先前的結果
     */
    isActive(recheck = false) {
      const uid = deviceUid();
      if (!uid) return Promise.resolve(false);
      if (!activeCheck || recheck) {
        activeCheck = Promise.all([canRead('teacher_secrets/_check'), canRead(`teacher_sessions/${uid}`)])
          .then(([secretReadable, sessionReadable]) => !secretReadable && sessionReadable);
        activeCheck.catch(() => { activeCheck = null; });
      }
      return activeCheck;
    },

    createProof(password, salt) {
      return auth.derivePasswordHash(password, toBytes(salt));
    },

    register(teacherId, proof) {
      return window.rawRef(`teacher_sessions/${deviceUid()}`).set({ tid: teacherId, proof, at: serverTime() });
    },

    /**
     * 登入：逐一嘗試可能的老師，由資料庫決定密碼證明是否相符
     * @returns {Promise<Object>} { status: 'ok' | 'wrong' | 'setup', teacher }
     */
    async login(password) {
      const teachers = await auth.loadTeachers();
      const ready = Object.keys(teachers).filter(id => isSalt(teachers[id].passwordSalt));
      if (!ready.length) return { status: 'setup' };
      const ownerId = await auth.getCurrentClassOwnerTeacherId();
      const activeId = auth.getActiveTeacherId();
      const candidates = ready.includes(ownerId) ? [ownerId] : ready.sort((a, b) => (b === activeId) - (a === activeId));
      for (const teacherId of candidates) {
        const proof = await this.createProof(password, teachers[teacherId].passwordSalt);
        try {
          await this.register(teacherId, proof);
        } catch (error) {
          if (isDenied(error)) continue;
          throw error;
        }
        const teacher = { ...teachers[teacherId], teacherId };
        auth.setActiveTeacher(teacherId, teacher.name);
        // 換規則前建立的密碼證明曾經可讀，第一次登入就換新，並清掉舊的密碼資料
        if (teacher.renewProof || teacher.passwordHash) await this.changePassword(password);
        this.keepSession();
        return { status: 'ok', teacher };
      }
      // 資料庫擁有者清除密碼後，只有在沒有任何密碼時才讀得到班級清單；已登入的裝置除外
      if (!(await this.refreshSession()) && await canRead('registered_classes')) return { status: 'setup' };
      return { status: 'wrong' };
    },

    /**
     * 更改密碼：密碼證明、鹽值與這台裝置的登記同時更新，其他裝置的登記隨即失效
     */
    async changePassword(password) {
      const teacherId = auth.getActiveTeacherId();
      const salt = newSalt();
      const proof = await this.createProof(password, salt);
      await window.rawRef('/').update({
        [`teacher_secrets/${teacherId}`]: proof,
        [`teacher_sessions/${deviceUid()}`]: { tid: teacherId, proof, at: serverTime() },
        [`teachers/${teacherId}/passwordSalt`]: salt,
        [`teachers/${teacherId}/passwordHash`]: null,
        [`teachers/${teacherId}/renewProof`]: null,
        [`teachers/${teacherId}/updatedAt`]: Date.now()
      });
    },

    /**
     * 第一次使用：建立老師與密碼。資料庫內已有老師時，規則會拒絕
     */
    async setup({ name, password, hint }) {
      if (auth.isPasswordTooShort(password)) throw new Error('密碼長度至少需 8 碼！');
      // 資料庫內已有班級時沿用原本的老師代號，班級才會接續由同一位老師管理
      const alreadySet = error => isDenied(error) ? new Error('這個白板已經有老師設定過密碼，請重新整理後用該密碼登入。') : error;
      const classes = (await window.rawRef('registered_classes').once('value').catch(error => { throw alreadySet(error); })).val() || {};
      const counts = {};
      Object.values(classes).forEach(item => { if (item && item.ownerTeacherId) counts[item.ownerTeacherId] = (counts[item.ownerTeacherId] || 0) + 1; });
      const teacherId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || auth.getActiveTeacherId();
      const salt = newSalt();
      const proof = await this.createProof(password, salt);
      const now = Date.now();
      try {
        await window.rawRef('/').update({
          [`teacher_secrets/${teacherId}`]: proof,
          [`teacher_sessions/${deviceUid()}`]: { tid: teacherId, proof, at: serverTime() },
          [`teachers/${teacherId}`]: { teacherId, name: (name || '').trim() || '授課老師', passwordHint: (hint || '').trim(), passwordSalt: salt, createdAt: now, updatedAt: now }
        });
      } catch (error) {
        throw alreadySet(error);
      }
      auth.setActiveTeacher(teacherId, (name || '').trim() || '授課老師');
    },

    /**
     * 換上新規則前先建立密碼證明（需先通過原本的密碼驗證），換規則後第一次登入會自動換新
     */
    async prepare(password) {
      if (await this.isActive()) throw new Error('資料庫已使用新版規則，不需要準備。');
      if (!deviceUid()) throw new Error('只有安全模式可以使用。');
      const result = await auth.verifyPassword(password);
      if (!result.success || result.isDefault) throw new Error(result.isDefault ? '請先設定專屬密碼。' : result.message);
      const teacherId = result.teacher.teacherId;
      const salt = newSalt();
      const proof = await this.createProof(password, salt);
      await window.rawRef('/').update({
        [`teacher_secrets/${teacherId}`]: proof,
        [`teachers/${teacherId}/passwordSalt`]: salt,
        [`teachers/${teacherId}/renewProof`]: true
      });
      return teacherId;
    },

    /**
     * 重寫自己的登記並更新時間；密碼已更改或登記逾時時會被拒絕
     * @returns {Promise<boolean>}
     */
    async refreshSession() {
      const uid = deviceUid();
      const session = (await window.rawRef(`teacher_sessions/${uid}`).once('value')).val();
      if (!session || session.tid !== auth.getActiveTeacherId() || Date.now() + (Number(window.app && window.app.serverTimeOffset) || 0) - session.at > 12 * 60 * 60 * 1000) return false;
      try {
        await this.register(session.tid, session.proof);
      } catch (error) {
        if (isDenied(error)) return false;
        throw error;
      }
      this.keepSession();
      return true;
    },

    keepSession() {
      if (refreshTimer) return;
      refreshTimer = window.setInterval(() => {
        if (window.app && window.app.isAdmin) this.refreshSession().catch(() => {});
      }, SESSION_REFRESH_MS);
    },

    async logout() {
      window.clearInterval(refreshTimer);
      refreshTimer = null;
      if (await this.isActive().catch(() => false)) await window.rawRef(`teacher_sessions/${deviceUid()}`).remove().catch(() => {});
    }
  };

  auth.dbAuth = dbAuth;
})(window);
