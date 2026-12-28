/**
 * teacher_auth_manager.js - 教師身分與管理員安全認證管理模組
 * 
 * 功能亮點：
 * 1. SHA-256 不可逆雜湊加密 (Web Crypto API + 純 JS 雙重容錯)，零明文存儲
 * 2. 認老師架構：單一教師設定專屬密碼，所建所有白板自動套用；一次性/公共白板全相容
 * 3. 防暴力破解鎖定：連續錯誤 5 次自動鎖定 180 秒 (3 分鐘)，帶即時倒數與狀態保護
 * 4. 忘記密碼自救機制：
 *    - 第一線：密碼提示（已移除安全提問，避免答案被猜中而遭他人重設密碼）
 *    - 終極自救保障：資料庫擁有者登入 Firebase 控制台刪除密碼節點即可自救重設 (徹底脫鉤，無全域萬能鑰匙後門)
 * 5. 向下相容：初次使用或舊班級預設密碼 1234 仍可登入，後台顯示琥珀色警告提醒儘速修改
 */

(function (window) {
  'use strict';

  // 預設與系統保留常數
  const DEFAULT_PASSWORD_HASH = '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4'; // '1234'
  const DEFAULT_PASSWORD_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000; // 預設密碼 1234 寬限期：7 天 (自啟用/初次登入起算 1 週)
  
  const MIN_PASSWORD_LENGTH = 8;
  const PASSWORD_KDF = 'pbkdf2-sha256';
  const PASSWORD_KDF_ITERATIONS = 600000;

  const STORAGE_KEYS = {
    ACTIVE_TEACHER: 'wb_active_teacher_id',
    ACTIVE_TEACHER_NAME: 'wb_active_teacher_name',
    LOCKOUT: 'wb_admin_auth_lockout_v1',
    LOCAL_CACHE: 'wb_teacher_profile_cache_'
  };

  const MAX_FAILED_ATTEMPTS = 5;
  const LOCKOUT_DURATION_MS = 180 * 1000; // 3 分鐘 (180 秒)

  class TeacherAuthManager {
    constructor() {
      this.lockoutTimer = null;
      this.currentVerifiedTeacher = null;
    }

    /**
     * 取得預設密碼 1234 的過期時間戳記 (自首次登入/啟用起算 7 天 / 一週)
     */
    getDefaultPasswordExpiryTimestamp(profile) {
      const baseTime = (profile && (profile.defaultPasswordCreatedAt || profile.createdAt)) || this._getFallbackInitTime();
      return baseTime + DEFAULT_PASSWORD_GRACE_PERIOD_MS;
    }

    _getFallbackInitTime() {
      let t = parseInt(window.boardStorage.local.getItem('wb_default_pwd_init_ts'), 10);
      if (!t || isNaN(t)) {
        t = Date.now();
        try { window.boardStorage.local.setItem('wb_default_pwd_init_ts', String(t)); } catch (e) {}
      }
      return t;
    }

    /**
     * 檢查預設密碼 1234 是否已過期 (超過首次登入起算之一週寬限期)
     */
    isDefaultPasswordExpired(profile) {
      const expiry = this.getDefaultPasswordExpiryTimestamp(profile);
      return Date.now() > expiry;
    }

    /**
     * 取得預設密碼距離一週寬限期尚餘天數
     */
    getDefaultPasswordRemainingDays(profile) {
      const expiry = this.getDefaultPasswordExpiryTimestamp(profile);
      const diff = expiry - Date.now();
      if (diff <= 0) return 0;
      return Math.max(1, Math.ceil(diff / (1000 * 60 * 60 * 24)));
    }

    /**
     * 計算字串之 SHA-256 雜湊 (小寫 Hex 字串)
     */
    async sha256(text) {
      if (typeof text !== 'string') text = String(text || '');
      // 優先使用 Web Crypto API
      if (window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === 'function') {
        try {
          const encoder = new TextEncoder();
          const data = encoder.encode(text);
          const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
          const hashArray = Array.from(new Uint8Array(hashBuffer));
          return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        } catch (e) {
          console.warn('Web Crypto API 執行失敗，使用內建演算法 fallback:', e);
        }
      }
      return this._fallbackSha256(text);
    }

    async derivePasswordHash(password, salt) {
      if (!window.crypto?.subtle) {
        throw new Error('請從 HTTPS 網頁開啟白板，以使用管理員密碼功能。');
      }
      const key = await window.crypto.subtle.importKey(
        'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
      );
      const result = await window.crypto.subtle.deriveBits({
        name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PASSWORD_KDF_ITERATIONS
      }, key, 256);
      return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
    }

    isPasswordTooShort(password) {
      return Array.from(password).length < MIN_PASSWORD_LENGTH;
    }

    async createPasswordHash(password) {
      if (this.isPasswordTooShort(password)) {
        throw new Error(`新密碼長度至少需 ${MIN_PASSWORD_LENGTH} 碼！`);
      }
      if (!window.crypto?.subtle) {
        throw new Error('請從 HTTPS 網頁開啟白板，以設定管理員密碼。');
      }
      const salt = window.crypto.getRandomValues(new Uint8Array(16));
      const saltHex = Array.from(salt, byte => byte.toString(16).padStart(2, '0')).join('');
      const hash = await this.derivePasswordHash(password, salt);
      return `${PASSWORD_KDF}$${PASSWORD_KDF_ITERATIONS}$${saltHex}$${hash}`;
    }

    async matchesPasswordHash(password, storedHash, legacyHash) {
      if (/^[0-9a-f]{64}$/.test(storedHash || '')) return storedHash === legacyHash;
      if (typeof storedHash !== 'string' || !storedHash) return false;
      const [algorithm, iterations, saltHex, hash, ...rest] = storedHash.split('$');
      if (algorithm !== PASSWORD_KDF || iterations !== String(PASSWORD_KDF_ITERATIONS) ||
          !/^[0-9a-f]{32}$/.test(saltHex || '') || !/^[0-9a-f]{64}$/.test(hash || '') || rest.length) return false;
      const salt = Uint8Array.from(saltHex.match(/../g), byte => parseInt(byte, 16));
      return await this.derivePasswordHash(password, salt) === hash;
    }

    /**
     * 純 JS SHA-256 容錯備援實作 (確保在任何環境/file:// 協定皆 100% 正常運作)
     */
    _fallbackSha256(ascii) {
      function rightRotate(value, amount) {
        return (value >>> amount) | (value << (32 - amount));
      }
      const mathPow = Math.pow;
      const maxWord = mathPow(2, 32);
      let lengthProperty = 'length';
      let i, j;
      let result = '';
      const words = [];
      const asciiBitLength = ascii[lengthProperty] * 8;
      let hash = [];
      let k = [];
      let primeCounter = 0;

      const isComposite = {};
      for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
          for (i = candidate * candidate; i < 313; i += candidate) {
            isComposite[i] = true;
          }
          if (primeCounter < 8) {
            hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
          }
          k[primeCounter] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
          primeCounter++;
        }
      }

      ascii += '\x80';
      while ((ascii[lengthProperty] % 64) - 56) ascii += '\x00';
      for (i = 0; i < ascii[lengthProperty]; i++) {
        j = ascii.charCodeAt(i);
        if (j >> 8) return ''; // 僅支援 ASCII/UTF-8 字符
        words[i >> 2] |= j << (((3 - i) % 4) * 8);
      }
      words[words[lengthProperty]] = (asciiBitLength / maxWord) | 0;
      words[words[lengthProperty]] = asciiBitLength;

      for (j = 0; j < words[lengthProperty];) {
        const w = words.slice(j, (j += 16));
        const oldHash = hash;
        hash = hash.slice(0, 8);

        for (i = 0; i < 64; i++) {
          const w15 = w[i - 15], w2 = w[i - 2];
          const s0 = rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3);
          const s1 = rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10);
          const ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
          const maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
          const s1_4 = rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25);
          const s0_0 = rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22);
          const t1 = hash[7] + s1_4 + ch + k[i] + (w[i] = (i < 16) ? w[i] : (w[i - 16] + s0 + w[i - 7] + s1) | 0);
          const t2 = s0_0 + maj;

          hash = [(t1 + t2) | 0].concat(hash);
          hash[4] = (hash[4] + t1) | 0;
        }

        for (i = 0; i < 8; i++) {
          hash[i] = (hash[i] + oldHash[i]) | 0;
        }
      }

      for (i = 0; i < 8; i++) {
        for (j = 3; j + 1; j--) {
          const b = (hash[i] >> (j * 8)) & 255;
          result += ((b < 16) ? '0' : '') + b.toString(16);
        }
      }
      return result;
    }

    /**
     * 讀取防暴力破解狀態
     */
    getLockoutStatus() {
      try {
        const raw = window.boardStorage.local.getItem(STORAGE_KEYS.LOCKOUT);
        if (!raw) return { isLocked: false, remainingSeconds: 0, failCount: 0 };
        const data = JSON.parse(raw);
        const now = Date.now();
        if (data.lockedUntil && data.lockedUntil > now) {
          const remainingSeconds = Math.ceil((data.lockedUntil - now) / 1000);
          return { isLocked: true, remainingSeconds, failCount: data.failCount || MAX_FAILED_ATTEMPTS };
        }
        // 鎖定時間已過，若鎖定過期則保留計數或重設
        if (data.lockedUntil && data.lockedUntil <= now) {
          this.clearLockout();
          return { isLocked: false, remainingSeconds: 0, failCount: 0 };
        }
        return { isLocked: false, remainingSeconds: 0, failCount: data.failCount || 0 };
      } catch (e) {
        return { isLocked: false, remainingSeconds: 0, failCount: 0 };
      }
    }

    /**
     * 記錄一次密碼錯誤
     */
    recordFailedAttempt() {
      try {
        const current = this.getLockoutStatus();
        const newCount = (current.failCount || 0) + 1;
        let lockedUntil = 0;
        let isLocked = false;
        let remainingSeconds = 0;

        if (newCount >= MAX_FAILED_ATTEMPTS) {
          lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
          isLocked = true;
          remainingSeconds = Math.ceil(LOCKOUT_DURATION_MS / 1000);
        }

        window.boardStorage.local.setItem(STORAGE_KEYS.LOCKOUT, JSON.stringify({
          failCount: newCount,
          lockedUntil: lockedUntil,
          lastFailedAt: Date.now()
        }));

        return { isLocked, remainingSeconds, failCount: newCount, remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - newCount) };
      } catch (e) {
        return { isLocked: false, remainingSeconds: 0, failCount: 1, remainingAttempts: MAX_FAILED_ATTEMPTS - 1 };
      }
    }

    /**
     * 清除防暴力破解計數與鎖定
     */
    clearLockout() {
      try {
        window.boardStorage.local.removeItem(STORAGE_KEYS.LOCKOUT);
      } catch (e) {}
    }

    /**
     * 取得當前本機記錄的使用中教師代號
     */
    getActiveTeacherId() {
      let id = window.boardStorage.local.getItem(STORAGE_KEYS.ACTIVE_TEACHER);
      if (!id) {
        // 預設教師 ID：以 T- 開頭加上隨機字串，便於區隔不同老師
        id = 'teacher_' + Math.random().toString(36).substring(2, 8);
        window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER, id);
        window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER_NAME, '授課老師');
      }
      return id;
    }

    /**
     * 設定當前使用中教師代號與名稱
     */
    setActiveTeacher(teacherId, name = '') {
      if (teacherId) {
        window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER, teacherId);
        if (name) window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER_NAME, name);
      }
    }

    /**
     * 取得目前課堂綁定的擁有者教師 ID
     */
    async getCurrentClassOwnerTeacherId() {
      const classCode = window.currentClassCode;
      if (!classCode) return null;

      try {
        if (window.firebase && typeof window.rawRef === 'function') {
          const snap = await window.rawRef(`registered_classes/${classCode}/ownerTeacherId`).once('value');
          if (snap.exists() && snap.val()) {
            return snap.val();
          }
        }
      } catch (e) {
        console.warn('getCurrentClassOwnerTeacherId error:', e);
      }
      return null;
    }

    /**
     * 讀取教師資料 (優先從 Firebase 讀取，並快取於本機)
     */
    async getTeacherProfile(teacherId) {
      if (!teacherId) teacherId = this.getActiveTeacherId();
      
      // 1. 先嘗試由 Firebase 讀取最新資料
      try {
        if (window.firebase && typeof window.rawRef === 'function') {
          const snap = await window.rawRef(`teachers/${teacherId}`).once('value');
          if (snap.exists() && snap.val()) {
            const profile = snap.val();
            // 寫入快取
            try {
              window.boardStorage.local.setItem(STORAGE_KEYS.LOCAL_CACHE + teacherId, JSON.stringify(profile));
            } catch (e) {}
            return profile;
          }
        }
      } catch (e) {
        console.warn('從 Firebase 讀取教師資料失敗，嘗試本機快取:', e);
      }

      // 2. 本機快取備援
      try {
        const cached = window.boardStorage.local.getItem(STORAGE_KEYS.LOCAL_CACHE + teacherId);
        if (cached) return JSON.parse(cached);
      } catch (e) {}

      // 3. 預設初始資料
      const now = Date.now();
      return {
        teacherId: teacherId,
        name: window.boardStorage.local.getItem(STORAGE_KEYS.ACTIVE_TEACHER_NAME) || '授課老師',
        passwordHash: DEFAULT_PASSWORD_HASH, // 預設 1234
        passwordHint: '',
        isDefault: true,
        defaultPasswordCreatedAt: now,
        createdAt: now
      };
    }

    /**
     * 儲存教師資料至 Firebase 與本機快取
     */
    async saveTeacherProfile(teacherId, data) {
      if (!teacherId) teacherId = this.getActiveTeacherId();
      const existing = await this.getTeacherProfile(teacherId);
      if (await this.usesDatabaseCheck()) {
        const publicData = { teacherId, name: (data.name !== undefined ? data.name : existing.name) || '授課老師', passwordHint: data.passwordHint !== undefined ? data.passwordHint : (existing.passwordHint || ''), updatedAt: Date.now() };
        await window.rawRef(`teachers/${teacherId}`).update(publicData);
        this.setActiveTeacher(teacherId, publicData.name);
        return { ...existing, ...publicData };
      }

      const updated = {
        teacherId: teacherId,
        name: (data.name !== undefined ? data.name : existing.name) || '授課老師',
        passwordHash: data.passwordHash !== undefined ? data.passwordHash : existing.passwordHash,
        passwordHint: data.passwordHint !== undefined ? data.passwordHint : (existing.passwordHint || ''),
        defaultPasswordCreatedAt: data.defaultPasswordCreatedAt !== undefined ? data.defaultPasswordCreatedAt : (existing.defaultPasswordCreatedAt || Date.now()),
        updatedAt: Date.now(),
        createdAt: existing.createdAt || Date.now()
      };
      // 保留課堂計時器的常用時間（存於同一教師節點，避免儲存密碼設定時被覆蓋）
      if (existing.timerPresets) updated.timerPresets = existing.timerPresets;
      if (existing.passwordSalt && data.passwordHash === undefined) {
        updated.passwordSalt = existing.passwordSalt;
        updated.renewProof = true;
      } else if (existing.passwordSalt) {
        // 改了密碼，先前準備的密碼證明已不適用
        await window.rawRef(`teacher_secrets/${teacherId}`).remove();
      }

      // 儲存至本機快取
      try {
        window.boardStorage.local.setItem(STORAGE_KEYS.LOCAL_CACHE + teacherId, JSON.stringify(updated));
        window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER, teacherId);
        window.boardStorage.local.setItem(STORAGE_KEYS.ACTIVE_TEACHER_NAME, updated.name);
      } catch (e) {}

      // 儲存至 Firebase
      if (window.firebase && typeof window.rawRef === 'function') {
        try {
          await window.rawRef(`teachers/${teacherId}`).set(updated);
        } catch (e) {
          console.error('儲存教師資料至 Firebase 失敗:', e);
          throw new Error('無法儲存至雲端資料庫，請檢查網路連線：' + e.message);
        }
      }

      return updated;
    }

    /**
     * 讀取整個資料庫的教師資料；讀取失敗時拋出錯誤，由呼叫端決定如何處理。
     * 部分資料庫規則不允許讀取整份名單，此時改為依班級的所屬老師逐一讀取。
     */
    async loadTeachers() {
      try {
        const snap = await window.rawRef('teachers').once('value');
        return snap.val() || {};
      } catch (e) {
        if (!/permission/i.test(String((e && (e.code || e.message)) || e))) throw e;
      }
      const classes = (await window.rawRef('registered_classes').once('value')).val() || {};
      const ids = new Set(Object.values(classes).map(item => item && item.ownerTeacherId).filter(Boolean));
      ids.add(this.getActiveTeacherId());
      const teachers = {};
      await Promise.all([...ids].map(async id => {
        const profile = (await window.rawRef(`teachers/${id}`).once('value')).val();
        if (profile) teachers[id] = profile;
      }));
      return teachers;
    }

    isCustomPasswordProfile(profile) {
      return Boolean(profile && (profile.passwordSalt || (profile.passwordHash && profile.passwordHash !== DEFAULT_PASSWORD_HASH)));
    }

    /**
     * 由瀏覽器比對密碼。曾使用新版規則、後來改回舊規則時，密碼資料只存在 teacher_secrets
     */
    async matchesProfile(password, profile, legacyHash) {
      if (profile.passwordHash) return this.matchesPasswordHash(password, profile.passwordHash, legacyHash);
      if (!profile.passwordSalt || !this.dbAuth) return false;
      const proof = (await window.rawRef(`teacher_secrets/${profile.teacherId}`).once('value')).val();
      return Boolean(proof) && proof === await this.dbAuth.createProof(password, profile.passwordSalt);
    }

    /**
     * 密碼是否改由資料庫檢查（安全模式且已發布新版規則）
     */
    async usesDatabaseCheck() {
      return Boolean(this.dbAuth) && this.dbAuth.isActive();
    }

    /**
     * 初始密碼 1234 是否停用：只要資料庫內有任何一位老師設定過專屬密碼，就全面停用
     */
    isDefaultPasswordRetired(teachers) {
      return Object.values(teachers || {}).some(profile => this.isCustomPasswordProfile(profile));
    }

    /**
     * 目前登入的老師能否管理這個班級。
     * 可管理：自己的班級、尚未綁定老師的班級、原老師資料已被刪除（忘記密碼重設）的班級。
     */
    canManageOwner(ownerId, teachers) {
      return !ownerId || ownerId === this.getActiveTeacherId() || !this.isCustomPasswordProfile((teachers || {})[ownerId]);
    }

    async assertCanManageClasses(codes) {
      const list = [...new Set((codes || []).filter(Boolean))];
      if (!list.length) return;
      const teachers = await this.loadTeachers();
      for (const code of list) {
        const snap = await window.rawRef(`registered_classes/${code}/ownerTeacherId`).once('value');
        if (!this.canManageOwner(snap.val(), teachers)) throw new Error(`班級【${code}】屬於其他老師，無法管理。`);
      }
    }

    /**
     * 重新整理或切換班級後，確認恢復的老師登入狀態仍然有效
     * @returns {Promise<string>} 空字串代表有效，否則為需要登出的原因
     */
    async checkRestoredSession() {
      if (await this.usesDatabaseCheck() && !(await this.dbAuth.refreshSession())) {
        return '老師登入已失效（可能已更改密碼或超過 12 小時），請重新輸入密碼。';
      }
      const teachers = await this.loadTeachers();
      if (this.isDefaultPasswordRetired(teachers) && !this.isCustomPasswordProfile(teachers[this.getActiveTeacherId()])) {
        return '初始密碼已停用，請用老師設定的專屬密碼重新登入。';
      }
      const ownerId = await this.getCurrentClassOwnerTeacherId();
      return this.canManageOwner(ownerId, teachers) ? '' : '這個班級屬於其他老師，請輸入該班老師的密碼。';
    }

    /**
     * 核心密碼驗證
     * @param {string} inputPassword 輸入的明文密碼
     * @returns {Promise<Object>} 驗證結果
     */
    async verifyPassword(inputPassword) {
      // 1. 檢查防暴力破解狀態
      const lockout = this.getLockoutStatus();
      if (lockout.isLocked) {
        return {
          success: false,
          locked: true,
          remainingSeconds: lockout.remainingSeconds,
          message: `登入嘗試次數過多，已被安全防護鎖定！請等待 ${lockout.remainingSeconds} 秒後再試。`
        };
      }

      const inputTrimmed = (inputPassword || '').trim();
      if (!inputTrimmed) {
        return { success: false, message: '請輸入管理員密碼！' };
      }

      let databaseCheck;
      try {
        databaseCheck = await this.usesDatabaseCheck();
        if (databaseCheck) return await this.verifyWithDatabase(inputTrimmed);
      } catch (e) {
        console.warn('資料庫密碼檢查失敗:', e);
        return { success: false, message: '目前無法連線檢查密碼，請檢查網路後再試一次。' };
      }

      const inputHash = await this.sha256(inputTrimmed);

      // 初始密碼看整個資料庫，不看單一瀏覽器：換新瀏覽器或無痕視窗也不能再用 1234 登入
      if (inputHash === DEFAULT_PASSWORD_HASH) {
        let teachers;
        try {
          teachers = await this.loadTeachers();
        } catch (e) {
          return { success: false, message: '目前無法確認初始密碼是否可用，請檢查網路後再試一次。' };
        }
        if (this.isDefaultPasswordRetired(teachers)) {
          const record = this.recordFailedAttempt();
          return {
            success: false,
            locked: record.isLocked,
            remainingSeconds: record.remainingSeconds,
            remainingAttempts: record.remainingAttempts,
            message: '⛔ 這個白板已有老師設定專屬密碼，初始密碼 1234 已全面停用。請輸入老師設定的專屬密碼。'
          };
        }
      }

      // 2. 判斷當前環境（班級課堂 vs 公共課堂）
      const classCode = window.currentClassCode;
      let targetTeacherId = null;

      if (classCode) {
        targetTeacherId = await this.getCurrentClassOwnerTeacherId();
      }

      // 如果當前班級有綁定老師
      if (targetTeacherId) {
        const teacherProfile = await this.getTeacherProfile(targetTeacherId);
        const expectedHash = teacherProfile.passwordHash || (teacherProfile.passwordSalt ? '' : DEFAULT_PASSWORD_HASH);

        // 若班級設定仍為預設密碼且已過期，阻擋存取
        if (expectedHash === DEFAULT_PASSWORD_HASH && this.isDefaultPasswordExpired(teacherProfile)) {
          return {
            success: false,
            locked: false,
            isExpiredDefault: true,
            message: '⛔ 系統安全政策：此班級管理密碼仍為初始預設密碼 1234，已超過一週（7天）寬限期並正式停用！請點選下方「忘記密碼？」查看重設方式（Firebase 控制台自救）。'
          };
        }

        if (await this.matchesProfile(inputTrimmed, { ...teacherProfile, passwordHash: expectedHash }, inputHash)) {
          this.clearLockout();
          this.setActiveTeacher(teacherProfile.teacherId, teacherProfile.name);
          this.currentVerifiedTeacher = teacherProfile;
          const isDef = expectedHash === DEFAULT_PASSWORD_HASH;
          if (isDef && !teacherProfile.defaultPasswordCreatedAt) {
            teacherProfile.defaultPasswordCreatedAt = Date.now();
            this.saveTeacherProfile(teacherProfile.teacherId, teacherProfile).catch(() => {});
          }
          return {
            success: true,
            teacher: teacherProfile,
            isDefault: isDef,
            remainingDays: this.getDefaultPasswordRemainingDays(teacherProfile),
            message: isDef
              ? `管理員驗證成功！（目前使用初始預設密碼 1234，一週寬限期尚餘 ${this.getDefaultPasswordRemainingDays(teacherProfile)} 天，請及早更換）`
              : '管理員密碼驗證成功！'
          };
        }

        // 若此班級老師已自訂專屬密碼，但使用者輸入系統預設密碼
        if (inputHash === DEFAULT_PASSWORD_HASH && expectedHash !== DEFAULT_PASSWORD_HASH) {
          const record = this.recordFailedAttempt();
          return {
            success: false,
            locked: record.isLocked,
            remainingSeconds: record.remainingSeconds,
            remainingAttempts: record.remainingAttempts,
            message: '⛔ 此班級白板已設定專屬安全密碼，系統預設密碼已失效！請輸入授課老師設定的專屬密碼。'
          };
        }
      } else {
        // 公共課堂／未綁定教師班級：
        // 優先檢查本機活躍教師
        const activeId = this.getActiveTeacherId();
        const activeProfile = await this.getTeacherProfile(activeId);
        const isSelfDefault = !this.isCustomPasswordProfile(activeProfile);
        
        if (activeProfile && !isSelfDefault) {
          if (await this.matchesProfile(inputTrimmed, activeProfile, inputHash)) {
            this.clearLockout();
            this.currentVerifiedTeacher = activeProfile;
            // 若在班級中且該班尚未綁定老師，自動綁定為該老師
            if (classCode && window.rawRef) {
              window.rawRef(`registered_classes/${classCode}/ownerTeacherId`).set(activeProfile.teacherId).catch(() => {});
            }
            return {
              success: true,
              teacher: activeProfile,
              isDefault: false,
              message: '管理員密碼驗證成功！'
            };
          }
        }

        // 若當前老師已設定專屬密碼，但輸入了系統預設密碼
        if (!isSelfDefault && inputHash === DEFAULT_PASSWORD_HASH) {
          const record = this.recordFailedAttempt();
          return {
            success: false,
            locked: record.isLocked,
            remainingSeconds: record.remainingSeconds,
            remainingAttempts: record.remainingAttempts,
            message: '⛔ 此管理員帳號已設定專屬安全密碼，系統預設密碼已失效！請輸入專屬密碼。'
          };
        }

        // 搜尋 Firebase 中所有教師看是否有匹配的密碼
        try {
          if (window.firebase && typeof window.rawRef === 'function') {
            const allTeachers = await this.loadTeachers();
            for (const tid in allTeachers) {
              const t = allTeachers[tid];
              if (tid !== activeId && this.isCustomPasswordProfile(t) &&
                  await this.matchesProfile(inputTrimmed, { ...t, teacherId: tid }, inputHash)) {
                this.clearLockout();
                this.setActiveTeacher(t.teacherId, t.name);
                this.currentVerifiedTeacher = t;
                // 若在班級中，自動綁定為該老師
                if (classCode && window.rawRef) {
                  window.rawRef(`registered_classes/${classCode}/ownerTeacherId`).set(t.teacherId).catch(() => {});
                }
                return {
                  success: true,
                  teacher: t,
                  isDefault: false,
                  message: `歡迎 ${t.name}！密碼驗證成功。`
                };
              }
            }
          }
        } catch (e) {
          console.warn('比對全域教師密碼失敗:', e);
        }

        // 最後比對系統預設密碼 (僅在當前帳號尚未設定過專屬密碼且未過期時允許)
        if (isSelfDefault && inputHash === DEFAULT_PASSWORD_HASH) {
          if (this.isDefaultPasswordExpired(activeProfile)) {
            return {
              success: false,
              locked: false,
              isExpiredDefault: true,
              message: '⛔ 系統安全政策：初始預設密碼 1234 已超過一週（7天）寬限期並正式停用！為保障課堂安全，請點選下方「忘記密碼？」查看重設方式（Firebase 控制台自救）。'
            };
          }
          this.clearLockout();
          this.currentVerifiedTeacher = activeProfile;
          if (!activeProfile.defaultPasswordCreatedAt) {
            activeProfile.defaultPasswordCreatedAt = Date.now();
            this.saveTeacherProfile(activeProfile.teacherId, activeProfile).catch(() => {});
          }
          const remDays = this.getDefaultPasswordRemainingDays(activeProfile);
          return {
            success: true,
            teacher: activeProfile,
            isDefault: true,
            remainingDays: remDays,
            message: `密碼正確！（目前使用初始預設密碼 1234，一週寬限期尚餘 ${remDays} 天，請及早更換）`
          };
        }
      }

      // 4. 密碼錯誤，記錄失敗嘗試
      const record = this.recordFailedAttempt();
      if (record.isLocked) {
        return {
          success: false,
          locked: true,
          remainingSeconds: record.remainingSeconds,
          message: `密碼錯誤次數達 ${MAX_FAILED_ATTEMPTS} 次！帳號已被安全鎖定，請於 3 分鐘後再試，或點選「忘記密碼？」查看自救方式。`
        };
      }

      return {
        success: false,
        locked: false,
        remainingAttempts: record.remainingAttempts,
        message: `密碼不正確！還剩 ${record.remainingAttempts} 次輸入機會。`
      };
    }

    async verifyWithDatabase(password) {
      const result = await this.dbAuth.login(password);
      if (result.status === 'ok') {
        this.clearLockout();
        this.currentVerifiedTeacher = result.teacher;
        // 尚未綁定老師的班級，自動綁定為登入的老師
        const classCode = window.currentClassCode;
        if (classCode && !(await this.getCurrentClassOwnerTeacherId())) {
          window.rawRef(`registered_classes/${classCode}/ownerTeacherId`).set(result.teacher.teacherId).catch(() => {});
        }
        return { success: true, teacher: result.teacher, isDefault: false, message: '管理員密碼驗證成功！' };
      }
      if (result.status === 'setup') {
        if (password === '1234') return { success: false, needsSetup: true, message: '請先設定您的老師密碼。' };
        return { success: false, message: '這個白板還沒有設定老師密碼，請輸入初始密碼 1234 開始設定。' };
      }
      const record = this.recordFailedAttempt();
      return {
        success: false,
        locked: record.isLocked,
        remainingSeconds: record.remainingSeconds,
        remainingAttempts: record.remainingAttempts,
        message: record.isLocked
          ? `密碼錯誤次數達 ${MAX_FAILED_ATTEMPTS} 次！請於 3 分鐘後再試，或點選「忘記密碼？」查看密碼提示。`
          : `密碼不正確！還剩 ${record.remainingAttempts} 次輸入機會。`
      };
    }

    /**
     * 取得雲端所有可供跨裝置選擇救援的教師與班級清單
     */
    async getAvailableTeachersForRecovery() {
      const list = [];
      const seenIds = new Set();
      const classMapByTeacher = {};

      try {
        if (window.firebase && typeof window.rawRef === 'function') {
          const [classesSnap, teachersSnap] = await Promise.all([
            window.rawRef('registered_classes').once('value').catch(() => null),
            window.rawRef('teachers').once('value').catch(() => null)
          ]);

          if (classesSnap && classesSnap.exists() && classesSnap.val()) {
            const clsObj = classesSnap.val();
            for (const code in clsObj) {
              const c = clsObj[code];
              if (c && c.ownerTeacherId) {
                if (!classMapByTeacher[c.ownerTeacherId]) classMapByTeacher[c.ownerTeacherId] = [];
                classMapByTeacher[c.ownerTeacherId].push(code);
              }
            }
          }

          if (teachersSnap && teachersSnap.exists() && teachersSnap.val()) {
            const tObj = teachersSnap.val();
            for (const tid in tObj) {
              const t = tObj[tid];
              if (!t || !t.teacherId) continue;
              const isConfigured = this.isCustomPasswordProfile(t) ||
                Boolean(t.passwordHint) ||
                Boolean(classMapByTeacher[t.teacherId] && classMapByTeacher[t.teacherId].length > 0);
              if (isConfigured || tid === this.getActiveTeacherId()) {
                seenIds.add(t.teacherId);
                list.push({
                  teacherId: t.teacherId,
                  name: t.name || '授課老師',
                  classes: classMapByTeacher[t.teacherId] || [],
                  hasHint: Boolean(t.passwordHint),
                  isCustomPassword: this.isCustomPasswordProfile(t)
                });
              }
            }
          }
        }
      } catch (e) {
        console.warn('讀取跨裝置教師救援清單失敗:', e);
      }

      const activeId = this.getActiveTeacherId();
      if (!seenIds.has(activeId)) {
        const localProfile = await this.getTeacherProfile(activeId);
        list.unshift({
          teacherId: localProfile.teacherId,
          name: localProfile.name || '授課老師 (本機)',
          classes: classMapByTeacher[localProfile.teacherId] || [],
          hasHint: Boolean(localProfile.passwordHint),
          isCustomPassword: this.isCustomPasswordProfile(localProfile)
        });
      }

      // 優先排序：已設定專屬密碼或密碼提示的教師排在前面
      list.sort((a, b) => {
        const scoreA = (a.isCustomPassword ? 4 : 0) + (a.hasHint ? 2 : 0) + (a.classes.length > 0 ? 1 : 0);
        const scoreB = (b.isCustomPassword ? 4 : 0) + (b.hasHint ? 2 : 0) + (b.classes.length > 0 ? 1 : 0);
        return scoreB - scoreA;
      });

      return list;
    }

    /**
     * 取得重設/自救所需的教師資訊 (不回傳 Hash)
     */
    async getRecoveryContext(overrideTeacherId = null) {
      const classCode = window.currentClassCode;
      let teacherId = overrideTeacherId;
      if (!teacherId && classCode) {
        teacherId = await this.getCurrentClassOwnerTeacherId();
      }
      if (!teacherId) {
        teacherId = this.getActiveTeacherId();
      }
      let profile = await this.getTeacherProfile(teacherId);

      // 若在公共課堂且本機為全新的未設定預設帳號（例如換教室電腦／無痕視窗），自動優先帶入雲端已設定專屬密碼的教師帳號
      if (!overrideTeacherId && !classCode) {
        const isUnconfiguredLocal = !this.isCustomPasswordProfile(profile) &&
          !profile.passwordHint;
        if (isUnconfiguredLocal) {
          const available = await this.getAvailableTeachersForRecovery();
          const configuredCandidate = available.find(item => item.isCustomPassword || item.hasHint);
          if (configuredCandidate) {
            teacherId = configuredCandidate.teacherId;
            profile = await this.getTeacherProfile(teacherId);
          }
        }
      }

      return {
        teacherId: profile.teacherId,
        name: profile.name || '授課老師',
        classCode: classCode || '公共課堂',
        hasHint: !!profile.passwordHint,
        passwordHint: profile.passwordHint || '未設定密碼提示'
      };
    }

    // ==========================================
    // UI 互動串接與即時渲染
    // ==========================================

    /**
     * 開啟管理員密碼輸入彈窗時更新 UI
     */
    async updatePasswordModalUI() {
      const modal = document.getElementById('adminPasswordModal');
      if (!modal) return;

      const lockout = this.getLockoutStatus();
      const warningBox = document.getElementById('adminPasswordLockoutWarning');
      const submitBtn = document.getElementById('btnSubmitAdminPassword');
      const input = document.getElementById('adminPasswordInput');
      const subInfo = document.getElementById('adminPasswordSubInfo');

      // 班級與老師資訊 + 是否已設定專屬密碼偵測
      if (subInfo) {
        const classCode = window.currentClassCode;
        let infoText = '';
        let hasCustomPassword = false;
        let ownerId = null;

        if (classCode) {
          ownerId = await this.getCurrentClassOwnerTeacherId();
          let teacherName = '授課老師';
          if (ownerId) {
            const p = await this.getTeacherProfile(ownerId);
            if (p) {
              if (p.name) teacherName = p.name;
              hasCustomPassword = this.isCustomPasswordProfile(p);
            }
          }
          infoText = `🏫 當前班級：<strong>【${classCode}】</strong> (管理老師: ${teacherName})`;
        } else {
          const activeId = this.getActiveTeacherId();
          const activeProfile = await this.getTeacherProfile(activeId);
          let activeName = (activeProfile && activeProfile.name) || window.boardStorage.local.getItem(STORAGE_KEYS.ACTIVE_TEACHER_NAME) || '授課老師';
          hasCustomPassword = this.isCustomPasswordProfile(activeProfile);

          if (!hasCustomPassword) {
            const available = await this.getAvailableTeachersForRecovery();
            const customTeacher = available.find(t => t.isCustomPassword);
            if (customTeacher) {
              hasCustomPassword = true;
              activeName = customTeacher.name || activeName;
            }
          }
          infoText = `🌐 公共課堂 (目前老師: <strong>${activeName}</strong>)`;
        }

        let statusBadge = '';
        const targetProfile = hasCustomPassword ? null : (ownerId ? await this.getTeacherProfile(ownerId) : await this.getTeacherProfile(this.getActiveTeacherId()));
        if (hasCustomPassword) {
          statusBadge = `<div style="margin-top: 6px; font-size: 11px; color: #16a34a; background: rgba(52,199,89,0.1); border: 1px solid rgba(52,199,89,0.35); padding: 3px 8px; border-radius: 6px; display: inline-block; font-weight: bold;">🛡️ 已啟用教師專屬安全密碼保護</div>`;
        } else if (this.isDefaultPasswordExpired(targetProfile)) {
          statusBadge = `<div style="margin-top: 6px; font-size: 11px; color: #dc2626; background: rgba(255,59,48,0.08); border: 1px solid rgba(255,59,48,0.25); padding: 3px 8px; border-radius: 6px; display: inline-block; font-weight: bold;">⛔ 初始預設密碼 1234 已超過 7 天寬限期，已停用</div>`;
        } else {
          const remDays = this.getDefaultPasswordRemainingDays(targetProfile);
          statusBadge = `<div style="margin-top: 6px; font-size: 11px; color: #d97706; background: rgba(255,149,0,0.1); border: 1px solid rgba(255,149,0,0.3); padding: 3px 8px; border-radius: 6px; display: inline-block; font-weight: bold;">⏳ 初始預設密碼 1234 寬限期剩餘 ${remDays} 天，請儘速設定專屬密碼</div>`;
        }

        subInfo.innerHTML = `${infoText}<br>${statusBadge}`;
      }

      if (lockout.isLocked) {
        if (warningBox) {
          warningBox.style.display = 'block';
          warningBox.innerHTML = `⚠️ 連續錯誤次數過多，安全鎖定中！<br>請等待 <strong id="lockoutCountdownText" style="color: #ff3b30; font-size: 16px;">${lockout.remainingSeconds}</strong> 秒後再試。`;
        }
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.style.opacity = '0.5';
          submitBtn.style.cursor = 'not-allowed';
        }
        if (input) input.disabled = true;

        this._startLockoutCountdown(lockout.remainingSeconds);
      } else {
        if (warningBox) warningBox.style.display = 'none';
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.style.opacity = '1';
          submitBtn.style.cursor = 'pointer';
        }
        if (input) {
          input.disabled = false;
          input.focus();
        }
        if (this.lockoutTimer) {
          clearInterval(this.lockoutTimer);
          this.lockoutTimer = null;
        }
      }
    }

    /**
     * 取得當前班級或本機老師的專屬密碼設定狀態 (供頂部橫幅或 UI 即時偵測)
     */
    async getTeacherSecurityStatus() {
      const classCode = window.currentClassCode;
      let hasCustomPassword = false;
      let targetProfile = null;
      let ownerId = null;

      if (classCode) {
        ownerId = await this.getCurrentClassOwnerTeacherId();
        if (ownerId) {
          targetProfile = await this.getTeacherProfile(ownerId);
          if (targetProfile) {
            hasCustomPassword = this.isCustomPasswordProfile(targetProfile);
          }
        }
      }

      if (!hasCustomPassword) {
        const activeId = this.getActiveTeacherId();
        const activeProfile = await this.getTeacherProfile(activeId);
        if (this.isCustomPasswordProfile(activeProfile)) {
          hasCustomPassword = true;
          targetProfile = activeProfile;
        } else {
          const available = await this.getAvailableTeachersForRecovery();
          const customTeacher = available.find(t => t.isCustomPassword);
          if (customTeacher) {
            hasCustomPassword = true;
            targetProfile = customTeacher;
          } else {
            targetProfile = targetProfile || activeProfile;
          }
        }
      }

      return {
        hasCustomPassword,
        targetProfile,
        isExpired: this.isDefaultPasswordExpired(targetProfile),
        remainingDays: this.getDefaultPasswordRemainingDays(targetProfile),
        expiryTimestamp: this.getDefaultPasswordExpiryTimestamp(targetProfile)
      };
    }

    _startLockoutCountdown(seconds) {
      if (this.lockoutTimer) clearInterval(this.lockoutTimer);
      let rem = seconds;
      this.lockoutTimer = setInterval(() => {
        rem--;
        const el = document.getElementById('lockoutCountdownText');
        if (el) el.textContent = rem;
        if (rem <= 0) {
          clearInterval(this.lockoutTimer);
          this.lockoutTimer = null;
          this.clearLockout();
          this.updatePasswordModalUI();
        }
      }, 1000);
    }

    /**
     * 顯示／清除忘記密碼彈窗內的單一內嵌紅字錯誤提示（搭配微幅搖晃動畫，免跳第二層彈窗）
     */
    showRecoveryError(message, focusInputEl = null) {
      const errBox = document.getElementById('recoveryErrorMsg');
      if (errBox) {
        errBox.style.display = 'block';
        errBox.innerHTML = `⚠️ ${message}`;
        errBox.classList.remove('admin-input-shake');
        void errBox.offsetWidth;
        errBox.classList.add('admin-input-shake');
        errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (focusInputEl) {
        focusInputEl.classList.remove('admin-input-shake');
        void focusInputEl.offsetWidth;
        focusInputEl.classList.add('admin-input-shake');
        focusInputEl.focus();
      }
    }

    clearRecoveryError() {
      const errBox = document.getElementById('recoveryErrorMsg');
      if (errBox) {
        errBox.style.display = 'none';
        errBox.classList.remove('admin-input-shake');
      }
    }

    /**
     * 將指定教師的救援資訊渲染至忘記密碼彈窗
     */
    _applyRecoveryContextToUI(info) {
      const modal = document.getElementById('adminPasswordRecoveryModal');
      if (!modal || !info) return;

      const teacherNameSpan = document.getElementById('recoveryTeacherName');
      if (teacherNameSpan) teacherNameSpan.textContent = `${info.name} (${info.classCode})`;

      const hintText = document.getElementById('recoveryPasswordHintText');
      if (hintText) {
        hintText.textContent = info.passwordHint || '（此教師帳號尚未填寫密碼提示）';
      }

      modal.setAttribute('data-target-teacher-id', info.teacherId);
    }

    /**
     * 當老師在公共課堂/跨電腦下拉選單切換救援對象時觸發
     */
    async onRecoveryTeacherSelectChange(selectedTeacherId) {
      if (!selectedTeacherId) return;
      this.clearRecoveryError();
      const info = await this.getRecoveryContext(selectedTeacherId);
      this._applyRecoveryContextToUI(info);
    }

    /**
     * 開啟忘記密碼救援彈窗
     */
    async openRecoveryModal() {
      // 1. 先關閉或隱藏管理員密碼登入視窗，防止畫面重疊遮擋
      if (window.app && typeof window.app.closeAdminPasswordModal === 'function') {
        window.app.closeAdminPasswordModal(true);
      } else {
        const loginModal = document.getElementById('adminPasswordModal');
        if (loginModal) {
          loginModal.style.display = 'none';
          loginModal.classList.remove('active');
        }
      }

      const modal = document.getElementById('adminPasswordRecoveryModal');
      if (!modal) return;

      modal.style.display = 'flex';
      modal.classList.add('active');
      modal.style.zIndex = '3600';

      this.clearRecoveryError();

      const [info, availableTeachers] = await Promise.all([
        this.getRecoveryContext(),
        this.getAvailableTeachersForRecovery()
      ]);

      this._applyRecoveryContextToUI(info);
      await this.showDatabaseCheckNotes(modal);

      // 若在公共課堂或雲端有多位教師帳號，顯示跨電腦教師選擇器，方便換電腦／無痕視窗時查看正確帳號的密碼提示
      const selectorWrapper = document.getElementById('recoveryTeacherSelectorWrapper');
      const selectEl = document.getElementById('recoveryTeacherSelect');
      if (selectorWrapper && selectEl) {
        if (!window.currentClassCode && availableTeachers.length > 0) {
          selectorWrapper.style.display = 'block';
          selectEl.innerHTML = availableTeachers.map(t => {
            const classLabel = t.classes && t.classes.length > 0 ? ` [班級: ${t.classes.join(', ')}]` : '';
            const qBadge = t.hasHint ? ' ✓已設密碼提示' : '';
            const selectedAttr = t.teacherId === info.teacherId ? 'selected' : '';
            return `<option value="${t.teacherId}" ${selectedAttr}>👨‍🏫 ${t.name}${classLabel}${qBadge}</option>`;
          }).join('');
        } else {
          selectorWrapper.style.display = 'none';
        }
      }
    }

    closeRecoveryModal(skipReopenLogin = false) {
      const modal = document.getElementById('adminPasswordRecoveryModal');
      if (modal) {
        modal.style.display = 'none';
        modal.classList.remove('active');
      }
      this.clearRecoveryError();

      // 若未成功登入管理員，且使用者關閉了救援彈窗，自動重新開啟管理員密碼登入視窗
      if (!skipReopenLogin && (!window.app || !window.app.isAdmin)) {
        if (window.app && typeof window.app.openAdminPasswordModal === 'function') {
          window.app.openAdminPasswordModal();
        }
      }
    }

    /**
     * 預覽/隱藏教師系統代碼 (唯讀識別碼)
     * 按住眼睛圖示顯示，放開後隱藏
     * @param {boolean} show - 是否顯示明文
     */
    peekTeacherId(show) {
      const idInput = document.getElementById('secTeacherIdDisplay');
      if (!idInput) return;
      if (show) {
        idInput.type = 'text';
        idInput.style.letterSpacing = 'normal';
      } else {
        idInput.type = 'password';
        idInput.style.letterSpacing = '2px';
      }
    }

    /**
     * 渲染後台「教師身分與密碼安全設定」管理面板
     */
    async renderSecurityPanel() {
      const teacherId = this.getActiveTeacherId();
      const profile = await this.getTeacherProfile(teacherId);

      const nameInput = document.getElementById('secTeacherNameInput');
      const idInput = document.getElementById('secTeacherIdDisplay');
      const statusBadge = document.getElementById('secPasswordStatusBadge');
      const hintInput = document.getElementById('secPasswordHintInput');
      const boundClassInfo = document.getElementById('secBoundClassesInfo');

      if (nameInput) nameInput.value = profile.name || '授課老師';
      if (idInput) idInput.value = profile.teacherId || teacherId;
      if (hintInput) hintInput.value = profile.passwordHint || '';

      const isDefault = !this.isCustomPasswordProfile(profile);
      if (statusBadge) {
        if (isDefault) {
          if (this.isDefaultPasswordExpired(profile)) {
            statusBadge.innerHTML = `<span style="background: rgba(255, 59, 48, 0.15); color: #dc2626; padding: 4px 10px; border-radius: 8px; font-weight: bold; border: 1px solid rgba(255, 59, 48, 0.4); display: inline-flex; align-items: center; gap: 4px;">⛔ 初始預設密碼 1234 已超過 7 天寬限期 — 必須設定專屬密碼！</span>`;
          } else {
            const remDays = this.getDefaultPasswordRemainingDays(profile);
            statusBadge.innerHTML = `<span style="background: rgba(255, 149, 0, 0.15); color: #d97706; padding: 4px 10px; border-radius: 8px; font-weight: bold; border: 1px solid rgba(255, 149, 0, 0.4); display: inline-flex; align-items: center; gap: 4px;">⚠️ 目前使用初始預設密碼 1234 — 寬限期剩餘 ${remDays} 天，請儘速修改！</span>`;
          }
        } else {
          statusBadge.innerHTML = `<span style="background: rgba(52, 199, 89, 0.15); color: #16a34a; padding: 4px 10px; border-radius: 8px; font-weight: bold; border: 1px solid rgba(52, 199, 89, 0.4); display: inline-flex; align-items: center; gap: 4px;">🛡️ 已啟用專屬安全密碼 (SHA-256 加密守護中)</span>`;
        }
      }

      // 查詢該老師名下所擁有的班級代碼
      if (boundClassInfo) {
        try {
          if (window.firebase && typeof window.rawRef === 'function') {
            const snap = await window.rawRef('registered_classes').once('value');
            const classes = [];
            if (snap.exists() && snap.val()) {
              const all = snap.val();
              for (const code in all) {
                if (all[code] && (all[code].ownerTeacherId === teacherId || (!all[code].ownerTeacherId && isDefault))) {
                  classes.push(code);
                }
              }
            }
            if (classes.length > 0) {
              boundClassInfo.innerHTML = classes.map(c => `<span style="background: rgba(0, 122, 255, 0.1); color: var(--accent-color); padding: 3px 8px; border-radius: 6px; font-size: 13px; font-weight: bold;">🏫 ${c}</span>`).join(' ');
            } else {
              boundClassInfo.textContent = '尚未開立專屬班級（開課時將自動套用此密碼）';
            }
          }
        } catch (e) {
          boundClassInfo.textContent = '無法讀取班級資訊';
        }
      }
      await this.showDatabaseCheckNotes(document.getElementById('adminSecuritySection'));
      await this.renderRulesUpgrade();
    }

    /**
     * 依資料庫目前的規則顯示對應的說明：data-db-check="on" 為新版規則，"off" 為舊規則與簡易模式
     */
    async showDatabaseCheckNotes(root) {
      const active = await this.usesDatabaseCheck().catch(() => false);
      root?.querySelectorAll('[data-db-check]').forEach(el => { el.hidden = (el.dataset.dbCheck === 'on') !== active; });
    }

    /**
     * 安全模式的白板才提供「更新資料庫規則」，開啟這個頁面時才載入程式
     */
    async renderRulesUpgrade() {
      const host = document.getElementById('rulesUpgradePanel');
      const available = window.app?.isAdmin && window.boardTarget?.mode === 'secure' && window.BoardConnection?.usesNewRules();
      if (!host) return;
      host.hidden = !available;
      if (!available) return;
      if (!window.rulesUpgrade) {
        await new Promise((resolve, reject) => {
          const script = Object.assign(document.createElement('script'), { src: host.dataset.src, onload: resolve, onerror: reject });
          document.head.appendChild(script);
        }).catch(() => { host.textContent = '無法載入更新規則的功能，請重新整理頁面。'; });
      }
      await window.rulesUpgrade?.render(host);
    }

    /**
     * 儲存後台安全設定面板所輸入的內容
     */
    async saveSecurityPanelSettings() {
      const teacherId = this.getActiveTeacherId();
      const nameInput = document.getElementById('secTeacherNameInput');
      const newPwd1 = document.getElementById('secNewPasswordInput');
      const newPwd2 = document.getElementById('secNewPasswordConfirmInput');
      const hintInput = document.getElementById('secPasswordHintInput');

      const name = nameInput ? nameInput.value.trim() : '授課老師';
      const p1 = newPwd1 ? newPwd1.value : '';
      const p2 = newPwd2 ? newPwd2.value : '';
      const hint = hintInput ? hintInput.value.trim() : '';

      const updateData = {
        name: name || '授課老師',
        passwordHint: hint
      };

      // 檢查密碼更新
      if (p1 || p2) {
        if (this.isPasswordTooShort(p1)) {
          window.app.showNotification('密碼過短', `新密碼長度至少需 ${MIN_PASSWORD_LENGTH} 碼！`);
          return;
        }
        if (p1 !== p2) {
          window.app.showNotification('密碼不相符', '兩次輸入的新密碼不一致，請重新檢查！');
          return;
        }
      }

      try {
        const databaseCheck = await this.usesDatabaseCheck();
        if (p1 && databaseCheck) await this.dbAuth.changePassword(p1);
        else if (p1) updateData.passwordHash = await this.createPasswordHash(p1);
        await this.saveTeacherProfile(teacherId, updateData);
        window.app.showNotification('💾 儲存成功', p1 && databaseCheck ? '新密碼已生效，其他曾登入的裝置需要用新密碼重新登入。' : '教師身分與管理員密碼設定已成功同步至雲端！');
        
        // 清空密碼欄位
        if (newPwd1) newPwd1.value = '';
        if (newPwd2) newPwd2.value = '';

        this.renderSecurityPanel();
      } catch (e) {
        window.app.showNotification('儲存失敗', e.message || '發生未知錯誤');
      }
    }

    /**
     * 重設為系統預設密碼 (自重設起重新給予 7 天寬限期)
     */
    async resetToDefaultPassword() {
      const teacherId = this.getActiveTeacherId();
      await this.saveTeacherProfile(teacherId, {
        passwordHash: DEFAULT_PASSWORD_HASH,
        passwordHint: '',
        defaultPasswordCreatedAt: Date.now()
      });
      window.app.showNotification('🔄 已重設為預設', '密碼已恢復為預設密碼 1234（寬限期 7 天）。請務必及時設定專屬安全密碼。');
      this.renderSecurityPanel();
    }
  }

  // 掛載至 window
  window.TeacherAuthManager = TeacherAuthManager;
  window.teacherAuthManager = new TeacherAuthManager();

})(window);
