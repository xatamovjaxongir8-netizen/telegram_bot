// SHEYH MARKET — Telegram Mini App Logic
// Android ilovasining DailyReport, Employee, CloudSyncService va BackupManager sxemasi bilan 100% mos

const STORAGE_KEY = "sheyh_market_tma_state_v3";
const MARKET_ID = "sheyh_market_main";

const MONTH_NAMES_UZ = [
  "", "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
  "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"
];

const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

const state = {
  activeTab: "calculator",
  currentUser: null,
  marketSettings: {
    marketId: MARKET_ID,
    name: "SHEYH MARKET",
    address: "Bosh filial",
    phone: "+998 90 123 45 67",
    bossName: "Boshliq",
    cloudServerUrl: "",
    cloudApiKey: "",
    updatedAtTimestamp: 0
  },
  employees: [],
  reports: [],
  auditLogs: [],
  deletedReports: [],
  deletedEmployees: [],
  archiveSeededVersion: 0,
  syncStatus: "LOKAL",
  lastSyncError: null,
  // Calculator form state
  form: {
    editingRemoteId: null,
    shift: "ДЕН",
    date: todayUz(),
    employeeName: "",
    clickFormula: "",
    terminalFormula: "",
    cashAmount: "",
    salaryAmount: "",
    yesterdaySpentAmount: "",
    givenPulls: [],
    tempGivenName: "",
    tempGivenAmount: "",
    notes: ""
  },
  // History & analytics filters
  historyYear: "ALL",
  historyMonth: "ALL",
  historyShift: "ALL",
  historySearch: "",
  analyticsYear: "2026",
  analyticsMonth: "11",
  currentReceiptReport: null
};

// ---------------- UTILITIES ----------------

function todayUz() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

function nowTimeUz() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function uuid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id_" + Math.random().toString(36).slice(2) + "_" + Date.now();
}

function evaluateMath(expr) {
  const clean = String(expr || "").replace(/\s+/g, "").trim();
  if (!clean) return 0;
  return clean.split("+").reduce((sum, part) => {
    const n = parseFloat(part.replace(/,/g, ""));
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
}

function calculateTotalSales(click, terminal, cash, salary, givenTotal, yesterdaySpent) {
  return click + terminal + cash + salary + givenTotal - yesterdaySpent;
}

function parseGivenPulls(serialized) {
  if (!serialized || serialized === "[]") return [];
  return String(serialized)
    .split(";")
    .map((chunk) => {
      const idx = chunk.lastIndexOf(":");
      if (idx === -1) return null;
      const name = chunk.slice(0, idx).trim();
      const amount = parseFloat(chunk.slice(idx + 1)) || 0;
      return name ? { name, amount } : null;
    })
    .filter(Boolean);
}

function serializeGivenPulls(list) {
  if (!list || !list.length) return "[]";
  return list.map((g) => `${g.name}:${g.amount}`).join(";");
}

function formatAmount(num) {
  const n = Math.round(Number(num) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " so'm";
}

function formatShortMing(num) {
  const ming = (Number(num) || 0) / 1000;
  return Math.round(ming).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function dateSortKey(dateStr) {
  const parts = String(dateStr || "").trim().split(".");
  if (parts.length !== 3) return 0;
  return Number(parts[2]) * 10000 + Number(parts[1]) * 100 + Number(parts[0]);
}

function extractYearMonth(dateStr) {
  const parts = String(dateStr || "").trim().split(".");
  if (parts.length !== 3) return { year: 0, month: 0 };
  return { year: Number(parts[2]) || 0, month: Number(parts[1]) || 0 };
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2800);
}

function haptic(type = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred?.(type);
  } catch (_) {}
}

// ---------------- PBKDF2-HMAC-SHA256 (COMPATIBLE WITH ANDROID SecurityUtils.kt) ----------------

async function hashPasswordPbkdf2(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder().encode(password);
  const key = await crypto.subtle.importKey("raw", enc, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 10000, hash: "SHA-256" },
    key,
    256
  );
  const hashBytes = new Uint8Array(bits);
  const toB64 = (arr) => btoa(String.fromCharCode(...arr));
  return `${toB64(salt)}:${toB64(hashBytes)}`;
}

async function verifyPasswordPbkdf2(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  try {
    const [saltB64, expectedB64] = storedHash.split(":", 2);
    const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const salt = fromB64(saltB64);
    const expected = fromB64(expectedB64);
    const enc = new TextEncoder().encode(password);
    const key = await crypto.subtle.importKey("raw", enc, "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations: 10000, hash: "SHA-256" },
      key,
      256
    );
    const actual = new Uint8Array(bits);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch (_) {
    return false;
  }
}

// ---------------- PERSISTENCE & ARCHIVE SEEDING ----------------

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.marketSettings) state.marketSettings = { ...state.marketSettings, ...parsed.marketSettings };
      if (Array.isArray(parsed.employees)) state.employees = parsed.employees;
      if (Array.isArray(parsed.reports)) state.reports = parsed.reports;
      if (Array.isArray(parsed.auditLogs)) state.auditLogs = parsed.auditLogs;
      if (Array.isArray(parsed.deletedReports)) state.deletedReports = parsed.deletedReports;
      if (Array.isArray(parsed.deletedEmployees)) state.deletedEmployees = parsed.deletedEmployees;
      if (parsed.currentUser) state.currentUser = parsed.currentUser;
      state.archiveSeededVersion = parsed.archiveSeededVersion || 0;
    }
  } catch (e) {
    console.error("Local load error:", e);
  }

  // Seed or upgrade full Apr 2025 – Nov 2026 archive (v3 = 590 days / 1,179 shifts)
  if (state.archiveSeededVersion < 3 && window.SheyhArchive) {
    const archiveReports = window.SheyhArchive.buildArchiveReports(MARKET_ID);
    const byRemote = new Map(state.reports.map((r) => [r.remoteId, r]));
    const byImportKey = new Set(state.reports.map((r) => r.importSourceKey).filter(Boolean));
    const byDateShift = new Set(state.reports.map((r) => `${r.date}|${r.shift}`));
    for (const rep of archiveReports) {
      if (state.deletedReports.includes(rep.remoteId)) continue;
      if (byRemote.has(rep.remoteId) || byImportKey.has(rep.importSourceKey) || byDateShift.has(`${rep.date}|${rep.shift}`)) {
        continue;
      }
      state.reports.push(rep);
    }
    state.archiveSeededVersion = 3;
    saveLocalState();
  }
}

function saveLocalState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        marketSettings: state.marketSettings,
        employees: state.employees,
        reports: state.reports,
        auditLogs: state.auditLogs.slice(0, 500),
        deletedReports: state.deletedReports,
        deletedEmployees: state.deletedEmployees,
        currentUser: state.currentUser,
        archiveSeededVersion: state.archiveSeededVersion
      })
    );
  } catch (e) {
    console.error("Save error:", e);
  }
}

function appendAuditLog(action, targetType, targetId, details) {
  const actor = state.currentUser;
  state.auditLogs.unshift({
    remoteId: uuid(),
    marketId: MARKET_ID,
    action,
    actorUserId: actor ? actor.remoteId : "system",
    actorName: actor ? actor.name : "Tizim",
    targetType,
    targetId,
    details,
    timestamp: Date.now()
  });
  saveLocalState();
}

// ---------------- CLOUD SYNC (100% COMPATIBLE WITH Android CloudSyncService.kt) ----------------

