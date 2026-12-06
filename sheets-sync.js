/**
 * Google Sheets sync via an Apps Script web app (see apps-script/Code.gs).
 * Relies on globals from app.js (appState, normalizeAppState, ...) at call time.
 *
 * appState.updatedAt        ms timestamp of last local change
 * SYNCED_KEY (localStorage) updatedAt of the state last known to match the Sheet
 */

const SHEET_URL_KEY = 'budget-sheet-url';
const SHEET_SYNCED_KEY = 'budget-sheet-synced-at';
const SHEET_PUSH_DELAY_MS = 2000;
const SHEET_TIMEOUT_MS = 20000;

let sheetPushTimer = null;
let sheetPushing = false;
let sheetPushAgain = false;
let sheetStatus = { text: '', kind: '' };

function getSheetUrl() {
  return localStorage.getItem(SHEET_URL_KEY) || '';
}

function getSyncedAt() {
  return Number(localStorage.getItem(SHEET_SYNCED_KEY)) || 0;
}

function setSheetStatus(text, kind = '') {
  sheetStatus = { text, kind };
  updateSheetSyncUI();
}

async function sheetFetch(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SHEET_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Flat rows for the readable "Expenses" tab.
function buildExpenseRows() {
  syncBudgetDataToState();
  const rows = [];
  const containers = [
    { month: appState.activeMonth, c: appState.budgetData },
    ...appState.monthlyArchives.map((a) => ({ month: a.month, c: a })),
  ];
  containers.forEach(({ month, c }) => {
    const names = {
      spouse1: c.income?.spouse1?.name || 'Person 1',
      spouse2: c.income?.spouse2?.name || 'Person 2',
    };
    (c.dailyExpenses || []).forEach((e) => {
      rows.push([month, e.date, e.category, e.amount, e.note || '', names[e.paidBy] || '']);
    });
  });
  return rows.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
}

// ============ Push / pull ============

function scheduleSheetPush() {
  if (!getSheetUrl()) return;
  clearTimeout(sheetPushTimer);
  sheetPushTimer = setTimeout(() => pushToSheet(), SHEET_PUSH_DELAY_MS);
}

async function pushToSheet(force = false) {
  const url = getSheetUrl();
  if (!url) return;
  if (sheetPushing) {
    sheetPushAgain = true;
    return;
  }
  sheetPushing = true;
  setSheetStatus('Syncing to Google Sheet…', 'busy');
  try {
    const stamp = appState.updatedAt || Date.now();
    const result = await sheetFetch(url, {
      method: 'POST',
      // text/plain avoids a CORS preflight, which Apps Script cannot answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        state: appState,
        expenseRows: buildExpenseRows(),
        baseUpdatedAt: getSyncedAt(),
        force,
      }),
    });
    if (result.conflict) {
      sheetPushing = false;
      await pullFromSheet();
      return;
    }
    if (!result.ok) throw new Error(result.error || 'Sheet rejected the save');
    localStorage.setItem(SHEET_SYNCED_KEY, String(stamp));
    setSheetStatus(`Synced to Google Sheet at ${new Date().toLocaleTimeString()}`, 'ok');
  } catch (e) {
    setSheetStatus(`Sheet sync failed: ${e.message}. Data is still saved locally.`, 'error');
  } finally {
    sheetPushing = false;
    if (sheetPushAgain) {
      sheetPushAgain = false;
      scheduleSheetPush();
    }
  }
}

function applyRemoteState(remote) {
  appState = remote;
  normalizeAppState();
  loadMonthIntoBudgetData(appState.activeMonth);
  migrateIncomeData();
  migrateDebtData();
  localStorage.setItem('budget-webapp-data', JSON.stringify(appState));
  localStorage.setItem(SHEET_SYNCED_KEY, String(appState.updatedAt || 0));
  writeToFile();
  renderAll();
  updateAllCharts();
}

async function pullFromSheet() {
  const url = getSheetUrl();
  if (!url) return;
  setSheetStatus('Checking Google Sheet…', 'busy');
  try {
    const result = await sheetFetch(url);
    if (result && result.error) throw new Error(result.error);
    const remote = result && result.state ? result.state : result;
    const hasRemote = remote && typeof remote === 'object' && remote.budgetData;

    if (!hasRemote) {
      await pushToSheet(true);
      return;
    }

    const R = Number(remote.updatedAt) || 0;
    const S = getSyncedAt();
    let L = Number(appState.updatedAt) || 0;
    if (L === 0 && hasMeaningfulBudgetData(appState.budgetData)) L = 1;

    if (R <= S) {
      if (L > S) await pushToSheet();
      else setSheetStatus('Google Sheet is up to date.', 'ok');
    } else if (L <= S) {
      applyRemoteState(remote);
      setSheetStatus('Loaded newer data from Google Sheet.', 'ok');
    } else {
      const useSheet = confirm(
        'Both this device and the Google Sheet have changes the other lacks.\n\n' +
          'OK = use the Sheet version (this device\'s unsynced changes are lost).\n' +
          'Cancel = keep this device\'s version (overwrites the Sheet).',
      );
      if (useSheet) {
        applyRemoteState(remote);
        setSheetStatus('Loaded data from Google Sheet.', 'ok');
      } else {
        await pushToSheet(true);
      }
    }
  } catch (e) {
    setSheetStatus(`Could not reach Google Sheet: ${e.message}`, 'error');
  }
}

// ============ UI ============

async function initSheetSync() {
  updateSheetSyncUI();
  if (getSheetUrl()) await pullFromSheet();
}

function updateSheetSyncUI() {
  const statusEl = document.getElementById('sheetSyncStatus');
  if (!statusEl) return;
  const url = getSheetUrl();
  const input = document.getElementById('sheetUrlInput');
  if (input && document.activeElement !== input) input.value = url;
  document.getElementById('sheetSyncNowBtn').style.display = url ? '' : 'none';
  document.getElementById('sheetDisconnectBtn').style.display = url ? '' : 'none';
  if (sheetStatus.text) {
    statusEl.textContent = sheetStatus.text;
    statusEl.className = `file-sync-status ${sheetStatus.kind}`;
  } else {
    statusEl.textContent = url
      ? 'Connected to Google Sheet'
      : 'Google Sheet sync not set up';
    statusEl.className = `file-sync-status ${url ? 'connected' : ''}`;
  }
  const summary = document.getElementById('sheetSyncSummary');
  if (summary) summary.textContent = url ? '📊 Google Sheet sync: on' : '📊 Google Sheet sync: off';
}

async function saveSheetUrl() {
  const input = document.getElementById('sheetUrlInput');
  const url = input.value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) {
    setSheetStatus('URL should look like https://script.google.com/macros/s/…/exec', 'error');
    return;
  }
  localStorage.setItem(SHEET_URL_KEY, url);
  await pullFromSheet();
}

function disconnectSheet() {
  localStorage.removeItem(SHEET_URL_KEY);
  localStorage.removeItem(SHEET_SYNCED_KEY);
  clearTimeout(sheetPushTimer);
  setSheetStatus('', '');
}

function initializeSheetSyncListeners() {
  document.getElementById('sheetSaveBtn').addEventListener('click', saveSheetUrl);
  document.getElementById('sheetSyncNowBtn').addEventListener('click', async () => {
    syncBudgetDataToState();
    await pullFromSheet();
  });
  document.getElementById('sheetDisconnectBtn').addEventListener('click', disconnectSheet);
}
