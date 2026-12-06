/**
 * Daily expense log: per-month entries tagged by category, with a breakdown.
 * Relies on globals from app.js (budgetData, appState, saveData, ...) at call time.
 */

const DEFAULT_EXPENSE_CATEGORIES = [
  'Groceries',
  'Dining',
  'Gas',
  'Shopping',
  'Entertainment',
  'Health',
  'Other',
];
const FALLBACK_CATEGORY = 'Other';

// ============ Pure helpers ============

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeExpenseCategories(list) {
  const seen = new Set();
  const out = [];
  (Array.isArray(list) ? list : []).forEach((name) => {
    const trimmed = String(name ?? '').trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      out.push(trimmed);
    }
  });
  if (!seen.has(FALLBACK_CATEGORY.toLowerCase())) out.push(FALLBACK_CATEGORY);
  return out.length > 1 ? out : [...DEFAULT_EXPENSE_CATEGORIES];
}

function normalizeDailyExpenses(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      id: e.id || generateUUID(),
      date: typeof e.date === 'string' ? e.date : '',
      amount: parseFloat(e.amount) || 0,
      category: String(e.category || FALLBACK_CATEGORY),
      note: String(e.note || ''),
      paidBy: e.paidBy === 'spouse1' || e.paidBy === 'spouse2' ? e.paidBy : '',
    }));
}

// Returns [{category, total, count}] sorted by total desc.
function summarizeByCategory(expenses) {
  const map = new Map();
  (expenses || []).forEach((e) => {
    const key = e.category || FALLBACK_CATEGORY;
    const row = map.get(key) || { category: key, total: 0, count: 0 };
    row.total += parseFloat(e.amount) || 0;
    row.count += 1;
    map.set(key, row);
  });
  return [...map.values()].sort((a, b) => b.total - a.total);
}

function getCategoryColor(index, alpha = 0.85) {
  const hue = (index * 137.5) % 360;
  return `hsla(${hue}, 65%, 55%, ${alpha})`;
}

function getViewedMonth() {
  return appState.currentViewMonth || appState.activeMonth || getCurrentMonth();
}

function defaultExpenseDate() {
  const month = getViewedMonth();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return today.startsWith(month) ? today : `${month}-01`;
}

function monthDateBounds(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { min: `${month}-01`, max: `${month}-${String(last).padStart(2, '0')}` };
}

// ============ Mutations ============

function ensureDailyExpenses() {
  if (!Array.isArray(budgetData.dailyExpenses)) budgetData.dailyExpenses = [];
  return budgetData.dailyExpenses;
}

function addDailyExpense() {
  const dateEl = document.getElementById('dxDate');
  const amountEl = document.getElementById('dxAmount');
  const amount = parseFloat(amountEl.value);
  if (!dateEl.value || !(amount > 0)) {
    amountEl.focus();
    return;
  }
  ensureDailyExpenses().push({
    id: generateUUID(),
    date: dateEl.value,
    amount,
    category: document.getElementById('dxCategory').value || FALLBACK_CATEGORY,
    note: document.getElementById('dxNote').value.trim(),
    paidBy: document.getElementById('dxPaidBy').value,
  });
  saveData();
  amountEl.value = '';
  document.getElementById('dxNote').value = '';
  renderDailyExpenses();
  amountEl.focus();
}

function updateDailyExpense(id, field, value) {
  const entry = ensureDailyExpenses().find((e) => e.id === id);
  if (!entry) return;
  if (field === 'amount') {
    const n = parseFloat(value);
    if (!(n >= 0)) {
      renderDailyExpenses();
      return;
    }
    entry.amount = n;
  } else if (field === 'date') {
    if (!value) {
      renderDailyExpenses();
      return;
    }
    entry.date = value;
  } else {
    entry[field] = value;
  }
  saveData();
  renderDailyExpenses();
}

function deleteDailyExpense(id) {
  budgetData.dailyExpenses = ensureDailyExpenses().filter((e) => e.id !== id);
  saveData();
  renderDailyExpenses();
}