function buildRemoteEndpoint() {
  const base = (state.marketSettings.cloudServerUrl || "").trim().replace(/\/+$/, "");
  if (!base.startsWith("http://") && !base.startsWith("https://")) return null;
  const isFirebase = base.includes("firebaseio.com") || base.includes("firebasedatabase.app");
  let path = isFirebase ? `${base}/markets/${MARKET_ID}.json` : `${base}/markets/${MARKET_ID}`;
  const key = (state.marketSettings.cloudApiKey || "").trim();
  if (key) {
    path += (path.includes("?") ? "&" : "?") + "auth=" + encodeURIComponent(key);
  }
  return { url: path, isFirebase, key };
}

function mergeRemotePayload(root) {
  if (!root || typeof root !== "object") return;
  const delRepSet = new Set(state.deletedReports);
  if (Array.isArray(root.deletedReports)) {
    root.deletedReports.forEach((id) => delRepSet.add(id));
  }
  state.deletedReports = Array.from(delRepSet);

  const delEmpSet = new Set(state.deletedEmployees);
  if (Array.isArray(root.deletedEmployees)) {
    root.deletedEmployees.forEach((id) => delEmpSet.add(id));
  }
  state.deletedEmployees = Array.from(delEmpSet);

  // Merge reports
  const remoteReports = Array.isArray(root.reports)
    ? root.reports
    : root.reports && typeof root.reports === "object"
    ? Object.values(root.reports)
    : [];
  const repMap = new Map();
  for (const r of state.reports) {
    if (!delRepSet.has(r.remoteId)) repMap.set(r.remoteId, r);
  }
  for (const r of remoteReports) {
    if (!r || !r.remoteId || delRepSet.has(r.remoteId)) continue;
    const prev = repMap.get(r.remoteId);
    if (!prev || (r.updatedAtTimestamp || 0) >= (prev.updatedAtTimestamp || 0)) {
      repMap.set(r.remoteId, r);
    }
  }
  state.reports = Array.from(repMap.values());

  // Merge employees
  const remoteEmps = Array.isArray(root.employees)
    ? root.employees
    : root.employees && typeof root.employees === "object"
    ? Object.values(root.employees)
    : [];
  const empMap = new Map();
  for (const e of state.employees) {
    if (!delEmpSet.has(e.remoteId)) empMap.set(e.remoteId, e);
  }
  for (const e of remoteEmps) {
    if (!e || !e.remoteId || delEmpSet.has(e.remoteId)) continue;
    const prev = empMap.get(e.remoteId);
    if (!prev || (e.updatedAtTimestamp || 0) >= (prev.updatedAtTimestamp || 0)) {
      empMap.set(e.remoteId, e);
    }
  }
  state.employees = Array.from(empMap.values());

  // Merge settings
  if (root.marketSettings && (root.marketSettings.updatedAtTimestamp || 0) > (state.marketSettings.updatedAtTimestamp || 0)) {
    state.marketSettings = { ...state.marketSettings, ...root.marketSettings };
  }

  // Merge audit logs
  const remoteLogs = Array.isArray(root.auditLogs)
    ? root.auditLogs
    : root.auditLogs && typeof root.auditLogs === "object"
    ? Object.values(root.auditLogs)
    : [];
  const logMap = new Map(state.auditLogs.map((l) => [l.remoteId, l]));
  for (const l of remoteLogs) {
    if (l && l.remoteId && !logMap.has(l.remoteId)) logMap.set(l.remoteId, l);
  }
  state.auditLogs = Array.from(logMap.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, 500);
}

async function syncNow(manual = false) {
  const endpoint = buildRemoteEndpoint();
  updateSyncPill();
  if (!endpoint) {
    state.syncStatus = "LOKAL";
    if (manual) showToast("Lokal rejim: Bulut URL ulanmagan (ma'lumotlar qurilmada saqlangan)");
    updateSyncPill();
    return;
  }

  state.syncStatus = "SYNCING";
  updateSyncPill();
  const headers = { "Content-Type": "application/json" };
  if (endpoint.key && !endpoint.isFirebase) {
    headers["Authorization"] = `Bearer ${endpoint.key}`;
  }

  try {
    const getResp = await fetch(endpoint.url, { method: "GET", headers });
    if (!getResp.ok) throw new Error(`HTTP ${getResp.status}`);
    const data = await getResp.json();
    if (data) mergeRemotePayload(data);

    const payload = {
      reports: state.reports,
      employees: state.employees,
      auditLogs: state.auditLogs.slice(0, 500),
      marketSettings: state.marketSettings,
      deletedReports: state.deletedReports,
      deletedEmployees: state.deletedEmployees
    };

    const putResp = await fetch(endpoint.url, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload)
    });
    if (!putResp.ok) throw new Error(`Push HTTP ${putResp.status}`);

    saveLocalState();
    state.syncStatus = "ONLINE";
    state.lastSyncError = null;
    if (manual) showToast("✅ Bulut bilan sinxronlandi");
  } catch (err) {
    state.syncStatus = "OFFLINE";
    state.lastSyncError = err.message || "Tarmoq xatosi";
    if (manual) showToast("⚠️ Bulut xatosi: " + state.lastSyncError);
  }
  updateSyncPill();
  if (!state.currentUser) renderAuthScreen();
  else renderCurrentTab();
}

function updateSyncPill() {
  const pill = document.getElementById("sync-badge");
  if (!pill) return;
  const hasRemote = Boolean(buildRemoteEndpoint());
  if (!hasRemote) {
    pill.textContent = "● Lokal (590 kun)";
    pill.className = "status-pill offline";
  } else if (state.syncStatus === "SYNCING") {
    pill.textContent = "↻ Yangilanmoqda...";
    pill.className = "status-pill";
  } else if (state.syncStatus === "ONLINE") {
    pill.textContent = "● Online Bulut";
    pill.className = "status-pill";
  } else {
    pill.textContent = "⚠ Offlayn";
    pill.className = "status-pill offline";
  }
}

// ---------------- AUTH FLOW ----------------

function hasBossAccount() {
  return state.employees.some((e) => e.role === "BOSHLIQ" && !e.isBlocked);
}

function renderAuthScreen() {
  const authEl = document.getElementById("auth-screen");
  const mainEl = document.getElementById("main-app");
  if (state.currentUser) {
    authEl.classList.add("hidden");
    mainEl.classList.remove("hidden");
    renderAppChrome();
    renderCurrentTab();
    return;
  }
  authEl.classList.remove("hidden");
  mainEl.classList.add("hidden");

  const tgBadge = document.getElementById("tg-user-badge");
  if (tg && tg.initDataUnsafe && tg.initDataUnsafe.user) {
    const u = tg.initDataUnsafe.user;
    const fullName = [u.first_name, u.last_name].filter(Boolean).join(" ");
    tgBadge.innerHTML = `<span class="hero-chip">✈️ Telegram: ${escapeHtml(fullName || u.username || "Foydalanuvchi")}</span>`;
  } else {
    tgBadge.innerHTML = `<span class="hero-chip">📦 590 kun / 1 179 smena arxiv tayyor</span>`;
  }

  const needsSetup = !hasBossAccount();
  document.getElementById("auth-title").textContent = needsSetup ? "Birinchi Boshliq Akkauntini Yaratish" : "Xodim / Boshliq Kirishi";
  document.getElementById("auth-setup-note").textContent = needsSetup
    ? "Ilovani Telegram Mini App sifatida boshlash uchun boshliq login va parolini o'rnating (yoki pastdan Android JSON backup yuklang)."
    : "Shaxsiy login va parolingiz bilan kiring.";
  document.getElementById("auth-boss-name-wrap").classList.toggle("hidden", !needsSetup);
  document.getElementById("auth-submit-btn").textContent = needsSetup ? "Boshliq sifatida boshlash" : "Kirish";
}

