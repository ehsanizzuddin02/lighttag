/**
 * Light Tag - Google Sheet database
 * Paste this whole file into Extensions > Apps Script of your Google Sheet,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */
const PLAYERS = 'Players';
const LOGINS = 'Logins';
const P_COLS = ['uid','name','email','created','lastSeen','coins','xp','level','kills','wins','matches','minutesPlayed','weapons','grenades','lastDaily',
  'ip','city','region','country','isp','device','os','browser','screen','language','timezone','passHash','salt','token','rankPoints','extra','resetHash','resetExp','resetTries','resetSent'];
const L_COLS = ['time','action','uid','name','email','ip','city','region','country','isp','device','os','browser','screen','language','timezone','userAgent'];

function doGet() { return out_({ ok: true, msg: 'Light Tag database is running' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    setup_();
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = { register: register_, login: login_, session: session_, save: save_, board: board_, forgot: forgot_, reset: reset_, changepw: changepw_ }[b.action];
    if (!fn) throw new Error('BAD_ACTION');
    return out_(Object.assign({ ok: true }, fn(b)));
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- actions ---------- */
function register_(b) {
  const name = clean_(String(b.name || '').trim().toUpperCase(), 10);
  const email = String(b.email || '').trim().toLowerCase();
  const pass = String(b.pass || '');
  if (!name || /^[=+\-@']/.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('BAD_INPUT');
  if (pass.length < 6) throw new Error('WEAK_PASSWORD');
  const t = table_(PLAYERS);
  if (find_(t, 'email', email)) throw new Error('EMAIL_TAKEN');
  const salt = Utilities.getUuid(), token = newToken_(), now = new Date();
  const p = { uid: Utilities.getUuid(), name: name, email: email, created: now, lastSeen: now, coins: 300, xp: 0, level: 1, kills: 0, wins: 0, matches: 0,
    minutesPlayed: 0, weapons: 'pistol', grenades: 'frag:1,flash:1,shield:1', lastDaily: '', passHash: hash_(salt, pass), salt: salt, token: token };
  Object.assign(p, infoCols_(b.info));
  t.sh.appendRow(P_COLS.map(function (c) { return p[c] == null ? '' : p[c]; }));
  log_('register', p, b.info);
  return { token: token, profile: profile_(p) };
}

function login_(b) {
  const t = table_(PLAYERS);
  const r = find_(t, 'email', String(b.email || '').trim().toLowerCase());
  if (!r || hash_(r.obj.salt, String(b.pass || '')) !== r.obj.passHash) throw new Error('BAD_LOGIN');
  const token = newToken_();
  update_(t, r.row, Object.assign({ token: token, lastSeen: new Date() }, infoCols_(b.info)));
  log_('login', r.obj, b.info);
  return { token: token, profile: profile_(r.obj) };
}

function session_(b) {
  const t = table_(PLAYERS);
  const r = b.token && find_(t, 'token', String(b.token));
  if (!r) throw new Error('BAD_TOKEN');
  update_(t, r.row, Object.assign({ lastSeen: new Date() }, infoCols_(b.info)));
  log_('open game', r.obj, b.info);
  return { profile: profile_(r.obj) };
}

function save_(b) {
  const t = table_(PLAYERS);
  const r = b.token && find_(t, 'token', String(b.token));
  if (!r) throw new Error('BAD_TOKEN');
  const d = b.data || {}, n = function (v) { v = Math.floor(Number(v)); return isFinite(v) && v >= 0 ? v : 0; };
  const owned = (Array.isArray(d.owned) ? d.owned : []).filter(function (g, i, all) { return /^[a-z0-9]{2,12}$/.test(String(g)) && all.indexOf(g) === i; }).slice(0, 40);
  const nd = d.nades || {};
  const xp = n(d.xp);
  update_(t, r.row, {
    coins: n(d.coins), xp: xp, level: Math.floor(Math.sqrt(xp / 150)) + 1, kills: n(d.kills), wins: n(d.wins), matches: n(d.matches),
    minutesPlayed: n(d.mins), weapons: (owned.length ? owned : ['pistol']).join(','),
    grenades: ['frag','flash','shield','heal','armor'].map(function (k) { return k + ':' + Math.min(5, n(nd[k])); }).join(','),
    rankPoints: n(d.rp), extra: extra_(d),
    lastDaily: clean_(d.lastDaily, 20), lastSeen: new Date()
  });
  return {};
}

/* ---------- forgot / change password ----------
 * forgot: emails a 6-digit code (valid 15 minutes). The old password keeps working until the code is used,
 * so nobody can lock a player out just by typing their email. Same answer whether or not the email exists.
 * reset: code + new password -> new password, every other phone is logged out, and the player is logged in.
 * changepw: logged-in player changes their own password (needs the current one).
 */
function forgot_(b) {
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('BAD_INPUT');
  const t = table_(PLAYERS), r = find_(t, 'email', email);
  if (!r) return { sent: true };
  const now = Date.now();
  if (r.obj.resetSent && now - Number(r.obj.resetSent) < 60000) return { sent: true };
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + now);
  let n = 0; for (let i = 0; i < 4; i++) n = n * 256 + ((digest[i] + 256) % 256);
  const code = String(100000 + (n % 900000));
  update_(t, r.row, { resetHash: hash_(r.obj.salt, 'reset:' + code), resetExp: now + 15 * 60000, resetTries: 0, resetSent: now });
  MailApp.sendEmail({
    to: email, name: 'Light Tag', subject: 'Your Light Tag reset code: ' + code,
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">' +
      '<p>Hi ' + String(r.obj.name) + ',</p><p>Use this code in Light Tag to set a new password:</p>' +
      '<p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:16px 0">' + code + '</p>' +
      '<p>The code works for 15 minutes. If you didn\'t ask for this, ignore this email; your password stays the same.</p><p>Light Tag</p></div>'
  });
  log_('forgot password', r.obj, b.info);
  return { sent: true };
}
function reset_(b) {
  const email = String(b.email || '').trim().toLowerCase(), code = String(b.code || '').replace(/\D/g, ''), pass = String(b.pass || '');
  if (pass.length < 6) throw new Error('WEAK_PASSWORD');
  const t = table_(PLAYERS), r = find_(t, 'email', email);
  if (!r || !r.obj.resetHash) throw new Error('BAD_CODE');
  if (Date.now() > Number(r.obj.resetExp) || Number(r.obj.resetTries) >= 5) { update_(t, r.row, { resetHash: '' }); throw new Error('CODE_EXPIRED'); }
  if (hash_(r.obj.salt, 'reset:' + code) !== r.obj.resetHash) { update_(t, r.row, { resetTries: Number(r.obj.resetTries || 0) + 1 }); throw new Error('BAD_CODE'); }
  const salt = Utilities.getUuid(), token = newToken_();
  update_(t, r.row, Object.assign({ salt: salt, passHash: hash_(salt, pass), token: token, resetHash: '', resetExp: '', resetTries: 0, lastSeen: new Date() }, infoCols_(b.info)));
  log_('reset password', r.obj, b.info);
  return { token: token, profile: profile_(r.obj) };
}
function changepw_(b) {
  const t = table_(PLAYERS), r = b.token && find_(t, 'token', String(b.token));
  if (!r) throw new Error('BAD_TOKEN');
  if (hash_(r.obj.salt, String(b.old || '')) !== r.obj.passHash) throw new Error('BAD_OLD');
  const pass = String(b.pass || ''); if (pass.length < 6) throw new Error('WEAK_PASSWORD');
  const salt = Utilities.getUuid(), token = newToken_();
  update_(t, r.row, { salt: salt, passHash: hash_(salt, pass), token: token });
  log_('change password', r.obj, b.info);
  return { token: token };
}

/* Run this once from the editor (pick it in the function menu, press Run) so Google lets the script send emails. */
function authorizeEmail() { MailApp.getRemainingDailyQuota(); Logger.log('Email allowed. Emails left today: ' + MailApp.getRemainingDailyQuota()); }

function board_() {
  const t = table_(PLAYERS);
  const list = t.rows.map(function (row) { return obj_(t.head, row); })
    .sort(function (a, b) { return (Number(b.xp) || 0) - (Number(a.xp) || 0); })
    .slice(0, 25)
    .map(function (p) { return { name: String(p.name), level: Number(p.level) || 1, kills: Number(p.kills) || 0, wins: Number(p.wins) || 0 }; });
  return { board: list };
}

/* ---------- helpers ---------- */
function setup_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  [[PLAYERS, P_COLS], [LOGINS, L_COLS]].forEach(function (x) {
    let sh = ss.getSheetByName(x[0]);
    if (!sh) sh = ss.insertSheet(x[0]);
    if (sh.getLastRow() === 0) {
      sh.appendRow(x[1]);
      sh.getRange(1, 1, 1, x[1].length).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else {
      // add any new columns from game updates to the end of the header row
      const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      x[1].forEach(function (c) { if (head.indexOf(c) < 0) { head.push(c); sh.getRange(1, head.length).setValue(c).setFontWeight('bold'); } });
    }
  });
}
function table_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  const v = sh.getDataRange().getValues();
  return { sh: sh, head: v[0], rows: v.slice(1) };
}
function obj_(head, row) { const o = {}; head.forEach(function (h, i) { o[h] = row[i]; }); return o; }
function find_(t, col, val) {
  const c = t.head.indexOf(col);
  if (c < 0 || !val) return null;
  for (let i = 0; i < t.rows.length; i++) if (String(t.rows[i][c]) === val) return { row: i + 2, obj: obj_(t.head, t.rows[i]) };
  return null;
}
function update_(t, rowNum, patch) {
  const cur = t.sh.getRange(rowNum, 1, 1, t.head.length).getValues()[0];
  t.head.forEach(function (h, i) { if (Object.prototype.hasOwnProperty.call(patch, h)) cur[i] = patch[h]; });
  t.sh.getRange(rowNum, 1, 1, t.head.length).setValues([cur]);
}
function profile_(p) {
  const nades = { frag: 0, flash: 0, shield: 0, heal: 0, armor: 0 };
  String(p.grenades || '').split(',').forEach(function (kv) { const a = kv.split(':'); if (a[0] in nades) nades[a[0]] = Number(a[1]) || 0; });
  return { name: String(p.name), fid: String(p.uid || '').replace(/-/g, '').slice(0, 8).toUpperCase(), coins: Number(p.coins) || 0, xp: Number(p.xp) || 0, kills: Number(p.kills) || 0, wins: Number(p.wins) || 0,
    matches: Number(p.matches) || 0, mins: Number(p.minutesPlayed) || 0, owned: String(p.weapons || 'pistol').split(',').filter(String),
    nades: nades, lastDaily: String(p.lastDaily || ''), extra: parseExtra_(p.extra, p.rankPoints) };
}
function infoCols_(i) {
  i = i || {};
  return { ip: clean_(i.ip, 60), city: clean_(i.city), region: clean_(i.region), country: clean_(i.country), isp: clean_(i.isp),
    device: clean_(i.model), os: clean_(i.os), browser: clean_(i.browser), screen: clean_(i.screen, 20), language: clean_(i.lang, 20), timezone: clean_(i.tz, 60) };
}
function log_(action, p, info) {
  const c = infoCols_(info), sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOGINS);
  const row = { time: new Date(), action: action, uid: p.uid, name: p.name, email: p.email, userAgent: clean_(info && info.ua, 300) };
  Object.assign(row, c);
  sh.appendRow(L_COLS.map(function (k) { return row[k] == null ? '' : row[k]; }));
}
// stops text that starts with = + - @ from running as a formula in Sheets/Excel
function clean_(s, max) {
  s = String(s == null ? '' : s).slice(0, max || 100);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function hash_(salt, pass) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pass)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function newToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
// skins, attachments, missions, achievements and stats, kept as one small JSON cell
function extra_(d) {
  const friends = (Array.isArray(d.friends) ? d.friends : []).filter(function (f) { return f && /^[A-Z0-9]{6,10}$/.test(String(f.fid)); })
    .slice(0, 50).map(function (f) { return { fid: String(f.fid), name: clean_(String(f.name || ''), 10) }; });
  const keep = { skins: d.skins, skin: d.skin, att: d.att, attOn: d.attOn, st: d.st, ach: d.ach, ms: d.ms, friends: friends };
  let j = JSON.stringify(keep);
  if (j.length > 20000) j = JSON.stringify({ skins: d.skins, skin: d.skin, att: d.att, attOn: d.attOn, friends: friends });
  return "'" + j;   // leading quote keeps Sheets from treating it as a formula
}
function parseExtra_(v, rp) {
  let o = {};
  try { o = JSON.parse(String(v || '{}').replace(/^'/, '')) || {}; } catch (e) { o = {}; }
  o.rp = Number(rp) || 0;
  return o;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/**
 * ADMIN: reset a player's password.
 * 1. Type the player's email and a new password below.
 * 2. Pick "adminResetPassword" in the function menu at the top and press Run.
 * 3. Tell the player their new password, then clear these two lines again.
 */
function adminResetPassword() {
  const EMAIL = '';
  const NEW_PASSWORD = '';
  if (!EMAIL || NEW_PASSWORD.length < 6) throw new Error('Fill in EMAIL and a NEW_PASSWORD of 6+ characters first.');
  setup_();
  const t = table_(PLAYERS), r = find_(t, 'email', EMAIL.trim().toLowerCase());
  if (!r) throw new Error('No player with that email.');
  const salt = Utilities.getUuid();
  update_(t, r.row, { salt: salt, passHash: hash_(salt, NEW_PASSWORD), token: '' });
  Logger.log('Password reset for ' + EMAIL);
}