// Apply fn(expense) to every expense in every month, then reload the viewed month.
function forEachExpenseInAllMonths(fn) {
  syncBudgetDataToState();
  const viewed = getViewedMonth();
  [appState.budgetData, ...appState.monthlyArchives].forEach((c) => {
    (c.dailyExpenses || []).forEach(fn);
  });
  loadMonthIntoBudgetData(viewed);
}

function addExpenseCategory() {
  const input = document.getElementById('dxNewCategory');
  const name = input.value.trim();
  if (!name) return;
  const exists = appState.expenseCategories.some(
    (c) => c.toLowerCase() === name.toLowerCase(),
  );
  if (!exists) {
    appState.expenseCategories.push(name);
    saveData();
  }
  input.value = '';
  renderDailyExpenses();
}

function renameExpenseCategory(oldName, newName) {
  const name = String(newName).trim();
  const clash = appState.expenseCategories.some(
    (c) => c !== oldName && c.toLowerCase() === name.toLowerCase(),
  );
  if (!name || clash || oldName === FALLBACK_CATEGORY) {
    renderDailyExpenses();
    return;
  }
  appState.expenseCategories = appState.expenseCategories.map((c) =>
    c === oldName ? name : c,
  );
  forEachExpenseInAllMonths((e) => {
    if (e.category === oldName) e.category = name;
  });
  saveData();
  renderDailyExpenses();
}

function deleteExpenseCategory(name) {
  if (name === FALLBACK_CATEGORY) return;
  const inUse = [budgetData, appState.budgetData, ...appState.monthlyArchives].some(
    (c) => (c.dailyExpenses || []).some((e) => e.category === name),
  );
  if (
    inUse &&
    !confirm(`Entries in "${name}" will be moved to "${FALLBACK_CATEGORY}". Continue?`)
  ) {
    return;
  }
  appState.expenseCategories = appState.expenseCategories.filter((c) => c !== name);
  forEachExpenseInAllMonths((e) => {
    if (e.category === name) e.category = FALLBACK_CATEGORY;
  });
  saveData();
  renderDailyExpenses();
}

// ============ Rendering ============

function categoryOptions(selected, extra) {
  const names = [...appState.expenseCategories];
  if (selected && !names.includes(selected)) names.push(selected);
  return names
    .map(
      (c) =>
        `<option value="${escapeHtml(c)}"${c === selected ? ' selected' : ''}>${escapeHtml(c)}</option>`,
    )
    .join('');
}

function paidByOptions(selected) {
  const n1 = escapeHtml(budgetData.income.spouse1.name || 'Person 1');
  const n2 = escapeHtml(budgetData.income.spouse2.name || 'Person 2');
  return `<option value=""${selected === '' ? ' selected' : ''}>—</option>
    <option value="spouse1"${selected === 'spouse1' ? ' selected' : ''}>${n1}</option>
    <option value="spouse2"${selected === 'spouse2' ? ' selected' : ''}>${n2}</option>`;
}