async function handleAuthSubmit() {
  const errEl = document.getElementById("auth-error");
  errEl.classList.add("hidden");
  const login = document.getElementById("auth-login").value.trim();
  const password = document.getElementById("auth-password").value;

  if (!login || !password) {
    errEl.textContent = "Login va parolni kiriting.";
    errEl.classList.remove("hidden");
    return;
  }

  if (!hasBossAccount()) {
    const bossName = document.getElementById("auth-boss-name").value.trim() || "Boshliq";
    if (password.length < 4) {
      errEl.textContent = "Parol kamida 4 ta belgidan iborat bo'lsin.";
      errEl.classList.remove("hidden");
      return;
    }
    const passwordHash = await hashPasswordPbkdf2(password);
    const boss = {
      remoteId: uuid(),
      marketId: MARKET_ID,
      name: bossName,
      login,
      passwordHash,
      role: "BOSHLIQ",
      phone: "",
      isBlocked: false,
      createdBy: "initial_setup",
      createdAtTimestamp: Date.now(),
      updatedAtTimestamp: Date.now()
    };
    state.employees.push(boss);
    state.marketSettings.bossName = bossName;
    state.currentUser = boss;
    state.form.employeeName = boss.name;
    saveLocalState();
    appendAuditLog("REGISTER_BOSS", "EMPLOYEE", boss.remoteId, `${bossName} (Telegram Mini App)`);
    haptic("medium");
    renderAuthScreen();
    syncNow(false);
    return;
  }

  const candidate = state.employees.find((e) => (e.login || "").toLowerCase() === login.toLowerCase());
  if (!candidate) {
    errEl.textContent = "Bunday login topilmadi.";
    errEl.classList.remove("hidden");
    return;
  }
  if (candidate.isBlocked) {
    errEl.textContent = "Akkauntingiz boshliq tomonidan bloklangan.";
    errEl.classList.remove("hidden");
    return;
  }
  const ok = await verifyPasswordPbkdf2(password, candidate.passwordHash);
  if (!ok) {
    errEl.textContent = "Parol noto'g'ri.";
    errEl.classList.remove("hidden");
    return;
  }

  state.currentUser = candidate;
  state.form.employeeName = candidate.name;
  saveLocalState();
  appendAuditLog("LOGIN", "EMPLOYEE", candidate.remoteId, "Telegram Mini App orqali kirdi");
  haptic("medium");
  renderAuthScreen();
  syncNow(false);
}

function logout() {
  state.currentUser = null;
  saveLocalState();
  renderAuthScreen();
}

// ---------------- CHROME & NAVIGATION ----------------

function isBoss() {
  return state.currentUser && state.currentUser.role === "BOSHLIQ";
}

function renderAppChrome() {
  document.getElementById("top-market-name").textContent = state.marketSettings.name || "SHEYH MARKET";
  const roleLabel = isBoss() ? "Boshliq" : "Xodim";
  document.getElementById("top-user-sub").textContent = `${state.currentUser.name} (${roleLabel})`;
  document.getElementById("nav-employees").classList.toggle("hidden", !isBoss());
  updateSyncPill();
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  renderCurrentTab();
}

function renderCurrentTab() {
  if (!state.currentUser) return;
  const container = document.getElementById("tab-content");
  if (state.activeTab === "calculator") renderCalculator(container);
  else if (state.activeTab === "history") renderHistory(container);
  else if (state.activeTab === "analytics") renderAnalytics(container);
  else if (state.activeTab === "employees") renderEmployees(container);
  else renderSettings(container);
}

// ---------------- CALCULATOR TAB ----------------

function getLiveCalcTotals() {
  const f = state.form;
  const click = evaluateMath(f.clickFormula);
  const terminal = evaluateMath(f.terminalFormula);
  const cash = parseFloat(f.cashAmount) || 0;
  const salary = parseFloat(f.salaryAmount) || 0;
  const yesterday = parseFloat(f.yesterdaySpentAmount) || 0;
  const givenTotal = f.givenPulls.reduce((s, g) => s + g.amount, 0);
  const totalSales = calculateTotalSales(click, terminal, cash, salary, givenTotal, yesterday);
  return { click, terminal, cash, salary, yesterday, givenTotal, totalSales };
}

function updateLiveTotalBanner() {
  const totals = getLiveCalcTotals();
  const elTotal = document.getElementById("calc-hero-total");
  const elMeta = document.getElementById("calc-hero-meta");
  if (elTotal) elTotal.textContent = formatAmount(totals.totalSales);
  if (elMeta) {
    elMeta.innerHTML = `
      <span class="hero-chip">Klik: ${formatAmount(totals.click)}</span>
      <span class="hero-chip">Term: ${formatAmount(totals.terminal)}</span>
      <span class="hero-chip">Naqd: ${formatAmount(totals.cash)}</span>
    `;
  }
}

