/**
 * AC-130H Spectre FLIR Overwatch — Free Online Leaderboard Backend
 * Google Sheets + Google Apps Script + Google OAuth ID Token Verification ($0)
 *
 * Setup:
 * 1. Create a Google Sheet and open Extensions -> Apps Script.
 * 2. Paste this entire file into Code.gs.
 * 3. Paste your Google Cloud OAuth Web Client ID into GOOGLE_CLIENT_ID below.
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Copy the Web App URL (.../exec) and Client ID into src/constants.js (LEADERBOARD_CONFIG).
 */

const GOOGLE_CLIENT_ID = 'PASTE_YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com';
const SHEET_NAME = 'Scores';
const HEADERS = [
  'date', 'version', 'runType', 'mode', 'ao', 'sub', 'player', 'avatar',
  'score', 'scorePerMin', 'timeSec', 'kills', 'vehKills', 'bestStreak', 'bestLaunchM', 'victory'
];

function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string') return null;
  const resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (resp.getResponseCode() !== 200) return null;
  const info = JSON.parse(resp.getContentText());
  if (!info || !info.sub) return null;
  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID.indexOf('PASTE_YOUR_') === -1 && info.aud !== GOOGLE_CLIENT_ID) {
    return null;
  }
  const emailHandle = info.email ? String(info.email).split('@')[0] : '';
  return {
    sub: String(info.sub),
    name: String(info.name || info.given_name || emailHandle || 'PILOT').slice(0, 32),
    picture: String(info.picture || '')
  };
}

function readAllEntries_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  const rows = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  return rows.map(function (r) {
    return {
      date: String(r[0] || ''),
      version: String(r[1] || '0.5.0'),
      runType: String(r[2] || 'REGULATION') === 'ENDLESS' ? 'ENDLESS' : 'REGULATION',
      mode: String(r[3] || 'ARCADE'),
      ao: String(r[4] || 'SYNTHETIC VALLEY'),
      player: String(r[6] || 'PILOT'),
      avatar: String(r[7] || ''),
      score: Number(r[8]) || 0,
      scorePerMin: Number(r[9]) || 0,
      timeSec: Number(r[10]) || 0,
      kills: Number(r[11]) || 0,
      vehKills: Number(r[12]) || 0,
      bestStreak: Number(r[13]) || 0,
      bestLaunchM: Number(r[14]) || 0,
      victory: Boolean(r[15])
    };
  });
}

function doGet(e) {
  try {
    const sheet = getOrCreateSheet_();
    const params = (e && e.parameter) || {};
    const limit = Math.min(250, Math.max(10, Number(params.limit) || 150));
    const version = params.version || 'ALL';
    const runType = params.runType || 'ALL';
    const mode = params.mode || 'ALL';

    let entries = readAllEntries_(sheet);
    if (version !== 'ALL') {
      entries = entries.filter(function (x) { return x.version === version; });
    }
    if (runType !== 'ALL') {
      entries = entries.filter(function (x) { return x.runType === runType; });
    }
    if (mode !== 'ALL') {
      entries = entries.filter(function (x) { return x.mode === mode; });
    }

    entries.sort(function (a, b) {
      return (b.score - a.score) || (b.kills - a.kills);
    });

    return jsonOut_({
      ok: true,
      count: entries.length,
      entries: entries.slice(0, limit)
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const user = verifyGoogleIdToken_(body.idToken);
    if (!user) {
      return jsonOut_({ ok: false, error: 'Invalid or expired Google OAuth sign-in token.' });
    }

    const score = Math.max(0, Math.min(50000000, Math.round(Number(body.score) || 0)));
    const timeSec = Math.max(0, Math.min(86400, Math.round(Number(body.timeSec) || 0)));
    const scorePerMin = timeSec >= 5 ? Math.round(score / (timeSec / 60)) : score;
    const kills = Math.max(0, Math.min(50000, Math.round(Number(body.kills) || 0)));
    const vehKills = Math.max(0, Math.min(10000, Math.round(Number(body.vehKills) || 0)));
    const bestStreak = Math.max(0, Math.min(50000, Math.round(Number(body.bestStreak) || 0)));
    const bestLaunchM = Math.max(0, Math.min(2000, Number((Number(body.bestLaunchM) || 0).toFixed(1))));
    const runType = body.runType === 'ENDLESS' ? 'ENDLESS' : 'REGULATION';
    const mode = body.mode === 'REALISTIC' ? 'REALISTIC' : 'ARCADE';
    const ao = String(body.ao || 'SYNTHETIC VALLEY').toUpperCase().slice(0, 36);
    const version = String(body.version || '0.5.0').trim().slice(0, 16);
    const victory = Boolean(body.victory);
    const nowIso = new Date().toISOString();

    const sheet = getOrCreateSheet_();
    sheet.appendRow([
      nowIso, version, runType, mode, ao, user.sub, user.name, user.picture,
      score, scorePerMin, timeSec, kills, vehKills, bestStreak, bestLaunchM, victory
    ]);

    // Compute rank within the same release version, board (REGULATION/ENDLESS) & mode
    const sameBucket = readAllEntries_(sheet)
      .filter(function (x) { return x.version === version && x.runType === runType && x.mode === mode; })
      .sort(function (a, b) { return (b.score - a.score) || (b.kills - a.kills); });

    let rank = 1;
    for (let i = 0; i < sameBucket.length; i++) {
      if (sameBucket[i].score > score) rank++;
    }

    return jsonOut_({ ok: true, rank: rank, player: user.name, version: version });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
