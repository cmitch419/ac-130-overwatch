import { APP_VERSION, LEADERBOARD_CONFIG } from './constants.js';

const STORAGE_PERSONAL_KEY = 'ac130_personal_leaderboard_v1';
const STORAGE_CALLSIGN_KEY = 'ac130_callsign_v1';
const STORAGE_ONLINE_CFG_KEY = 'ac130_online_cfg_v1';
const STORAGE_AUTH_KEY = 'ac130_google_auth_session_v1';

/* =====================================================================
   8. PERSONAL & ONLINE (GOOGLE OAUTH + GOOGLE SHEETS) LEADERBOARD
   ===================================================================== */
export class LeaderboardManager {
  constructor() {
    this.personalEntries = this._loadPersonal();
    this.onlineEntries = [];
    this.onlineLoading = false;
    this.onlineError = '';
    this.lastOnlineFetch = 0;

    this.callsign = this._loadCallsign();
    this.config = this._loadConfig();
    this.user = this._loadAuthSession(); // { idToken, sub, name, picture, exp } | null
    this._gisLoading = null;
    this._gisInitializedClientId = '';
    this._onAuthChange = null;
  }

  _storageGet(key) {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  _storageSet(key, value) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      // Ignore quota/private-mode storage errors
    }
  }

  _storageRemove(key) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }

  _loadPersonal() {
    try {
      const raw = this._storageGet(STORAGE_PERSONAL_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _savePersonal() {
    this._storageSet(STORAGE_PERSONAL_KEY, JSON.stringify(this.personalEntries));
  }

  _loadCallsign() {
    const saved = this._storageGet(STORAGE_CALLSIGN_KEY);
    return (saved && saved.trim()) ? saved.trim().slice(0, 24) : 'SPECTRE 1-1';
  }

  setCallsign(name) {
    const clean = String(name || '').trim().slice(0, 24) || 'SPECTRE 1-1';
    this.callsign = clean;
    this._storageSet(STORAGE_CALLSIGN_KEY, clean);
    return clean;
  }

  _loadConfig() {
    let override = {};
    try {
      const raw = this._storageGet(STORAGE_ONLINE_CFG_KEY);
      if (raw) override = JSON.parse(raw) || {};
    } catch {
      override = {};
    }
    return {
      googleClientId: (LEADERBOARD_CONFIG.googleClientId || override.googleClientId || '').trim(),
      appsScriptUrl: (LEADERBOARD_CONFIG.appsScriptUrl || override.appsScriptUrl || '').trim()
    };
  }

  saveOnlineConfig(googleClientId, appsScriptUrl) {
    const cleanClient = String(googleClientId || '').trim();
    const cleanUrl = String(appsScriptUrl || '').trim();
    this._storageSet(
      STORAGE_ONLINE_CFG_KEY,
      JSON.stringify({ googleClientId: cleanClient, appsScriptUrl: cleanUrl })
    );
    this.config = {
      googleClientId: (LEADERBOARD_CONFIG.googleClientId || cleanClient).trim(),
      appsScriptUrl: (LEADERBOARD_CONFIG.appsScriptUrl || cleanUrl).trim()
    };
    this._gisInitializedClientId = '';
    this.onlineError = '';
  }

  isOnlineConfigured() {
    return Boolean(this.config.appsScriptUrl);
  }

  isGoogleAuthConfigured() {
    return Boolean(this.config.googleClientId);
  }

  isSignedIn() {
    if (!this.user || !this.user.idToken) return false;
    if (this.user.exp && Date.now() / 1000 >= this.user.exp - 30) {
      this.signOut();
      return false;
    }
    return true;
  }

  getActivePlayerName() {
    if (this.isSignedIn() && this.user.name) return this.user.name;
    return this.callsign;
  }

  _loadAuthSession() {
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(STORAGE_AUTH_KEY) : null;
      if (!raw) return null;
      const u = JSON.parse(raw);
      if (!u || !u.idToken || (u.exp && Date.now() / 1000 >= u.exp - 30)) return null;
      return u;
    } catch {
      return null;
    }
  }

  _saveAuthSession(user) {
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (user) sessionStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(user));
        else sessionStorage.removeItem(STORAGE_AUTH_KEY);
      }
    } catch {
      // Ignore
    }
  }

  static decodeJwtPayload(token) {
    try {
      const parts = String(token || '').split('.');
      if (parts.length < 2) return null;
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const jsonStr = typeof atob === 'function'
        ? decodeURIComponent(escape(atob(pad)))
        : Buffer.from(pad, 'base64').toString('utf8');
      return JSON.parse(jsonStr);
    } catch {
      return null;
    }
  }

  handleGoogleCredential(idToken) {
    const payload = LeaderboardManager.decodeJwtPayload(idToken);
    if (!payload || !payload.sub) return null;
    const emailHandle = payload.email ? String(payload.email).split('@')[0] : '';
    this.user = {
      idToken,
      sub: payload.sub,
      name: (payload.name || payload.given_name || emailHandle || 'PILOT').slice(0, 32),
      picture: payload.picture || '',
      exp: Number(payload.exp) || (Math.floor(Date.now() / 1000) + 3300)
    };
    this._saveAuthSession(this.user);
    if (typeof this._onAuthChange === 'function') this._onAuthChange(this.user);
    return this.user;
  }

  signOut() {
    this.user = null;
    this._saveAuthSession(null);
    if (typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.id) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch {
        // Ignore
      }
    }
    if (typeof this._onAuthChange === 'function') this._onAuthChange(null);
  }

  async renderGoogleSignInButton(containerEl, onAuthChange) {
    this._onAuthChange = onAuthChange;
    if (!containerEl) return;
    containerEl.innerHTML = '';

    if (!this.isGoogleAuthConfigured()) return;

    try {
      await this._ensureGisScript();
      if (!window.google || !window.google.accounts || !window.google.accounts.id) return;

      if (this._gisInitializedClientId !== this.config.googleClientId) {
        window.google.accounts.id.initialize({
          client_id: this.config.googleClientId,
          callback: (resp) => {
            if (resp && resp.credential) {
              this.handleGoogleCredential(resp.credential);
            }
          },
          auto_select: false
        });
        this._gisInitializedClientId = this.config.googleClientId;
      }

      window.google.accounts.id.renderButton(containerEl, {
        theme: 'filled_black',
        size: 'medium',
        shape: 'rectangular',
        text: 'signin_with',
        width: 220
      });
    } catch (err) {
      this.onlineError = `Google Sign-In failed to load: ${err.message || err}`;
    }
  }

  _ensureGisScript() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return Promise.reject(new Error('No browser DOM'));
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      return Promise.resolve();
    }
    if (this._gisLoading) return this._gisLoading;

    this._gisLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this._gisLoading = null;
        reject(new Error('Could not load Google Identity Services (check network/adblocker).'));
      };
      document.head.appendChild(script);
    });
    return this._gisLoading;
  }

  /* -------------------------------------------------------------------
     NORMALIZATION, VERSIONING & PERSONAL LEADERBOARD OPERATIONS
     ------------------------------------------------------------------- */
  normalizeEntry(raw) {
    const score = Math.max(0, Math.round(Number(raw.score) || 0));
    const timeSec = Math.max(0, Math.round(Number(raw.timeSec) || 0));
    const computedSpm = timeSec >= 5 ? Math.round(score / (timeSec / 60)) : score;
    const scorePerMin = raw.scorePerMin !== undefined && raw.scorePerMin !== null && raw.scorePerMin !== ''
      ? Math.max(0, Math.round(Number(raw.scorePerMin) || 0))
      : computedSpm;
    return {
      id: raw.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      player: String(raw.player || this.getActivePlayerName() || 'SPECTRE 1-1').trim().slice(0, 32),
      avatar: String(raw.avatar || (this.isSignedIn() ? this.user.picture : '') || ''),
      score,
      scorePerMin,
      timeSec,
      kills: Math.max(0, Math.round(Number(raw.kills) || 0)),
      vehKills: Math.max(0, Math.round(Number(raw.vehKills) || 0)),
      bestStreak: Math.max(0, Math.round(Number(raw.bestStreak) || 0)),
      bestLaunchM: Math.max(0, Number((Number(raw.bestLaunchM) || 0).toFixed(1))),
      runType: raw.runType === 'ENDLESS' ? 'ENDLESS' : 'REGULATION',
      mode: raw.mode === 'REALISTIC' ? 'REALISTIC' : (raw.mode === 'FPV_DRONE' ? 'FPV_DRONE' : 'ARCADE'),
      ao: String(raw.ao || 'SYNTHETIC VALLEY').toUpperCase().slice(0, 36),
      version: String(raw.version || APP_VERSION).trim().slice(0, 16),
      victory: Boolean(raw.victory),
      date: raw.date || new Date().toISOString()
    };
  }

  savePersonalScore(raw) {
    const entry = this.normalizeEntry(raw);
    this.personalEntries.push(entry);
    this.personalEntries.sort((a, b) => (b.score - a.score) || (b.kills - a.kills));
    if (this.personalEntries.length > 200) {
      this.personalEntries.length = 200;
    }
    this._savePersonal();
    const bucket = this.getPersonalScores({ version: entry.version, mode: entry.mode, runType: entry.runType });
    const rank = bucket.findIndex((e) => e.id === entry.id) + 1;
    return { saved: true, rank: rank || 1, entry };
  }

  clearPersonalScores(runType = null) {
    if (runType) {
      this.personalEntries = this.personalEntries.filter((e) => (e.runType || 'REGULATION') !== runType);
    } else {
      this.personalEntries = [];
    }
    this._savePersonal();
  }

  filterEntries(entries, { version = 'ALL', mode = 'ALL', runType = 'REGULATION', sortBy = 'score' } = {}) {
    return entries
      .filter((e) => {
        const eRunType = e.runType === 'ENDLESS' ? 'ENDLESS' : 'REGULATION';
        if (runType && runType !== 'ALL' && eRunType !== runType) return false;
        if (version !== 'ALL' && e.version !== version) return false;
        if (mode !== 'ALL' && e.mode !== mode) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'spm') {
          return (b.scorePerMin - a.scorePerMin) || (b.score - a.score);
        }
        return (b.score - a.score) || (b.kills - a.kills);
      });
  }

  getPersonalScores(filters = {}) {
    return this.filterEntries(this.personalEntries, filters);
  }

  getOnlineScores(filters = {}) {
    return this.filterEntries(this.onlineEntries, filters);
  }

  getKnownVersions(tab = 'personal') {
    const list = tab === 'online' ? this.onlineEntries : this.personalEntries;
    const set = new Set([APP_VERSION]);
    for (let i = 0; i < list.length; i++) {
      if (list[i].version) set.add(list[i].version);
    }
    return Array.from(set).sort((a, b) => {
      if (a === APP_VERSION) return -1;
      if (b === APP_VERSION) return 1;
      return b.localeCompare(a, undefined, { numeric: true });
    });
  }

  /* -------------------------------------------------------------------
     ONLINE LEADERBOARD API (GOOGLE APPS SCRIPT + GOOGLE SHEETS)
     ------------------------------------------------------------------- */
  async fetchOnlineScores(force = false) {
    if (!this.isOnlineConfigured()) {
      this.onlineEntries = [];
      this.onlineError = '';
      return { ok: false, configured: false, entries: [] };
    }

    if (!force && Date.now() - this.lastOnlineFetch < 4000 && this.onlineEntries.length > 0) {
      return { ok: true, configured: true, entries: this.onlineEntries };
    }

    this.onlineLoading = true;
    this.onlineError = '';
    try {
      const url = `${this.config.appsScriptUrl}${this.config.appsScriptUrl.includes('?') ? '&' : '?'}limit=150`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const resp = await fetch(url, { method: 'GET', signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (!json || !json.ok || !Array.isArray(json.entries)) {
        throw new Error((json && json.error) || 'Invalid leaderboard payload');
      }
      this.onlineEntries = json.entries.map((row) => this.normalizeEntry(row));
      this.lastOnlineFetch = Date.now();
      return { ok: true, configured: true, entries: this.onlineEntries };
    } catch (err) {
      this.onlineError = err.name === 'AbortError'
        ? 'Online leaderboard request timed out.'
        : (err.message || 'Failed to load online leaderboard');
      return { ok: false, configured: true, error: this.onlineError, entries: this.onlineEntries };
    } finally {
      this.onlineLoading = false;
    }
  }

  async submitOnlineScore(runData) {
    if (!this.isOnlineConfigured()) {
      return { ok: false, error: 'Online leaderboard URL is not configured yet.' };
    }
    if (!this.isSignedIn()) {
      return { ok: false, error: 'Please sign in with Google first to submit an online score.' };
    }

    const entry = this.normalizeEntry({
      ...runData,
      player: this.user.name,
      avatar: this.user.picture,
      version: APP_VERSION
    });

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 14000);
      // Use text/plain to avoid CORS OPTIONS preflight issues with Google Apps Script Web Apps
      const resp = await fetch(this.config.appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          idToken: this.user.idToken,
          runType: entry.runType,
          score: entry.score,
          scorePerMin: entry.scorePerMin,
          timeSec: entry.timeSec,
          kills: entry.kills,
          vehKills: entry.vehKills,
          bestStreak: entry.bestStreak,
          bestLaunchM: entry.bestLaunchM,
          mode: entry.mode,
          ao: entry.ao,
          version: entry.version,
          victory: entry.victory
        }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (!json || !json.ok) {
        throw new Error((json && json.error) || 'Submission rejected');
      }
      await this.fetchOnlineScores(true);
      return { ok: true, rank: json.rank || null, entry };
    } catch (err) {
      const msg = err.name === 'AbortError'
        ? 'Submission timed out.'
        : (err.message || 'Online submission failed');
      return { ok: false, error: msg };
    }
  }
}