function renderDailyExpenses() {
  const form = document.getElementById('dxDate');
  if (!form) return;
  const expenses = ensureDailyExpenses();
  const month = getViewedMonth();
  const bounds = monthDateBounds(month);
  const showPaidBy = shouldShowSecondPerson();

  // Add form
  const dateEl = document.getElementById('dxDate');
  dateEl.min = bounds.min;
  dateEl.max = bounds.max;
  if (!dateEl.value || dateEl.value < bounds.min || dateEl.value > bounds.max) {
    dateEl.value = defaultExpenseDate();
  }
  const catEl = document.getElementById('dxCategory');
  const prevCat = catEl.value;
  catEl.innerHTML = categoryOptions(prevCat || appState.expenseCategories[0]);
  const paidEl = document.getElementById('dxPaidBy');
  const prevPaid = paidEl.value;
  paidEl.innerHTML = paidByOptions(prevPaid);
  paidEl.style.display = showPaidBy ? '' : 'none';

  // Entry table
  const sorted = [...expenses].sort(
    (a, b) => a.date.localeCompare(b.date),
  );
  const list = document.getElementById('dxList');
  list.innerHTML = sorted.length
    ? sorted
        .map(
          (e) => `
      <div class="dx-row${showPaidBy ? ' dx-row--paidby' : ''}">
        <input type="date" value="${escapeHtml(e.date)}" min="${bounds.min}" max="${bounds.max}"
          onchange="updateDailyExpense('${e.id}', 'date', this.value)">
        <input type="number" step="0.01" min="0" value="${e.amount}"
          onchange="updateDailyExpense('${e.id}', 'amount', this.value)">
        <select onchange="updateDailyExpense('${e.id}', 'category', this.value)">${categoryOptions(e.category)}</select>
        <input type="text" placeholder="Note" value="${escapeHtml(e.note)}"
          onchange="updateDailyExpense('${e.id}', 'note', this.value)">
        ${showPaidBy ? `<select onchange="updateDailyExpense('${e.id}', 'paidBy', this.value)">${paidByOptions(e.paidBy)}</select>` : ''}
        <button class="btn-delete" onclick="deleteDailyExpense('${e.id}')">Delete</button>
      </div>`,
        )
        .join('')
    : '<p class="dx-empty">No expenses logged for this month yet.</p>';

  // Breakdown
  const summary = summarizeByCategory(expenses);
  const total = summary.reduce((sum, r) => sum + r.total, 0);
  document.getElementById('dxTotal').textContent = formatCurrency(total);
  document.getElementById('dxBreakdown').innerHTML = summary
    .map(
      (r, i) => `
      <div class="dx-break-row">
        <span class="dx-swatch" style="background:${getCategoryColor(i)}"></span>
        <span class="dx-break-name">${escapeHtml(r.category)} <small>(${r.count})</small></span>
        <span class="dx-break-amt">${formatCurrency(r.total)}</span>
        <span class="dx-break-pct">${total > 0 ? ((r.total / total) * 100).toFixed(1) : '0.0'}%</span>
      </div>`,
    )
    .join('');

  // Category manager
  document.getElementById('dxCategoryList').innerHTML = appState.expenseCategories
    .map((c) =>
      c === FALLBACK_CATEGORY
        ? `<div class="dx-cat-row"><span>${escapeHtml(c)}</span><small>default, can't be removed</small></div>`
        : `<div class="dx-cat-row">
            <input type="text" value="${escapeHtml(c)}"
              onchange="renameExpenseCategory(this.dataset.old, this.value)" data-old="${escapeHtml(c)}">
            <button class="btn-delete" data-name="${escapeHtml(c)}"
              onclick="deleteExpenseCategory(this.dataset.name)">Delete</button>
          </div>`,
    )
    .join('');

  updateDailyCategoryChart(summary);
}

function updateDailyCategoryChart(summary) {
  const canvas = document.getElementById('dailyCategoryChart');
  if (!canvas) return;
  if (charts.dailyCategory) {
    charts.dailyCategory.destroy();
    charts.dailyCategory = null;
  }
  canvas.style.display = summary.length ? '' : 'none';
  if (!summary.length || typeof Chart === 'undefined') return;
  charts.dailyCategory = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: summary.map((r) => r.category),
      datasets: [
        {
          data: summary.map((r) => r.total),
          backgroundColor: summary.map((_, i) => getCategoryColor(i)),
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: { legend: { display: false } },
    },
  });
}

function initializeDailyExpenseListeners() {
  document.getElementById('dxAddBtn').addEventListener('click', addDailyExpense);
  ['dxAmount', 'dxNote'].forEach((id) =>
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') addDailyExpense();
    }),
  );
  document.getElementById('dxAddCategoryBtn').addEventListener('click', addExpenseCategory);
  document.getElementById('dxNewCategory').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addExpenseCategory();
  });
}