function renderCalculator(container) {
  const f = state.form;
  if (!isBoss()) f.employeeName = state.currentUser.name;
  else if (!f.employeeName) f.employeeName = state.currentUser.name;

  const totals = getLiveCalcTotals();
  const empOptions = Array.from(new Set([state.currentUser.name, ...state.employees.filter((e) => !e.isBlocked).map((e) => e.name)]));

  container.innerHTML = `
    <div class="hero-card">
      <div class="row-between">
        <span class="hero-label">${f.editingRemoteId ? "✏️ HISOBOTNI TAHRIRLASH" : "JAMI HISOBLANGAN SAVDO"}</span>
        <span class="hero-chip">${escapeHtml(f.date)} • ${escapeHtml(f.shift)}</span>
      </div>
      <div class="hero-amount" id="calc-hero-total">${formatAmount(totals.totalSales)}</div>
      <div class="hero-meta" id="calc-hero-meta">
        <span class="hero-chip">Klik: ${formatAmount(totals.click)}</span>
        <span class="hero-chip">Term: ${formatAmount(totals.terminal)}</span>
        <span class="hero-chip">Naqd: ${formatAmount(totals.cash)}</span>
      </div>
    </div>

    <div class="card">
      <div class="card-title">📅 Smena va Xodim</div>
      <div class="grid-2" style="margin-bottom:10px;">
        <div class="field" style="margin:0;">
          <label>Sana (kk.oo.yyyy)</label>
          <input type="text" value="${escapeHtml(f.date)}" oninput="state.form.date=this.value" />
        </div>
        <div class="field" style="margin:0;">
          <label>Xodim</label>
          ${isBoss()
            ? `<select onchange="state.form.employeeName=this.value">
                ${empOptions.map((n) => `<option value="${escapeHtml(n)}" ${n === f.employeeName ? "selected" : ""}>${escapeHtml(n)}</option>`).join("")}
               </select>`
            : `<input type="text" value="${escapeHtml(state.currentUser.name)}" disabled />`
          }
        </div>
      </div>
      <div class="shift-toggle">
        <button class="shift-btn ${f.shift === "ДЕН" ? "active-den" : ""}" onclick="state.form.shift='ДЕН';renderCurrentTab()">☀️ ДЕН (Kunduz)</button>
        <button class="shift-btn ${f.shift === "НОЧ" ? "active-noch" : ""}" onclick="state.form.shift='НОЧ';renderCurrentTab()">🌙 НОЧ (Kecha)</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">💳 Tushumlar va Xarajatlar</div>
      <div class="field">
        <label><span>Klik (+) — formula mumkin (masalan: 500000+250000)</span><span>= ${formatAmount(totals.click)}</span></label>
        <input type="text" inputmode="text" placeholder="0" value="${escapeHtml(f.clickFormula)}"
          oninput="state.form.clickFormula=this.value;updateLiveTotalBanner()" />
      </div>
      <div class="field">
        <label><span>Terminal (+) — formula mumkin</span><span>= ${formatAmount(totals.terminal)}</span></label>
        <input type="text" inputmode="text" placeholder="0" value="${escapeHtml(f.terminalFormula)}"
          oninput="state.form.terminalFormula=this.value;updateLiveTotalBanner()" />
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Naqd pul (+)</label>
          <input type="number" inputmode="numeric" placeholder="0" value="${escapeHtml(f.cashAmount)}"
            oninput="state.form.cashAmount=this.value;updateLiveTotalBanner()" />
        </div>
        <div class="field">
          <label>Oylik (+)</label>
          <input type="number" inputmode="numeric" placeholder="0" value="${escapeHtml(f.salaryAmount)}"
            oninput="state.form.salaryAmount=this.value;updateLiveTotalBanner()" />
        </div>
      </div>
      <div class="field">
        <label>Kechagi puldan ishlatilgan (-)</label>
        <input type="number" inputmode="numeric" placeholder="0" value="${escapeHtml(f.yesterdaySpentAmount)}"
          oninput="state.form.yesterdaySpentAmount=this.value;updateLiveTotalBanner()" />
      </div>
    </div>

    <div class="card">
      <div class="card-title"><span>📦 Berilgan pullar (+)</span><span class="muted">${formatAmount(totals.givenTotal)}</span></div>
      <div class="grid-2" style="margin-bottom:8px;">
        <input style="min-height:42px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);"
          type="text" placeholder="Nomi (masalan: Non)" value="${escapeHtml(f.tempGivenName)}"
          oninput="state.form.tempGivenName=this.value" />
        <input style="min-height:42px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);"
          type="number" inputmode="numeric" placeholder="Summa" value="${escapeHtml(f.tempGivenAmount)}"
          oninput="state.form.tempGivenAmount=this.value" />
      </div>
      <button class="btn btn-outline btn-sm" style="width:100%;margin-bottom:8px;" onclick="addGivenPullItem()">+ Ro'yxatga qo'shish</button>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${f.givenPulls.map((g, idx) => `
          <span class="given-tag">${escapeHtml(g.name)}: ${formatAmount(g.amount)}
            <button style="border:none;background:none;color:var(--danger);font-weight:900;cursor:pointer;" onclick="removeGivenPull(${idx})">✕</button>
          </span>
        `).join("")}
      </div>
    </div>

    <div class="card">
      <div class="field">
        <label>🗒 Izoh (ixtiyoriy)</label>
        <input type="text" placeholder="Qo'shimcha eslatma..." value="${escapeHtml(f.notes)}" oninput="state.form.notes=this.value" />
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
        <button class="btn btn-primary" onclick="saveDailyReport()">
          ${f.editingRemoteId ? "💾 O'zgarishlarni saqlash" : "💾 Hisobotni saqlash va sinxronlash"}
        </button>
        <div class="grid-2">
          <button class="btn btn-outline" onclick="previewCurrentReceipt()">🧾 Chek PNG / Matn</button>
          <button class="btn btn-outline" onclick="resetCalcForm()">🧹 Tozalash</button>
        </div>
      </div>
    </div>
  `;
}

function addGivenPullItem() {
  const name = state.form.tempGivenName.trim();
  const amount = parseFloat(state.form.tempGivenAmount) || 0;
  if (!name || amount <= 0) {
    showToast("Nom va musbat summani kiriting");
    return;
  }
  state.form.givenPulls.push({ name, amount });
  state.form.tempGivenName = "";
  state.form.tempGivenAmount = "";
  haptic("light");
  renderCurrentTab();
}

function removeGivenPull(idx) {
  state.form.givenPulls.splice(idx, 1);
  renderCurrentTab();
}

function buildReportFromForm() {
  const f = state.form;
  const totals = getLiveCalcTotals();
  const empName = (isBoss() ? f.employeeName : state.currentUser.name) || state.currentUser.name;
  const empEntity = state.employees.find((e) => e.name === empName) || state.currentUser;
  const now = Date.now();
  return {
    remoteId: f.editingRemoteId || uuid(),
    marketId: MARKET_ID,
    employeeId: empEntity.remoteId,
    employeeName: empName,
    date: f.date.trim() || todayUz(),
    time: nowTimeUz(),
    shift: f.shift,
    clickFormula: f.clickFormula.trim() || "0",
    clickCalculated: totals.click,
    terminalFormula: f.terminalFormula.trim() || "0",
    terminalCalculated: totals.terminal,
    cashAmount: totals.cash,
    salaryAmount: totals.salary,
    yesterdaySpentAmount: totals.yesterday,
    totalSales: totals.totalSales,
    givenPullsSerialized: serializeGivenPulls(f.givenPulls),
    notes: f.notes.trim(),
    createdByUserId: state.currentUser.remoteId,
    createdByName: state.currentUser.name,
    lastModifiedByUserId: state.currentUser.remoteId,
    lastModifiedByName: state.currentUser.name,
    importBatchId: "",
    importSourceKey: "",
    createdAtTimestamp: now,
    updatedAtTimestamp: now
  };
}

function saveDailyReport() {
  const rep = buildReportFromForm();
  if (state.form.editingRemoteId) {
    const idx = state.reports.findIndex((r) => r.remoteId === state.form.editingRemoteId);
    if (idx !== -1) {
      rep.createdAtTimestamp = state.reports[idx].createdAtTimestamp;
      rep.createdByUserId = state.reports[idx].createdByUserId;
      rep.createdByName = state.reports[idx].createdByName;
      state.reports[idx] = rep;
    } else {
      state.reports.unshift(rep);
    }
    appendAuditLog("EDIT_REPORT", "REPORT", rep.remoteId, `${rep.date} ${rep.shift}: ${formatAmount(rep.totalSales)}`);
    showToast("✅ Hisobot yangilandi");
  } else {
    state.reports.unshift(rep);
    appendAuditLog("CREATE_REPORT", "REPORT", rep.remoteId, `${rep.date} ${rep.shift} (${rep.employeeName}): ${formatAmount(rep.totalSales)}`);
    showToast("✅ Hisobot saqlandi");
  }

  saveLocalState();
  haptic("medium");
  state.currentReceiptReport = rep;
  resetCalcForm();
  syncNow(false);
}

function resetCalcForm() {
  state.form = {
    editingRemoteId: null,
    shift: state.form.shift,
    date: todayUz(),
    employeeName: state.currentUser ? state.currentUser.name : "",
    clickFormula: "",
    terminalFormula: "",
    cashAmount: "",
    salaryAmount: "",
    yesterdaySpentAmount: "",
    givenPulls: [],
    tempGivenName: "",
    tempGivenAmount: "",
    notes: ""
  };
  renderCurrentTab();
}

// ---------------- HISTORY TAB ----------------

function renderHistory(container) {
  const sorted = [...state.reports].sort((a, b) => {
    const d = dateSortKey(b.date) - dateSortKey(a.date);
    return d !== 0 ? d : (b.createdAtTimestamp || 0) - (a.createdAtTimestamp || 0);
  });

  const years = Array.from(new Set(sorted.map((r) => String(extractYearMonth(r.date).year)).filter((y) => y !== "0"))).sort().reverse();
  const monthsForYear = Array.from(
    new Set(
      sorted
        .filter((r) => state.historyYear === "ALL" || String(extractYearMonth(r.date).year) === state.historyYear)
        .map((r) => extractYearMonth(r.date).month)
        .filter(Boolean)
    )
  ).sort((a, b) => b - a);

  const q = state.historySearch.trim().toLowerCase();
  const filtered = sorted.filter((r) => {
    const { year, month } = extractYearMonth(r.date);
    if (state.historyYear !== "ALL" && String(year) !== state.historyYear) return false;
    if (state.historyMonth !== "ALL" && String(month) !== state.historyMonth) return false;
    if (state.historyShift !== "ALL" && r.shift !== state.historyShift) return false;
    if (q) {
      const hay = `${r.date} ${r.employeeName} ${r.notes} ${r.shift}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredTotal = filtered.reduce((s, r) => s + (r.totalSales || 0), 0);
  const filteredCash = filtered.reduce((s, r) => s + (r.cashAmount || 0), 0);
  const pageItems = filtered.slice(0, 80);

  container.innerHTML = `
    <div class="card">
      <div class="card-title">
        <span>📋 Hisobotlar Tarixi</span>
        <span class="muted">${filtered.length} ta smena</span>
      </div>
      <div class="field">
        <input type="search" placeholder="🔍 Sana (masalan 15.11.2026), xodim yoki izoh..."
          value="${escapeHtml(state.historySearch)}"
          oninput="state.historySearch=this.value;renderCurrentTab()" />
      </div>
      <div class="chip-row" style="margin-bottom:6px;">
        <button class="chip ${state.historyYear === "ALL" ? "active" : ""}" onclick="state.historyYear='ALL';state.historyMonth='ALL';renderCurrentTab()">Barcha yillar</button>
        ${years.map((y) => `<button class="chip ${state.historyYear === y ? "active" : ""}" onclick="state.historyYear='${y}';state.historyMonth='ALL';renderCurrentTab()">${y}</button>`).join("")}
      </div>
      <div class="chip-row" style="margin-bottom:6px;">
        <button class="chip ${state.historyMonth === "ALL" ? "active" : ""}" onclick="state.historyMonth='ALL';renderCurrentTab()">Barcha oylar</button>
        ${monthsForYear.map((m) => `<button class="chip ${state.historyMonth === String(m) ? "active" : ""}" onclick="state.historyMonth='${m}';renderCurrentTab()">${MONTH_NAMES_UZ[m]}</button>`).join("")}
      </div>
      <div class="chip-row">
        <button class="chip ${state.historyShift === "ALL" ? "active" : ""}" onclick="state.historyShift='ALL';renderCurrentTab()">Barcha smena</button>
        <button class="chip ${state.historyShift === "ДЕН" ? "active" : ""}" onclick="state.historyShift='ДЕН';renderCurrentTab()">☀️ ДЕН</button>
        <button class="chip ${state.historyShift === "НОЧ" ? "active" : ""}" onclick="state.historyShift='НОЧ';renderCurrentTab()">🌙 НОЧ</button>
      </div>
      <div class="grid-2" style="margin-top:10px;">
        <div class="stat-box"><div class="stat-label">Filtr Jami Savdo</div><div class="stat-val">${formatAmount(filteredTotal)}</div></div>
        <div class="stat-box"><div class="stat-label">Filtr Naqd Pul</div><div class="stat-val">${formatAmount(filteredCash)}</div></div>
      </div>
    </div>

    ${pageItems.map((r) => `
      <div class="report-item">
        <div class="row-between">
          <div>
            <strong>${escapeHtml(r.date)}</strong>
            <span class="badge ${r.shift === "ДЕН" ? "badge-den" : "badge-noch"}" style="margin-left:6px;">${escapeHtml(r.shift)}</span>
          </div>
          <strong style="color:var(--accent);font-size:15px;">${formatAmount(r.totalSales)}</strong>
        </div>
        <div class="row-between muted">
          <span>👤 ${escapeHtml(r.employeeName)} • 🕒 ${escapeHtml(r.time || "")}</span>
          <span>Naqd: ${formatAmount(r.cashAmount)}</span>
        </div>
        ${r.notes ? `<div class="muted">🗒 ${escapeHtml(r.notes)}</div>` : ""}
        <div class="row-between" style="gap:6px;">
          <button class="btn btn-outline btn-sm" style="flex:1;" onclick='openReceiptForId("${escapeHtml(r.remoteId)}")'>🧾 Chek PNG</button>
          ${isBoss() ? `
            <button class="btn btn-outline btn-sm" onclick='editReportById("${escapeHtml(r.remoteId)}")'>✏️</button>
            <button class="btn btn-danger btn-sm" onclick='deleteReportById("${escapeHtml(r.remoteId)}")'>🗑</button>
          ` : ""}
        </div>
      </div>
    `).join("")}

    ${filtered.length > 80 ? `<div class="card muted" style="text-align:center;">Dastlabki 80 ta natija ko'rsatilmoqda. Aniq oy yoki sanani tanlab filtrlang (${filtered.length} ta mavjud).</div>` : ""}
    ${filtered.length === 0 ? `<div class="card muted" style="text-align:center;">Mos hisobot topilmadi.</div>` : ""}
  `;
}

function editReportById(remoteId) {
  if (!isBoss()) return;
  const r = state.reports.find((x) => x.remoteId === remoteId);
  if (!r) return;
  state.form = {
    editingRemoteId: r.remoteId,
    shift: r.shift,
    date: r.date,
    employeeName: r.employeeName,
    clickFormula: r.clickFormula || String(r.clickCalculated || ""),
    terminalFormula: r.terminalFormula || String(r.terminalCalculated || ""),
    cashAmount: String(r.cashAmount || ""),
    salaryAmount: String(r.salaryAmount || ""),
    yesterdaySpentAmount: String(r.yesterdaySpentAmount || ""),
    givenPulls: parseGivenPulls(r.givenPullsSerialized),
    tempGivenName: "",
    tempGivenAmount: "",
    notes: r.notes || ""
  };
  switchTab("calculator");
}

function deleteReportById(remoteId) {
  if (!isBoss()) return;
  const r = state.reports.find((x) => x.remoteId === remoteId);
  if (!r) return;
  if (!confirm(`${r.date} (${r.shift}) hisobotini o'chirasizmi?`)) return;
  state.reports = state.reports.filter((x) => x.remoteId !== remoteId);
  state.deletedReports.push(remoteId);
  saveLocalState();
  appendAuditLog("DELETE_REPORT", "REPORT", remoteId, `${r.date} ${r.shift}: ${formatAmount(r.totalSales)}`);
  showToast("🗑 Hisobot o'chirildi");
  renderCurrentTab();
  syncNow(false);
}

// ---------------- ANALYTICS TAB ----------------

function renderAnalytics(container) {
  const yr = Number(state.analyticsYear);
  const mo = Number(state.analyticsMonth);

  const monthReps = state.reports.filter((r) => {
    const ym = extractYearMonth(r.date);
    return ym.year === yr && ym.month === mo;
  });
  const denReps = monthReps.filter((r) => r.shift === "ДЕН");
  const nochReps = monthReps.filter((r) => r.shift === "НОЧ");

  const sumSales = (arr) => arr.reduce((s, r) => s + (r.totalSales || 0), 0);
  const sumCash = (arr) => arr.reduce((s, r) => s + (r.cashAmount || 0), 0);

  // Build month-by-month summary table across all months present
  const monthBuckets = new Map();
  for (const r of state.reports) {
    const { year, month } = extractYearMonth(r.date);
    if (!year || !month) continue;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (!monthBuckets.has(key)) {
      monthBuckets.set(key, { key, year, month, denCash: 0, nochCash: 0, denTotal: 0, nochTotal: 0, days: new Set() });
    }
    const b = monthBuckets.get(key);
    b.days.add(r.date);
    if (r.shift === "ДЕН") {
      b.denCash += r.cashAmount || 0;
      b.denTotal += r.totalSales || 0;
    } else {
      b.nochCash += r.cashAmount || 0;
      b.nochTotal += r.totalSales || 0;
    }
  }
  const bucketRows = Array.from(monthBuckets.values()).sort((a, b) => b.key.localeCompare(a.key));

  const years = Array.from(new Set(bucketRows.map((b) => String(b.year)))).sort().reverse();

  container.innerHTML = `
    <div class="hero-card">
      <div class="hero-label">${MONTH_NAMES_UZ[mo]} ${yr} — OYLIK JAMI SAVDO</div>
      <div class="hero-amount">${formatAmount(sumSales(monthReps))}</div>
      <div class="hero-meta">
        <span class="hero-chip">Naqd jami: ${formatAmount(sumCash(monthReps))}</span>
        <span class="hero-chip">${monthReps.length} ta smena</span>
      </div>
    </div>

    <div class="card">
      <div class="card-title">📅 Oy va Yilni Tanlang</div>
      <div class="chip-row" style="margin-bottom:8px;">
        ${years.map((y) => `<button class="chip ${state.analyticsYear === y ? "active" : ""}" onclick="state.analyticsYear='${y}';renderCurrentTab()">${y}</button>`).join("")}
      </div>
      <div class="chip-row">
        ${Array.from({ length: 12 }, (_, i) => i + 1).map((m) => `
          <button class="chip ${mo === m ? "active" : ""}" onclick="state.analyticsMonth='${m}';renderCurrentTab()">${MONTH_NAMES_UZ[m]}</button>
        `).join("")}
      </div>
      <div class="grid-2" style="margin-top:12px;">
        <div class="stat-box">
          <div class="stat-label">☀️ ДЕН (${denReps.length} ta)</div>
          <div class="stat-val">${formatAmount(sumSales(denReps))}</div>
          <div class="muted">Naqd: ${formatAmount(sumCash(denReps))}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">🌙 НОЧ (${nochReps.length} ta)</div>
          <div class="stat-val">${formatAmount(sumSales(nochReps))}</div>
          <div class="muted">Naqd: ${formatAmount(sumCash(nochReps))}</div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title"><span>📆 Barcha Oylar Jamlanmasi (ming so'm)</span><span class="muted">${bucketRows.length} oy</span></div>
      <div style="overflow-x:auto;">
        <table class="month-table">
          <thead>
            <tr>
              <th>Oy / Yil</th>
              <th>Kun</th>
              <th>ДЕН</th>
              <th>НОЧ</th>
              <th>Naqd</th>
              <th>Jami</th>
            </tr>
          </thead>
          <tbody>
            ${bucketRows.map((b) => `
              <tr style="cursor:pointer;" onclick="state.analyticsYear='${b.year}';state.analyticsMonth='${b.month}';renderCurrentTab()">
                <td>${MONTH_NAMES_UZ[b.month]} ${b.year}</td>
                <td>${b.days.size}</td>
                <td>${formatShortMing(b.denTotal)}</td>
                <td>${formatShortMing(b.nochTotal)}</td>
                <td>${formatShortMing(b.denCash + b.nochCash)}</td>
                <td><strong>${formatShortMing(b.denTotal + b.nochTotal)}</strong></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ---------------- EMPLOYEES TAB (BOSHLIQ ONLY) ----------------

function renderEmployees(container) {
  if (!isBoss()) {
    container.innerHTML = `<div class="card muted">Bu bo'lim faqat Boshliq uchun.</div>`;
    return;
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-title">➕ Yangi Xodim Qo'shish</div>
      <div class="grid-2">
        <div class="field"><label>Ismi</label><input id="emp-name" type="text" placeholder="Masalan: Sardor" /></div>
        <div class="field"><label>Login</label><input id="emp-login" type="text" placeholder="sardor01" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Parol</label><input id="emp-pass" type="text" placeholder="Kamida 4 belgi" /></div>
        <div class="field">
          <label>Rol</label>
          <select id="emp-role">
            <option value="XODIM">Xodim (Kassir)</option>
            <option value="BOSHLIQ">Boshliq (Admin)</option>
          </select>
        </div>
      </div>
      <button class="btn btn-primary" onclick="createNewEmployee()">Xodim Yaratish</button>
    </div>

    <div class="card">
      <div class="card-title">👥 Jamoa (${state.employees.length} ta)</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${state.employees.map((e) => `
          <div class="report-item">
            <div class="row-between">
              <div>
                <strong>${escapeHtml(e.name)}</strong>
                <span class="badge ${e.role === "BOSHLIQ" ? "badge-den" : "badge-noch"}" style="margin-left:6px;">${escapeHtml(e.role)}</span>
                ${e.isBlocked ? `<span class="badge" style="background:rgba(220,38,38,0.14);color:var(--danger);margin-left:4px;">BLOK</span>` : ""}
              </div>
              <span class="muted">@${escapeHtml(e.login)}</span>
            </div>
            ${e.remoteId !== state.currentUser.remoteId ? `
              <div class="grid-3">
                <button class="btn btn-outline btn-sm" onclick='toggleEmployeeBlock("${escapeHtml(e.remoteId)}")'>${e.isBlocked ? "🔓 Ochish" : "🔒 Bloklash"}</button>
                <button class="btn btn-outline btn-sm" onclick='resetEmpPass("${escapeHtml(e.remoteId)}")'>🔑 Parol</button>
                <button class="btn btn-danger btn-sm" onclick='deleteEmp("${escapeHtml(e.remoteId)}")'>🗑 O'chirish</button>
              </div>
            ` : `<div class="muted">Joriy faol Boshliq akkaunti</div>`}
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

async function createNewEmployee() {
  const name = document.getElementById("emp-name").value.trim();
  const login = document.getElementById("emp-login").value.trim();
  const pass = document.getElementById("emp-pass").value;
  const role = document.getElementById("emp-role").value;

  if (!name || !login || pass.length < 4) {
    showToast("Ism, login va kamida 4 belgili parol kiriting");
    return;
  }
  if (state.employees.some((e) => (e.login || "").toLowerCase() === login.toLowerCase())) {
    showToast("Bu login allaqachon band");
    return;
  }

  const passwordHash = await hashPasswordPbkdf2(pass);
  const emp = {
    remoteId: uuid(),
    marketId: MARKET_ID,
    name,
    login,
    passwordHash,
    role,
    phone: "",
    isBlocked: false,
    createdBy: state.currentUser.name,
    createdAtTimestamp: Date.now(),
    updatedAtTimestamp: Date.now()
  };
  state.employees.push(emp);
  saveLocalState();
  appendAuditLog("CREATE_EMPLOYEE", "EMPLOYEE", emp.remoteId, `${name} (@${login}) - ${role}`);
  showToast(`✅ ${name} qo'shildi`);
  renderCurrentTab();
  syncNow(false);
}

function toggleEmployeeBlock(remoteId) {
  const emp = state.employees.find((e) => e.remoteId === remoteId);
  if (!emp) return;
  emp.isBlocked = !emp.isBlocked;
  emp.updatedAtTimestamp = Date.now();
  saveLocalState();
  appendAuditLog(emp.isBlocked ? "BLOCK_EMPLOYEE" : "UNBLOCK_EMPLOYEE", "EMPLOYEE", emp.remoteId, emp.name);
  renderCurrentTab();
  syncNow(false);
}

async function resetEmpPass(remoteId) {
  const emp = state.employees.find((e) => e.remoteId === remoteId);
  if (!emp) return;
  const newPass = prompt(`${emp.name} uchun yangi parol kiriting (kamida 4 belgi):`);
  if (!newPass || newPass.length < 4) return;
  emp.passwordHash = await hashPasswordPbkdf2(newPass);
  emp.updatedAtTimestamp = Date.now();
  saveLocalState();
  appendAuditLog("RESET_PASSWORD", "EMPLOYEE", emp.remoteId, emp.name);
  showToast("🔑 Parol yangilandi");
  syncNow(false);
}

function deleteEmp(remoteId) {
  const emp = state.employees.find((e) => e.remoteId === remoteId);
  if (!emp) return;
  if (!confirm(`${emp.name} xodimini o'chirasizmi?`)) return;
  state.employees = state.employees.filter((e) => e.remoteId !== remoteId);
  state.deletedEmployees.push(remoteId);
  saveLocalState();
  appendAuditLog("DELETE_EMPLOYEE", "EMPLOYEE", remoteId, emp.name);
  showToast("🗑 Xodim o'chirildi");
  renderCurrentTab();
  syncNow(false);
}

// ---------------- SETTINGS TAB ----------------

function renderSettings(container) {
  const hasRemote = Boolean(buildRemoteEndpoint());
  container.innerHTML = `
    <div class="card">
      <div class="card-title">
        <span>☁️ Markaziy Bulut Sinxronizatsiya</span>
        <span class="badge ${hasRemote ? "badge-den" : "badge-noch"}">${hasRemote ? "Ulangan" : "Lokal"}</span>
      </div>
      <p class="muted" style="margin:0 0 10px;">
        Android ilova va Telegram Mini App bitta umumiy bazada ishlashi uchun Android'dagi bilan bir xil Firebase Realtime Database (<code>.firebaseio.com</code>) yoki REST URL ni kiriting.
      </p>
      ${isBoss() ? `
        <div class="field"><label>Server URL</label><input id="set-cloud-url" type="url" placeholder="https://my-market-db.firebaseio.com" value="${escapeHtml(state.marketSettings.cloudServerUrl || "")}" /></div>
        <div class="field"><label>API Key / Auth Token (ixtiyoriy)</label><input id="set-cloud-key" type="text" value="${escapeHtml(state.marketSettings.cloudApiKey || "")}" /></div>
        <button class="btn btn-primary" onclick="saveCloudSettings()">💾 Saqlash va Ulash</button>
      ` : `<div class="muted">Bulut sozlamalarini faqat Boshliq o'zgartira oladi.</div>`}
    </div>

    <div class="card">
      <div class="card-title">📦 Zaxira Nusxa (Android JSON Mosligi)</div>
      <div class="grid-2" style="margin-bottom:8px;">
        <button class="btn btn-outline btn-sm" onclick="exportBackupJson()">📤 Eksport JSON</button>
        <label class="btn btn-outline btn-sm" style="cursor:pointer;">
          📥 JSON dan Tiklash
          <input type="file" accept=".json,application/json" style="display:none;" onchange="handleBackupFileImport(event)" />
        </label>
      </div>
      <div class="muted">Jami saqlangan hisobotlar: <strong>${state.reports.length}</strong> ta • Xodimlar: <strong>${state.employees.length}</strong> ta</div>
    </div>

    <div class="card">
      <div class="card-title">🏪 Market Ma'lumotlari</div>
      <div class="field"><label>Market nomi</label><input id="set-m-name" type="text" value="${escapeHtml(state.marketSettings.name)}" ${isBoss() ? "" : "disabled"} /></div>
      <div class="field"><label>Manzil / Filial</label><input id="set-m-addr" type="text" value="${escapeHtml(state.marketSettings.address)}" ${isBoss() ? "" : "disabled"} /></div>
      <div class="field"><label>Telefon</label><input id="set-m-phone" type="text" value="${escapeHtml(state.marketSettings.phone)}" ${isBoss() ? "" : "disabled"} /></div>
      ${isBoss() ? `<button class="btn btn-outline" style="width:100%;" onclick="saveMarketProfile()">Market Ma'lumotlarini Saqlash</button>` : ""}
    </div>

    <div class="card">
      <div class="card-title">👤 Profil</div>
      <div class="row-between" style="margin-bottom:10px;">
        <span>Foydalanuvchi: <strong>${escapeHtml(state.currentUser.name)}</strong></span>
        <span class="badge badge-den">${escapeHtml(state.currentUser.role)}</span>
      </div>
      <button class="btn btn-danger" style="width:100%;" onclick="logout()">🚪 Akkauntdan chiqish</button>
    </div>
  `;
}

function saveCloudSettings() {
  state.marketSettings.cloudServerUrl = document.getElementById("set-cloud-url").value.trim();
  state.marketSettings.cloudApiKey = document.getElementById("set-cloud-key").value.trim();
  state.marketSettings.updatedAtTimestamp = Date.now();
  saveLocalState();
  syncNow(true);
}

function openCloudPrompt() {
  const url = prompt("Android ilovadagi Bulut Server URL manzilini kiriting (.firebaseio.com):", state.marketSettings.cloudServerUrl || "");
  if (url === null) return;
  const key = prompt("API Key / Auth Token (bo'sh qoldirish mumkin):", state.marketSettings.cloudApiKey || "") || "";
  state.marketSettings.cloudServerUrl = url.trim();
  state.marketSettings.cloudApiKey = key.trim();
  state.marketSettings.updatedAtTimestamp = Date.now();
  saveLocalState();
  syncNow(true);
}

function saveMarketProfile() {
  if (!isBoss()) return;
  state.marketSettings.name = document.getElementById("set-m-name").value.trim() || "SHEYH MARKET";
  state.marketSettings.address = document.getElementById("set-m-addr").value.trim();
  state.marketSettings.phone = document.getElementById("set-m-phone").value.trim();
  state.marketSettings.updatedAtTimestamp = Date.now();
  saveLocalState();
  renderAppChrome();
  showToast("✅ Market ma'lumotlari saqlandi");
  syncNow(false);
}

function exportBackupJson() {
  const payload = {
    backupVersion: 2,
    createdAtTimestamp: Date.now(),
    createdAtDate: new Date().toISOString().slice(0, 10),
    marketSettings: state.marketSettings,
    employees: state.employees,
    reports: state.reports,
    auditLogs: state.auditLogs.slice(0, 500)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `sheyh_backup_${payload.createdAtDate}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("📤 JSON zaxira yuklab olindi");
}

function handleBackupFileImport(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      mergeRemotePayload(parsed);
      saveLocalState();
      showToast(`✅ Tiklandi: ${state.reports.length} ta hisobot, ${state.employees.length} ta xodim`);
      renderAuthScreen();
    } catch (e) {
      showToast("❌ JSON faylni o'qishda xatolik");
    }
  };
  reader.readAsText(file);
}

// ---------------- RECEIPT TEXT & DYNAMIC PNG GENERATOR ----------------

function generatePlainText(report) {
  const empName = (report.employeeName || "Noma'lum").trim();
  const given = parseGivenPulls(report.givenPullsSerialized);
  const givenTotal = given.reduce((s, g) => s + g.amount, 0);
  const lines = [
    `📊 *${state.marketSettings.name || "SHEYH MARKET"}*`,
    `📅 Sana: ${report.date}`,
    `🕒 Smena: ${report.shift}`,
    `👤 Xodim: ${empName}`,
    `━━━━━━━━━━━━━━`,
    `💳 Klik (+): ${formatAmount(report.clickCalculated)}`,
    `🏧 Terminal (+): ${formatAmount(report.terminalCalculated)}`,
    `💵 Naqd (+): ${formatAmount(report.cashAmount)}`,
    `👨‍💼 Oylik (+): ${formatAmount(report.salaryAmount)}`,
    `📦 Berilgan pullar (+): ${formatAmount(givenTotal)}`,
    `💰 Kechagi puldan (-): ${formatAmount(report.yesterdaySpentAmount)}`,
    `━━━━━━━━━━━━━━`,
    `🧾 *JAMI SAVDO*`,
    `👉 *${formatAmount(report.totalSales)}*`
  ];
  if (given.length) {
    lines.push(`━━━━━━━━━━━━━━`, `📦 Berilgan pullar:`);
    given.forEach((g) => lines.push(`  • ${g.name} — ${formatAmount(g.amount)}`));
  }
  if (report.notes) lines.push(`━━━━━━━━━━━━━━`, `🗒 Izoh: ${report.notes}`);
  return lines.join("\n");
}

function previewCurrentReceipt() {
  const rep = buildReportFromForm();
  openReceiptModal(rep);
}

function openReceiptForId(remoteId) {
  const rep = state.reports.find((r) => r.remoteId === remoteId);
  if (rep) openReceiptModal(rep);
}

function openReceiptModal(report) {
  state.currentReceiptReport = report;
  document.getElementById("receipt-modal").classList.remove("hidden");
  document.getElementById("receipt-text-preview").textContent = generatePlainText(report);
  drawReceiptCanvas(report);
}

function closeReceiptModal() {
  document.getElementById("receipt-modal").classList.add("hidden");
}

function drawReceiptCanvas(report) {
  const canvas = document.getElementById("receipt-canvas");
  const ctx = canvas.getContext("2d");
  const given = parseGivenPulls(report.givenPullsSerialized);
  const givenTotal = given.reduce((s, g) => s + g.amount, 0);
  const empName = (report.employeeName || "Noma'lum").trim();

  const w = 720;
  const h = 760 + given.length * 36 + (report.notes ? 56 : 0);
  canvas.width = w;
  canvas.height = h;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  // Header gradient banner
  const grad = ctx.createLinearGradient(0, 0, w, 130);
  grad.addColorStop(0, "#065f46");
  grad.addColorStop(1, "#059669");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 132);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 32px sans-serif";
  ctx.fillText(state.marketSettings.name || "SHEYH MARKET", 32, 54);
  ctx.font = "600 20px sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillText(`Kunlik Savdo Hisoboti • ${report.date} • ${report.shift}`, 32, 92);

  let y = 178;
  const row = (label, val, color = "#0f172a", bold = false) => {
    ctx.fillStyle = "#475569";
    ctx.font = "600 22px sans-serif";
    ctx.fillText(label, 32, y);
    ctx.fillStyle = color;
    ctx.font = (bold ? "bold " : "700 ") + "22px sans-serif";
    const metrics = ctx.measureText(val);
    ctx.fillText(val, w - 32 - metrics.width, y);
    y += 46;
  };

  row("Xodim:", empName, "#065f46", true);
  row("Sana / Vaqt:", `${report.date} (${report.time || "19:00"})`);
  row("Smena:", report.shift);

  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, y - 16);
  ctx.lineTo(w - 32, y - 16);
  ctx.stroke();
  y += 16;

  row("Klik (+):", formatAmount(report.clickCalculated));
  row("Terminal (+):", formatAmount(report.terminalCalculated));
  row("Naqd pul (+):", formatAmount(report.cashAmount));
  row("Oylik (+):", formatAmount(report.salaryAmount));
  row("Berilgan pullar (+):", formatAmount(givenTotal));
  row("Kechagi puldan (-):", formatAmount(report.yesterdaySpentAmount), "#dc2626");

  if (given.length) {
    ctx.fillStyle = "#64748b";
    ctx.font = "bold 19px sans-serif";
    ctx.fillText("Berilgan pullar tafsiloti:", 32, y);
    y += 32;
    given.forEach((g) => {
      ctx.fillStyle = "#334155";
      ctx.font = "500 19px sans-serif";
      ctx.fillText(`• ${g.name}`, 46, y);
      const val = formatAmount(g.amount);
      ctx.fillText(val, w - 32 - ctx.measureText(val).width, y);
      y += 34;
    });
    y += 10;
  }

  if (report.notes) {
    ctx.fillStyle = "#64748b";
    ctx.font = "italic 19px sans-serif";
    ctx.fillText(`Izoh: ${report.notes.slice(0, 60)}`, 32, y);
    y += 44;
  }

  // Total highlight box
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#059669";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(28, y, w - 56, 94, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#065f46";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("JAMI SAVDO:", 48, y + 38);
  ctx.font = "bold 34px sans-serif";
  const totalStr = formatAmount(report.totalSales);
  ctx.fillText(totalStr, w - 48 - ctx.measureText(totalStr).width, y + 72);
}

function downloadReceiptPng() {
  const canvas = document.getElementById("receipt-canvas");
  const r = state.currentReceiptReport;
  const namePart = (r?.employeeName || "xodim").replace(/\s+/g, "_");
  const link = document.createElement("a");
  link.download = `sheyh_hisobot_${r?.date || "chek"}_${namePart}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("🖼 PNG chek yuklab olindi");
}

async function copyReceiptText() {
  if (!state.currentReceiptReport) return;
  const txt = generatePlainText(state.currentReceiptReport);
  try {
    await navigator.clipboard.writeText(txt);
    showToast("📋 Telegram matni nusxalandi");
  } catch (_) {
    showToast("Matnni yuqoridan nusxalab oling");
  }
}

// ---------------- INIT ----------------

function initTelegramMiniApp() {
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (tg.colorScheme === "dark") document.body.classList.add("dark");
      tg.onEvent?.("themeChanged", () => {
        document.body.classList.toggle("dark", tg.colorScheme === "dark");
      });
    } catch (_) {}
  }

  loadLocalState();
  renderAuthScreen();

  // Periodic background cloud sync every 20s if remote URL is configured
  setInterval(() => {
    if (buildRemoteEndpoint()) syncNow(false);
  }, 20000);
}

initTelegramMiniApp();
