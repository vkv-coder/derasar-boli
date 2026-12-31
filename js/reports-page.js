// ==========================================
// DERASAR BOLI - Reports Page
// ==========================================

let reportAllDonations = [];
let reportSwapnaTree = [];
let reportSwapnaItems = [];
let reportGeneralHeads = [];
let reportView = 'item'; // 'item' (line-by-line accounting), 'donor' (grouped, all-time), or 'register' (audit)
let registerRows = [];
let reportTokenMap = {};      // token_id -> dr_receipt_tokens row (for resolving receipt no.)
let reportSplitsByToken = {}; // token_id -> [dr_token_splits rows]
let reportOrgPrefix = '';
let expandedSummaryRows = {}; // rowId -> bool, shared by category + item-wise summary tables
let categorySummaryRows = []; // latest computed rows, kept for the Print button (on-screen table always shows zero-amount rows too)
let itemSummaryRows = [];

// Collapsed by default, same reasoning as the Tokens desk sections above
// it — Category-wise Summary, Item-wise Summary, and the full Donations
// Table (the "matched" list with the per-row WhatsApp button) are each
// long lists that most visits to Reports don't need open. A count badge
// on each header keeps it obvious at a glance whether there's anything
// worth opening for.
let reportSectionCollapsed = { category: true, item: true, table: true };

function toggleReportSection(key) {
  reportSectionCollapsed[key] = !reportSectionCollapsed[key];
  const body = document.getElementById('rpt-body-' + key);
  const chevron = document.getElementById('rpt-chevron-' + key);
  if (body) body.style.display = reportSectionCollapsed[key] ? 'none' : 'block';
  if (chevron) chevron.textContent = reportSectionCollapsed[key] ? '▸' : '▾';
}

function setRptCount(key, n) {
  const el = document.getElementById('rpt-count-' + key);
  if (el) el.textContent = n > 0 ? `(${n})` : '';
}

// ========== RENDER REPORTS PAGE ==========
async function renderReports() {
  if (!isAdmin()) {
    document.getElementById('page-content').innerHTML = `
      <div class="card" style="text-align:center;padding:40px;">
        <div style="font-size:48px;margin-bottom:12px;">🔒</div>
        <p style="color:var(--danger);font-weight:600;">Admin access only.</p>
      </div>`;
    return;
  }

  const content = document.getElementById('page-content');

  content.innerHTML = `
    ${tokenDeskSectionHTML()}
    <div class="card">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn-sm ${reportView === 'item' ? 'btn-primary' : 'btn-secondary'}" onclick="switchReportView('item')">📋 By Item</button>
        <button class="btn-sm ${reportView === 'donor' ? 'btn-primary' : 'btn-secondary'}" onclick="switchReportView('donor')">🤝 By Donor</button>
        <button class="btn-sm ${reportView === 'register' ? 'btn-primary' : 'btn-secondary'}" onclick="switchReportView('register')">🧾 Receipt Register</button>
      </div>
    </div>
    <div id="report-view-item" style="display:${reportView === 'item' ? 'block' : 'none'};">
      <div id="report-content"></div>
    </div>
    <div id="report-view-donor" style="display:${reportView === 'donor' ? 'block' : 'none'};">
      ${donorsSectionHTML()}
    </div>
    <div id="report-view-register" style="display:${reportView === 'register' ? 'block' : 'none'};">
      ${receiptRegisterSectionHTML()}
    </div>
  `;

  await loadTokensList();

  if (reportView === 'donor') {
    await loadDonorsList();
  } else if (reportView === 'register') {
    initReceiptRegisterDates();
    await loadLockControlSection();
  } else if (reportView === 'item') {
    await loadReport();
  }
}

function switchReportView(view) {
  reportView = view;
  renderReports();
}

// ========== LOAD FULL REPORT ==========
// No event picker anymore — every head is reachable via Donation Entry's
// Day 1/3/5/7/8 tabs now, so Reports just shows everything for the org
// unconditionally instead of requiring an event to be selected first. If a
// genuinely separate future event is ever added in Heads Setup, this will
// keep including it automatically (all-org, not event-scoped) rather than
// needing a picker reintroduced.
async function loadReport() {
  const el = document.getElementById('report-content');
  el.innerHTML = `<div class="card" style="text-align:center;padding:30px;color:var(--text-muted);">Loading...</div>`;

  const results = await Promise.all([
    db.from('dr_donations').select('*').eq('org_id', currentOrgId).order('created_at', { ascending: true }),
    db.from('dr_swapna').select('*').eq('org_id', currentOrgId).order('sort_order'),
    db.from('dr_swapna_items').select('*').eq('org_id', currentOrgId),
    db.from('dr_general_heads').select('*').eq('org_id', currentOrgId).order('display_order'),
    db.from('dr_receipts').select('*').eq('org_id', currentOrgId),
    db.from('dr_receipt_tokens').select('id, receipt_no, status').eq('org_id', currentOrgId),
    db.from('dr_token_splits').select('token_id, receipt_no').eq('org_id', currentOrgId),
    db.from('dr_organizations').select('receipt_prefix').eq('id', currentOrgId).single()
  ]);
  const firstError = results.find(r => r.error)?.error;
  if (firstError) {
    el.innerHTML = `<div class="card" style="text-align:center;padding:30px;color:var(--err);">Could not load the report (${firstError.message}) - please try again. This is NOT a real donation total, do not trust any numbers below until this reloads successfully.</div>`;
    return;
  }
  const [
    { data: donations },
    { data: swapnaTree },
    { data: swapnaItems },
    { data: generalHeads },
    { data: receipts },
    { data: tokens },
    { data: splits },
    { data: orgRow }
  ] = results;

  reportAllDonations = donations || [];
  reportSwapnaTree = swapnaTree || [];
  reportSwapnaItems = swapnaItems || [];
  reportGeneralHeads = generalHeads || [];
  reportOrgPrefix = orgRow?.receipt_prefix || '';

  reportTokenMap = {};
  (tokens || []).forEach(t => { reportTokenMap[t.id] = t; });

  reportSplitsByToken = {};
  (splits || []).forEach(s => {
    if (!reportSplitsByToken[s.token_id]) reportSplitsByToken[s.token_id] = [];
    reportSplitsByToken[s.token_id].push(s);
  });

  // Map receipt_id → receipt for quick lookup
  const receiptMap = {};
  (receipts || []).forEach(r => { receiptMap[r.id] = r; });

  // Attach receipt data to donations
  reportAllDonations.forEach(d => {
    d._receipt = d.receipt_id ? (receiptMap[d.receipt_id] || null) : null;
  });

  // Summary totals
  const totalEntered = reportAllDonations.reduce((s, d) => s + parseFloat(d.amount || 0), 0);
  const totalReceived = reportAllDonations.reduce((s, d) => s + parseFloat(d.received_amount || 0), 0);
  const totalPending = reportAllDonations.filter(d => !d.received_amount).length;
  const totalMismatch = reportAllDonations.filter(d => d.received_amount && parseFloat(d.received_amount) !== parseFloat(d.amount)).length;
  const totalVerified = reportAllDonations.filter(d => d.received_amount && parseFloat(d.received_amount) === parseFloat(d.amount) && d.receipt_id).length;

  // Build head filter options (main heads only)
  const mainSwapnaHeads = reportSwapnaTree.filter(s => !s.parent_id);
  const mainGeneralHeads = reportGeneralHeads.filter(h => !h.parent_id);

  el.innerHTML = `
    <!-- Summary Cards -->
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:12px;">
      <div class="card" style="text-align:center;padding:14px;margin-bottom:0;">
        <div style="font-size:11px;color:var(--text-muted);">Total Entered</div>
        <div style="font-size:22px;font-weight:800;color:var(--primary);">₹${totalEntered.toLocaleString('en-IN')}</div>
        <div style="font-size:11px;color:var(--text-muted);">${reportAllDonations.length} entries</div>
      </div>
      <div class="card" style="text-align:center;padding:14px;margin-bottom:0;">
        <div style="font-size:11px;color:var(--text-muted);">Total Received</div>
        <div style="font-size:22px;font-weight:800;color:#4CAF50;">₹${totalReceived.toLocaleString('en-IN')}</div>
        <div style="font-size:11px;color:var(--text-muted);">${totalVerified} verified</div>
      </div>
      <div class="card" style="text-align:center;padding:14px;margin-bottom:0;border-left:4px solid #ff9800;">
        <div style="font-size:11px;color:var(--text-muted);">Pending</div>
        <div style="font-size:22px;font-weight:800;color:#ff9800;">${totalPending}</div>
        <div style="font-size:11px;color:var(--text-muted);">not yet received</div>
      </div>
      <div class="card" style="text-align:center;padding:14px;margin-bottom:0;border-left:4px solid var(--danger);">
        <div style="font-size:11px;color:var(--text-muted);">Mismatch</div>
        <div style="font-size:22px;font-weight:800;color:var(--danger);">${totalMismatch}</div>
        <div style="font-size:11px;color:var(--text-muted);">amount differs</div>
      </div>
    </div>

    <div id="category-summary-container"></div>
    <div id="item-summary-container"></div>

    <!-- Filter + Excel -->
    <div class="card">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="text" id="report-name-filter" placeholder="🔍 Search donor name..." oninput="onReportNameFilterInput()" style="flex:1;min-width:160px;" />
        <select id="report-head-filter" onchange="applyReportFilter()" style="flex:1;min-width:160px;">
          <option value="">-- All Heads --</option>
          <optgroup label="🔶 Swapna Heads">
            ${mainSwapnaHeads.map(h => `<option value="swapna_${h.id}">${h.name}</option>`).join('')}
          </optgroup>
          <optgroup label="🔷 General Heads">
            ${mainGeneralHeads.map(h => `<option value="general_${h.id}">${h.name}</option>`).join('')}
          </optgroup>
        </select>
        <button class="btn-primary" style="white-space:nowrap;" onclick="downloadExcelReport()">⬇️ Excel</button>
      </div>
      <p style="font-size:11px;color:var(--text-muted);margin-top:6px;">Search and the head dropdown combine — e.g. type a name AND pick a head to find just that person's donations to that item.</p>
      <div id="report-split-search-results"></div>
    </div>

    <!-- Find Donations by Amount (multiples-of / above-but-not-multiple) -->
    <div class="card">
      <div class="card-title">🔍 Find Donations by Amount</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;">
        <div class="form-group" style="margin-bottom:0;flex:1;min-width:160px;">
          <label>Head</label>
          <select id="multi-finder-head">
            <option value="">-- All Heads --</option>
            <optgroup label="🔶 Swapna Heads">
              ${mainSwapnaHeads.map(h => `<option value="swapna_${h.id}">${h.name}</option>`).join('')}
            </optgroup>
            <optgroup label="🔷 General Heads">
              ${mainGeneralHeads.map(h => `<option value="general_${h.id}">${h.name}</option>`).join('')}
            </optgroup>
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Amount</label>
          <input type="number" id="multi-finder-amount" value="1800" min="1" style="width:100px;" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Match</label>
          <select id="multi-finder-mode">
            <option value="multiple">Exact multiples</option>
            <option value="above-not-multiple">Above, not a multiple</option>
          </select>
        </div>
        <button class="btn-primary btn-sm" onclick="runMultipleFinder()">🔎 Find</button>
      </div>
      <p style="font-size:11px;color:var(--text-muted);margin-top:6px;">Runs on today's loaded event/data — pick the event above, then Find. Re-run any day for a fresh list.</p>
      <div id="multi-finder-results" style="margin-top:10px;"></div>
    </div>

    <!-- Donations Table -->
    <div class="card" style="padding:0;">
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;cursor:pointer;padding:12px 14px;" onclick="toggleReportSection('table')">
        <span><span id="rpt-chevron-table">${reportSectionCollapsed.table ? '▸' : '▾'}</span> 🧾 All Donations (Matched / WhatsApp) <span id="rpt-count-table" style="font-size:11px;font-weight:600;color:var(--text-muted);"></span></span>
      </div>
      <div id="rpt-body-table" style="display:${reportSectionCollapsed.table ? 'none' : 'block'};">
        <div id="report-table-container" style="overflow-x:auto;"></div>
      </div>
    </div>
  `;

  renderReportTable(reportAllDonations, receiptMap);
  renderCategorySummary();
  renderItemWiseSummary();
}

// Matches the '<type>_<id>' value from the head-filter dropdowns against
// reportAllDonations, including sub-heads/descendants — shared by the main
// table filter and the multiple-amount finder so the two can't drift apart
// on what "belongs to this head" means.
function filterDonationsByHeadValue(val) {
  if (!val) return reportAllDonations;
  const [type, id] = val.split('_');

  if (type === 'swapna') {
    const descendantSwapnaIds = getSwapnaDescendants(id);
    const descendantItemIds = reportSwapnaItems
      .filter(item => descendantSwapnaIds.includes(item.swapna_id))
      .map(item => item.id);
    return reportAllDonations.filter(d =>
      (d.swapna_id && descendantSwapnaIds.includes(d.swapna_id)) ||
      (d.swapna_item_id && descendantItemIds.includes(d.swapna_item_id))
    );
  } else if (type === 'general') {
    // Get all sub-heads under this general head
    const subIds = reportGeneralHeads
      .filter(h => h.parent_id === id || h.id === id)
      .map(h => h.id);
    return reportAllDonations.filter(d =>
      d.general_head_id && subIds.includes(d.general_head_id)
    );
  }
  return reportAllDonations;
}

// ========== FILTER ==========
// Name search and the head dropdown combine (not either/or) — e.g. typing
// a donor's name while a head is also picked narrows to just that person's
// donations under that one head, which is what actually answers "did X pay
// against Y item" instead of making the admin scan the whole table by eye
// (user request 2026-09-16).
let reportNameFilterTimer = null;
function onReportNameFilterInput() {
  clearTimeout(reportNameFilterTimer);
  reportNameFilterTimer = setTimeout(applyReportFilter, 250);
}

async function applyReportFilter() {
  const val = document.getElementById('report-head-filter').value;
  const nameQuery = (document.getElementById('report-name-filter')?.value || '').trim().toLowerCase();

  let filtered = filterDonationsByHeadValue(val);
  if (nameQuery) {
    filtered = filtered.filter(d => (d.receipt_name || d.donor_name || '').toLowerCase().includes(nameQuery));
  }
  renderReportTable(filtered);
  renderSplitNameSearchResults(nameQuery);
}

// A split-receipt name (e.g. a family member the token's total got divided
// to) only ever lives in dr_token_splits — the underlying dr_donations line
// is still filed under whoever originally generated the token, so a name
// search on the table above alone would silently return nothing for that
// person even though they hold a real, printed receipt (real case
// 2026-09-16: searching "Urmila" found nothing, even though she holds
// receipt #254 for ₹18,000, split off Jatin Anikumar Vora's token #196).
// This surfaces those matches separately, with the head(s) resolved from
// the parent token's own donation lines (same resolution split receipts
// themselves use — dr_token_splits never stores head info).
function renderSplitNameSearchResults(nameQuery) {
  const el = document.getElementById('report-split-search-results');
  if (!el) return;
  if (!nameQuery) { el.innerHTML = ''; return; }

  const matches = [];
  Object.keys(reportSplitsByToken).forEach(tokenId => {
    (reportSplitsByToken[tokenId] || []).forEach(s => {
      if ((s.name || '').toLowerCase().includes(nameQuery)) matches.push(s);
    });
  });

  if (matches.length === 0) { el.innerHTML = ''; return; }

  const rows = matches.map(s => {
    const t = reportTokenMap[s.token_id];
    const lines = reportAllDonations.filter(d => d.token_id === s.token_id);
    const heads = [...new Set(lines.map(getDonationHeadName))].join(', ') || '—';
    return { s, t, heads };
  }).sort((a, b) => new Date(b.s.created_at) - new Date(a.s.created_at));

  el.innerHTML = `
    <p style="font-size:12px;font-weight:600;color:var(--primary);margin-top:10px;">👤 Split-receipt matches for "${nameQuery}" (divided off another donor's token — not counted separately above)</p>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>Name</th><th>Amount</th><th>Head</th><th>Receipt No.</th><th>Token Payer</th></tr></thead>
        <tbody>
          ${rows.map(({ s, t, heads }) => `
            <tr>
              <td>${s.name}</td>
              <td style="font-weight:600;">₹${parseFloat(s.amount).toLocaleString('en-IN')}</td>
              <td style="font-size:12px;">${heads}</td>
              <td style="font-weight:600;color:${s.receipt_no ? 'var(--primary)' : '#ff9800'};">${s.receipt_no ? formatReceiptNo(reportOrgPrefix, s.receipt_no) : 'Pending print'}</td>
              <td style="font-size:12px;color:var(--text-muted);">${t?.payer_name || '—'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function getSwapnaDescendants(parentId) {
  const ids = [parentId];
  const children = reportSwapnaTree.filter(s => s.parent_id === parentId);
  children.forEach(c => {
    ids.push(...getSwapnaDescendants(c.id));
  });
  return ids;
}

// ========== FIND DONATIONS BY AMOUNT (multiples-of / above-but-not-multiple) ==========
// Recurring need during Paryushan (user request 2026-09-11/12): a daily
// cross-check list of who gave exact multiples of a set amount (e.g.
// Rs.1800 lots for Sadharan), and separately who gave ABOVE that amount
// but NOT a clean multiple (worth a second look — could be a genuine odd
// amount, or a mis-typed one). Runs entirely on the already-loaded
// reportAllDonations for whichever event is selected, so it's always
// current for that day - no separate data load needed.
let multiFinderRows = [];

function runMultipleFinder() {
  const headVal = document.getElementById('multi-finder-head')?.value || '';
  const amount = parseFloat(document.getElementById('multi-finder-amount')?.value);
  const mode = document.getElementById('multi-finder-mode')?.value || 'multiple';

  if (!amount || amount <= 0) { showToast('Enter a valid amount', 'error'); return; }

  const headFiltered = filterDonationsByHeadValue(headVal);
  const matched = headFiltered.filter(d => {
    const amt = parseFloat(d.amount || 0);
    if (amt <= 0) return false;
    const isMultiple = Math.abs(amt % amount) < 0.005; // float-safe modulo
    return mode === 'multiple' ? isMultiple : (amt > amount && !isMultiple);
  });

  matched.sort((a, b) => {
    const na = resolveReportReceiptNo(a);
    const nb = resolveReportReceiptNo(b);
    if (na === null && nb === null) return new Date(a.created_at) - new Date(b.created_at);
    if (na === null) return 1;
    if (nb === null) return -1;
    return na - nb;
  });

  multiFinderRows = matched.map(d => ({
    name: d.receipt_name || d.donor_name || '—',
    receiptInfo: getDonationReceiptInfo(d),
    date: d.created_at,
    amount: parseFloat(d.amount || 0)
  }));

  renderMultiFinderResults();
}

function renderMultiFinderResults() {
  const el = document.getElementById('multi-finder-results');
  if (!el) return;
  if (multiFinderRows.length === 0) {
    el.innerHTML = `<p style="font-size:13px;color:var(--text-muted);">No matching donations.</p>`;
    return;
  }
  const total = multiFinderRows.reduce((s, r) => s + r.amount, 0);
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
      <div style="font-size:13px;color:var(--text-muted);">${multiFinderRows.length} donation(s) — Total ${formatAmount(total)}</div>
      <button class="btn-sm btn-secondary" onclick="printMultiFinderResults()">🖨 Print</button>
    </div>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>#</th><th>Name</th><th>Receipt No.</th><th>Date</th><th style="text-align:right;">Amount</th></tr></thead>
        <tbody>
          ${multiFinderRows.map((r, i) => `
            <tr>
              <td style="color:var(--text-muted);font-size:11px;">${i + 1}</td>
              <td>${r.name}</td>
              <td style="font-weight:600;color:${r.receiptInfo.pending ? '#ff9800' : 'var(--primary)'};">${r.receiptInfo.label}</td>
              <td style="font-size:12px;">${new Date(r.date).toLocaleDateString('en-IN')}</td>
              <td style="text-align:right;font-weight:600;">₹${r.amount.toLocaleString('en-IN')}</td>
            </tr>
          `).join('')}
          <tr style="font-weight:700;"><td colspan="4">Total</td><td style="text-align:right;">₹${total.toLocaleString('en-IN')}</td></tr>
        </tbody>
      </table>
    </div>
  `;
}

function printMultiFinderResults() {
  if (multiFinderRows.length === 0) { showToast('Nothing to print — run Find first', 'error'); return; }

  const headLabel = document.getElementById('multi-finder-head')?.selectedOptions?.[0]?.textContent || 'All Heads';
  const amount = document.getElementById('multi-finder-amount')?.value;
  const mode = document.getElementById('multi-finder-mode')?.value;
  const modeLabel = mode === 'multiple' ? `Exact multiples of ₹${amount}` : `Above ₹${amount}, not a multiple`;
  const total = multiFinderRows.reduce((s, r) => s + r.amount, 0);

  const rowsHtml = multiFinderRows.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${r.name}</td>
      <td>${r.receiptInfo.label}</td>
      <td>${new Date(r.date).toLocaleDateString('en-IN')}</td>
      <td style="text-align:right;">₹${r.amount.toLocaleString('en-IN')}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${headLabel} — ${modeLabel}</title>
<style>
  body{font-family:Arial,sans-serif;padding:20px;color:#222;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  h2{margin-bottom:2px;}
  table{width:100%;border-collapse:collapse;margin-top:14px;}
  th,td{border:1px solid #999;padding:6px 8px;font-size:12px;text-align:left;}
  th{background:#7B1E3B;color:#fff;}
  tfoot td{font-weight:700;background:#f5f5f5;}
  .btn{margin-top:20px;padding:10px 18px;border:none;border-radius:8px;background:#7B1E3B;color:#fff;font-size:13px;cursor:pointer;}
  @media print{ @page{size:A4;margin:12mm;} .btn{display:none;} }
</style>
</head>
<body>
  <h2>${headLabel}</h2>
  <div style="font-size:12px;color:#555;">${modeLabel} — ${multiFinderRows.length} receipts</div>
  <table>
    <thead><tr><th>#</th><th>Name</th><th>Receipt No.</th><th>Date</th><th style="text-align:right;">Amount</th></tr></thead>
    <tbody>${rowsHtml}<tr><td colspan="4">Total</td><td style="text-align:right;">₹${total.toLocaleString('en-IN')}</td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the report', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// ========== GET HEAD NAME FOR DONATION ==========
function getDonationHeadName(d) {
  if (d.head_type === 'swapna_item' && d.swapna_item_id) {
    // Look in swapna_items table first
    const item = reportSwapnaItems.find(s => s.id === d.swapna_item_id);
    if (item) {
      // Find parent swapna head
      const parent = reportSwapnaTree.find(s => s.id === item.swapna_id);
      if (parent) {
        const grandParent = reportSwapnaTree.find(s => s.id === parent.parent_id);
        if (grandParent) return `${grandParent.name} → ${parent.name} → ${item.name}`;
        return `${parent.name} → ${item.name}`;
      }
      return item.name;
    }
    // Fallback: look in swapna tree
    const sw = reportSwapnaTree.find(s => s.id === d.swapna_item_id);
    if (sw) {
      const parent = reportSwapnaTree.find(s => s.id === sw.parent_id);
      const grandParent = parent ? reportSwapnaTree.find(s => s.id === parent.parent_id) : null;
      if (grandParent) return `${grandParent.name} → ${parent.name} → ${sw.name}`;
      if (parent) return `${parent.name} → ${sw.name}`;
      return sw.name;
    }
  }
  if (d.head_type === 'swapna' && d.swapna_id) {
    const sw = reportSwapnaTree.find(s => s.id === d.swapna_id);
    if (sw) {
      const parent = reportSwapnaTree.find(s => s.id === sw.parent_id);
      const grandParent = parent ? reportSwapnaTree.find(s => s.id === parent.parent_id) : null;
      if (grandParent) return `${grandParent.name} → ${parent.name} → ${sw.name}`;
      if (parent) return `${parent.name} → ${sw.name}`;
      return sw.name;
    }
  }
  if (d.head_type === 'general_head' && d.general_head_id) {
    const gh = reportGeneralHeads.find(h => h.id === d.general_head_id);
    if (gh) {
      const parent = reportGeneralHeads.find(h => h.id === gh.parent_id);
      return parent ? `${parent.name} → ${gh.name}` : gh.name;
    }
  }
  return '—';
}

// ========== GET CATEGORY FOR DONATION (walks up to parent if unset) ==========
function getDonationCategory(d) {
  if (d.head_type === 'swapna_item' && d.swapna_item_id) {
    const item = reportSwapnaItems.find(s => s.id === d.swapna_item_id);
    if (item?.category) return item.category;
    const parent = reportSwapnaTree.find(s => s.id === item?.swapna_id);
    if (parent?.category) return parent.category;
    const grandParent = parent ? reportSwapnaTree.find(s => s.id === parent.parent_id) : null;
    if (grandParent?.category) return grandParent.category;
  }
  if (d.head_type === 'swapna' && d.swapna_id) {
    const sw = reportSwapnaTree.find(s => s.id === d.swapna_id);
    if (sw?.category) return sw.category;
    const parent = sw ? reportSwapnaTree.find(s => s.id === sw.parent_id) : null;
    if (parent?.category) return parent.category;
  }
  if (d.head_type === 'general_head' && d.general_head_id) {
    const gh = reportGeneralHeads.find(h => h.id === d.general_head_id);
    if (gh?.category) return gh.category;
    const parent = gh ? reportGeneralHeads.find(h => h.id === gh.parent_id) : null;
    if (parent?.category) return parent.category;
  }
  return null;
}

// A single receipt can bundle donation lines from several different heads/
// categories (one token per visit, not per item) — so a category's or an
// item's total is made up of PORTIONS of possibly several receipts, and one
// receipt number can appear under several different categories/items at
// once. This resolves, per donation line, which printed receipt it belongs
// to (or "Pending" if not printed yet). Split-allocated tokens are a known
// exception: the split names/amounts are divided by person, not by head, so
// there's no single receipt no. to point back to for one line — every split
// receipt for that token is listed instead, without a false per-line split.
function getDonationReceiptInfo(d) {
  if (d.receipt_no) return { label: formatReceiptNo(reportOrgPrefix, d.receipt_no), pending: false };
  if (d._receipt?.receipt_no) return { label: formatReceiptNo(reportOrgPrefix, d._receipt.receipt_no), pending: false };
  if (d.token_id) {
    const t = reportTokenMap[d.token_id];
    if (t) {
      if (t.receipt_no) return { label: formatReceiptNo(reportOrgPrefix, t.receipt_no), pending: false };
      const allSplits = reportSplitsByToken[t.id] || [];
      const printedSplits = allSplits.filter(s => s.receipt_no);
      if (printedSplits.length) {
        const remaining = allSplits.length - printedSplits.length;
        return { label: 'Split: ' + printedSplits.map(s => formatReceiptNo(reportOrgPrefix, s.receipt_no)).join(', ') + (remaining > 0 ? ` (+${remaining} not yet printed)` : ''), pending: false, isSplit: true };
      }
      // status 'allocated' means the token has already been divided by name
      // and the split amounts add up to the full total (readSplitRows()
      // enforces that) — the money side is settled, only the paper for
      // each named share hasn't been printed yet. Worded separately from a
      // token that hasn't even been split yet, so "pending" here reads as
      // "needs printing" rather than "payment not received" (user
      // confusion 2026-09-16 — the Received amount can already show fully
      // paid on a line whose receipt still says "Pending print").
      if (t.status === 'allocated') return { label: 'Split — pending print', pending: true };
      return { label: 'Pending print', pending: true };
    }
  }
  return { label: '—', pending: true };
}

function toggleSummaryRow(rowId) {
  expandedSummaryRows[rowId] = !expandedSummaryRows[rowId];
  if (rowId.startsWith('cat-')) renderCategorySummary();
  else renderItemWiseSummary();
}

// Shared renderer for both the 8-category summary and the item-wise summary
// — each row expands in place to list the donations that make up its total,
// with the receipt no. each one was actually printed under. The whole
// table itself also starts collapsed behind sectionKey's header (see
// reportSectionCollapsed above) since most Reports visits don't need it
// open — only the count badge (rows with any entered amount) shows without
// expanding.
// groupByHead (Category-wise Summary only — Item-wise is already single-head,
// no grouping needed) renders each main head as a centered banner row — its
// total is the WHOLE category (itself plus every sub-head under it, exactly
// as computed) — and, when expanded, breaks the donations down by sub-head
// first (each a side-indented subtotal row) before listing donors under
// each. Previously every donor under a category was one flat list with no
// indication of which of the category's several sub-heads they belonged
// to, which made it hard to tell the main head's own direct donations
// apart from its sub-heads (user request 2026-09-19).
function renderExpandableSummaryTable(containerId, titleHTML, rows, colLabel, printFnName, printDetailedFnName, sectionKey, groupByHead) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (rows.length === 0) { el.innerHTML = ''; return; }

  const activeCount = rows.filter(r => r.entered > 0).length;
  const collapsed = reportSectionCollapsed[sectionKey];

  const donorRow = (d, di) => {
    const rec = getDonationReceiptInfo(d);
    return `<tr>
      <td style="font-size:11px;color:var(--text-muted);">${di + 1}</td>
      <td style="font-size:12px;">${d.receipt_name || d.donor_name || '—'}</td>
      <td style="text-align:right;font-size:12px;">₹${parseFloat(d.amount || 0).toLocaleString('en-IN')}</td>
      <td style="font-size:12px;font-weight:600;${rec.pending ? 'color:#ff9800;' : 'color:var(--primary);'}">${rec.label}</td>
    </tr>`;
  };

  const detailHtml = r => {
    if (r.lines.length === 0) return `<div style="font-size:12px;color:var(--text-muted);padding:6px 4px;">No donations yet.</div>`;

    if (!groupByHead) {
      return `<table class="data-table" style="width:100%;background:#faf9f7;">
        <thead><tr><th style="width:26px;">#</th><th>Name</th><th style="text-align:right;">Amount</th><th>Receipt No.</th></tr></thead>
        <tbody>${r.lines.map(donorRow).join('')}</tbody>
      </table>`;
    }

    const order = [];
    const byHead = {};
    r.lines.forEach(d => {
      const h = getDirectHeadNameForGrouping(d) || '—';
      if (!byHead[h]) { byHead[h] = []; order.push(h); }
      byHead[h].push(d);
    });
    return order.map(h => {
      const groupLines = byHead[h];
      const subtotal = groupLines.reduce((s, d) => s + parseFloat(d.amount || 0), 0);
      const isDirect = h === r.name;
      return `
        <div style="margin:${order.indexOf(h) === 0 ? '0' : '10px'} 0 4px 8px;padding:6px 10px;background:#f3ece0;border-left:3px solid var(--accent);display:flex;justify-content:space-between;font-size:12.5px;font-weight:700;color:var(--primary);">
          <span>${h}${isDirect ? ' <span style="font-weight:400;color:var(--text-muted);">(main head — direct)</span>' : ''}</span>
          <span>₹${subtotal.toLocaleString('en-IN')}</span>
        </div>
        <table class="data-table" style="width:100%;background:#faf9f7;margin-left:8px;">
          <thead><tr><th style="width:26px;">#</th><th>Name</th><th style="text-align:right;">Amount</th><th>Receipt No.</th></tr></thead>
          <tbody>${groupLines.map(donorRow).join('')}</tbody>
        </table>`;
    }).join('');
  };

  el.innerHTML = `
    <div class="card">
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;cursor:pointer;" onclick="toggleReportSection('${sectionKey}')">
        <span><span id="rpt-chevron-${sectionKey}">${collapsed ? '▸' : '▾'}</span> ${titleHTML} <span id="rpt-count-${sectionKey}" style="font-size:11px;font-weight:600;color:var(--text-muted);">${activeCount > 0 ? `(${activeCount})` : ''}</span></span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;" onclick="event.stopPropagation();">
          ${printFnName ? `<button class="btn-sm btn-secondary" onclick="${printFnName}()">🖨 Totals Only</button>` : ''}
          ${printDetailedFnName ? `<button class="btn-sm btn-secondary" onclick="${printDetailedFnName}()">🖨 With Receipt Nos</button>` : ''}
        </div>
      </div>
      <div id="rpt-body-${sectionKey}" style="display:${collapsed ? 'none' : 'block'};overflow-x:auto;">
        <table class="data-table">
          ${groupByHead ? '' : `<thead><tr><th style="width:30px;">Sr.</th><th style="width:20px;"></th><th>${colLabel}</th><th style="text-align:right;">Entered</th><th style="text-align:right;">Received</th></tr></thead>`}
          <tbody>
            ${rows.map((r, i) => {
              const isOpen = !!expandedSummaryRows[r.rowId];
              const headerRow = groupByHead ? `
                <tr style="cursor:pointer;" onclick="toggleSummaryRow('${r.rowId}')">
                  <td colspan="5" style="padding:0;">
                    <div style="background:var(--primary);color:#fff;padding:10px 14px;text-align:center;">
                      <div style="font-weight:800;font-size:15px;letter-spacing:0.3px;">${isOpen ? '▾' : '▸'} ${i + 1}. ${r.name}</div>
                      <div style="font-size:12px;font-weight:600;opacity:.92;margin-top:3px;">Entered ₹${r.entered.toLocaleString('en-IN')} &nbsp;·&nbsp; Received ₹${r.received.toLocaleString('en-IN')}</div>
                    </div>
                  </td>
                </tr>` : `
                <tr style="cursor:pointer;" onclick="toggleSummaryRow('${r.rowId}')">
                  <td style="color:var(--text-muted);font-size:11px;">${i + 1}</td>
                  <td style="color:var(--text-muted);">${isOpen ? '▾' : '▸'}</td>
                  <td>${r.name}</td>
                  <td style="text-align:right;">₹${r.entered.toLocaleString('en-IN')}</td>
                  <td style="text-align:right;color:#4CAF50;">₹${r.received.toLocaleString('en-IN')}</td>
                </tr>`;
              return `
                ${headerRow}
                ${isOpen ? `
                <tr>
                  <td></td>
                  <td></td>
                  <td colspan="3" style="padding:0 0 10px 0;">
                    ${detailHtml(r)}
                  </td>
                </tr>` : ''}
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// ========== CATEGORY-WISE SUMMARY (8 fixed categories) ==========
function renderCategorySummary() {
  const CATEGORY_ORDER = DR_CATEGORIES; // shared with Heads Setup — keeps order + Gujarati text in sync

  const byCat = {};
  reportAllDonations.forEach(d => {
    const cat = getDonationCategory(d) || 'Uncategorized';
    if (!byCat[cat]) byCat[cat] = [];
    byCat[cat].push(d);
  });

  const keys = [...CATEGORY_ORDER, ...Object.keys(byCat).filter(k => !CATEGORY_ORDER.includes(k))];
  const rows = keys.map(cat => {
    const lines = byCat[cat] || [];
    return {
      rowId: 'cat-' + cat.replace(/[^a-zA-Z0-9]/g, '_'),
      name: cat,
      entered: lines.reduce((s, d) => s + parseFloat(d.amount || 0), 0),
      received: lines.reduce((s, d) => s + parseFloat(d.received_amount || 0), 0),
      lines
    };
  }).filter(r => r.name !== 'Uncategorized' || r.lines.length > 0);

  categorySummaryRows = rows;
  renderExpandableSummaryTable('category-summary-container', '📂 Category-wise Summary (8 Khate)', rows, 'Category', 'printCategorySummary', 'printCategorySummaryDetailed', 'category', true);
}

// ========== ITEM-WISE SUMMARY (every head/item in the Master List) ==========
function buildMasterItemList() {
  const items = [];

  reportGeneralHeads.forEach(h => {
    const parent = reportGeneralHeads.find(p => p.id === h.parent_id);
    if (parent) return; // only leaf-most level shown as its own row to avoid duplicate parent+child totals
    const children = reportGeneralHeads.filter(c => c.parent_id === h.id);
    if (children.length === 0) {
      items.push({ key: `gh_${h.id}`, name: h.name, match: d => d.head_type === 'general_head' && d.general_head_id === h.id });
    } else {
      children.forEach(c => items.push({ key: `gh_${c.id}`, name: `${h.name} → ${c.name}`, match: d => d.head_type === 'general_head' && d.general_head_id === c.id }));
    }
  });

  reportSwapnaItems.forEach(item => {
    const parent = reportSwapnaTree.find(s => s.id === item.swapna_id);
    const grandParent = parent ? reportSwapnaTree.find(s => s.id === parent.parent_id) : null;
    const name = grandParent ? `${grandParent.name} → ${parent.name} → ${item.name}` : parent ? `${parent.name} → ${item.name}` : item.name;
    items.push({ key: `si_${item.id}`, name, match: d => d.head_type === 'swapna_item' && d.swapna_item_id === item.id });
  });

  // Swapna heads/children that take donations directly (no sub-items under them)
  reportSwapnaTree.forEach(s => {
    const hasChildren = reportSwapnaTree.some(c => c.parent_id === s.id);
    const hasItems = reportSwapnaItems.some(i => i.swapna_id === s.id);
    if (hasChildren || hasItems) return;
    const parent = reportSwapnaTree.find(p => p.id === s.parent_id);
    const name = parent ? `${parent.name} → ${s.name}` : s.name;
    items.push({ key: `sw_${s.id}`, name, match: d => d.head_type === 'swapna' && d.swapna_id === s.id });
  });

  return items;
}

function renderItemWiseSummary() {
  const masterItems = buildMasterItemList();
  const rows = masterItems.map(mi => {
    const lines = reportAllDonations.filter(mi.match);
    return {
      rowId: 'item-' + mi.key,
      name: mi.name,
      entered: lines.reduce((s, d) => s + parseFloat(d.amount || 0), 0),
      received: lines.reduce((s, d) => s + parseFloat(d.received_amount || 0), 0),
      lines
    };
  });

  itemSummaryRows = rows;
  renderExpandableSummaryTable('item-summary-container', '📋 Item-wise Summary (Master List)', rows, 'Head / Item', 'printItemWiseSummary', 'printItemWiseSummaryDetailed', 'item');
}

// ========== GET STATUS ==========
function getDonationStatus(d) {
  if (!d.received_amount && d.received_amount !== 0) {
    return { label: 'PENDING', color: '#ff9800', bg: '#FFF8E1' };
  }
  const entered = parseFloat(d.amount || 0);
  const received = parseFloat(d.received_amount || 0);
  if (received === entered && d.receipt_id) {
    return { label: 'VERIFIED', color: '#4CAF50', bg: '#E8F5E9' };
  }
  if (received === entered && !d.receipt_id) {
    return { label: 'AMT MATCHED', color: '#2196F3', bg: '#E3F2FD' };
  }
  return { label: 'MISMATCH', color: '#f44336', bg: '#FFEBEE' };
}

// Raw receipt number (not the formatted "prefix+no" label) for sorting —
// same resolution order getDonationReceiptInfo() uses for display: the
// donation's own receipt_no, the legacy dr_receipts link, then its token's
// receipt_no, then the lowest receipt_no among its token's splits.
function resolveReportReceiptNo(d) {
  if (d.receipt_no) return d.receipt_no;
  if (d._receipt?.receipt_no) return d._receipt.receipt_no;
  if (d.token_id) {
    const t = reportTokenMap[d.token_id];
    if (t?.receipt_no) return t.receipt_no;
    const splits = (reportSplitsByToken[d.token_id] || []).filter(s => s.receipt_no);
    if (splits.length) return Math.min(...splits.map(s => s.receipt_no));
  }
  return null;
}

// ========== RENDER TABLE ==========
function renderReportTable(donations) {
  const el = document.getElementById('report-table-container');
  setRptCount('table', donations ? donations.length : 0);
  if (!donations || donations.length === 0) {
    el.innerHTML = `<div class="empty-state" style="padding:30px;text-align:center;">
      <div style="font-size:36px;">📭</div>
      <p style="color:var(--text-muted);">No donations found.</p>
    </div>`;
    return;
  }

  // Sorted by real receipt number so the # column matches what's written on
  // paper — raw insertion order (the old behavior) has no relationship to
  // receipt number once back-entries get typed out of paper-slip order, or
  // dates get corrected later (both already happened here). Rows with no
  // receipt number yet (still pending) sort last, by date.
  donations = [...donations].sort((a, b) => {
    const na = resolveReportReceiptNo(a);
    const nb = resolveReportReceiptNo(b);
    if (na === null && nb === null) return new Date(a.created_at) - new Date(b.created_at);
    if (na === null) return 1;
    if (nb === null) return -1;
    return na - nb;
  });

  el.innerHTML = `
    <table class="data-table" style="min-width:800px;">
      <thead>
        <tr>
          <th>#</th>
          <th>Donor Name</th>
          <th>Phone</th>
          <th>Family</th>
          <th>Head</th>
          <th>Amt Entered</th>
          <th>Amt Received</th>
          <th>Status</th>
          <th>Receipt No</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${donations.map((d, i) => {
          const status = getDonationStatus(d);
          const headName = getDonationHeadName(d);
          const receiptInfo = getDonationReceiptInfo(d);
          return `
            <tr style="background:${status.bg};">
              <td style="color:var(--text-muted);font-size:11px;">${i + 1}</td>
              <td><strong>${d.donor_name || '—'}</strong>${d.receipt_name && d.receipt_name !== d.donor_name ? `<div style="font-size:10px;color:var(--text-muted);">Receipt: ${d.receipt_name}</div>` : ''}</td>
              <td style="font-size:12px;">${d.phone || '—'}</td>
              <td style="font-size:12px;">${d.family_no || '—'}</td>
              <td style="font-size:11px;max-width:200px;word-break:break-word;">${headName}</td>
              <td><strong>₹${parseFloat(d.amount || 0).toLocaleString('en-IN')}</strong>${d.mun_qty ? `<div style="font-size:11px;color:var(--text-muted);">${d.mun_qty} mun</div>` : ''}</td>
              <td>
                ${isAdmin() ? `
                  <div style="display:flex;align-items:center;gap:4px;">
                    <input type="number" 
                      value="${d.received_amount || ''}" 
                      placeholder="0"
                      min="0"
                      style="width:80px;padding:4px 6px;border:1.5px solid var(--border);border-radius:6px;font-size:13px;font-weight:600;"
                      onchange="saveReceivedAmount('${d.id}', this.value)"
                    />
                  </div>
                ` : `₹${parseFloat(d.received_amount || 0).toLocaleString('en-IN')}`}
              </td>
              <td>
                <span style="background:${status.color};color:white;padding:3px 8px;border-radius:12px;font-size:11px;font-weight:700;white-space:nowrap;">
                  ${status.label}
                </span>
              </td>
              <td style="font-size:12px;font-weight:600;color:${receiptInfo.pending ? '#ff9800' : 'var(--primary)'};">${receiptInfo.label}</td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  ${!receiptInfo.pending ? `
                    <button class="btn-sm btn-secondary" onclick="showDonationReceipt('${d.id}')" title="View Receipt">🧾</button>
                  ` : `
                    <button class="btn-sm btn-primary" onclick="processReportRow('${d.id}')" title="Generate Receipt & WhatsApp">✅</button>
                  `}
                  ${d.phone ? `
                    <button class="btn-sm" style="background:#25D366;color:white;" onclick="whatsappReportRow('${d.id}')" title="WhatsApp">📲</button>
                  ` : ''}
                </div>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

// ========== SAVE RECEIVED AMOUNT ==========
async function saveReceivedAmount(donationId, value) {
  const amount = value === '' ? null : parseFloat(value);
  const { error } = await db.from('dr_donations')
    .update({ received_amount: amount })
    .eq('id', donationId)
    .eq('org_id', currentOrgId);

  if (error) {
    showToast('Error saving: ' + error.message, 'error');
    return;
  }

  // Update local data
  const d = reportAllDonations.find(x => x.id === donationId);
  if (d) d.received_amount = amount;

  showToast('✅ Amount saved!', 'success');

  // Re-render table to update status color
  await loadReport();
}

// ========== PROCESS ROW (Generate Receipt + WhatsApp) ==========
async function processReportRow(donationId) {
  const d = reportAllDonations.find(x => x.id === donationId);
  if (!d) return;

  const status = getDonationStatus(d);
  if (status.label === 'PENDING') {
    showToast('Please enter received amount first', 'error');
    return;
  }
  if (status.label === 'MISMATCH') {
    if (!confirm(`Amount mismatch!\nEntered: ₹${d.amount}\nReceived: ₹${d.received_amount}\n\nProceed and generate receipt for ₹${d.received_amount}?`)) return;
  }

  // Generate receipt
  showToast('Generating receipt...', 'success');
  await showDonationReceipt(donationId);

  // Open WhatsApp if phone exists
  if (d.phone) {
    setTimeout(() => {
      whatsappReportRow(donationId);
    }, 1500);
  }
}

// ========== WHATSAPP ROW ==========
function whatsappReportRow(donationId) {
  const d = reportAllDonations.find(x => x.id === donationId);
  if (!d) return;

  const headName = getDonationHeadName(d);
  const isPending = getDonationStatus(d).label === 'PENDING';
  const msg = isPending
    ? `🛕 *Derasar Boli - Pending Donation*\n\n` +
      `👤 Donor: ${d.donor_name || '—'}\n` +
      `🏠 Family No: ${d.family_no || '—'}\n` +
      `📋 Head: ${headName}\n` +
      `💰 Amount Pledged: ₹${parseFloat(d.amount || 0).toLocaleString('en-IN')}${d.mun_qty ? ' (' + d.mun_qty + ' mun)' : ''}\n` +
      `⏳ Payment Pending — kindly complete at your earliest convenience.\n\n` +
      `🙏 Jai Jinendra`
    : `🛕 *Derasar Boli - Donation Confirmation*\n\n` +
      `👤 Donor: ${d.donor_name || '—'}\n` +
      `🏠 Family No: ${d.family_no || '—'}\n` +
      `📋 Head: ${headName}\n` +
      `💰 Amount: ₹${parseFloat(d.amount || 0).toLocaleString('en-IN')}${d.mun_qty ? ' (' + d.mun_qty + ' mun)' : ''}\n` +
      `✅ Payment Received\n\n` +
      `🙏 Jai Jinendra`;

  const phone = d.phone ? '91' + d.phone : '';
  const url = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  window.open(url, '_blank');
}

// ========== EXCEL DOWNLOAD ==========
async function downloadExcelReport() {
  if (typeof XLSX === 'undefined') {
    showToast('Excel library not loaded. Check internet connection.', 'error');
    return;
  }

  showToast('Preparing Excel...', 'success');

  const wb = XLSX.utils.book_new();

  // Helper: style cells
  const headerStyle = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '7B3F00' } }, alignment: { horizontal: 'center' } };
  const totalStyle  = { font: { bold: true }, fill: { fgColor: { rgb: 'FFF4E0' } } };
  const lockedStyle = { fill: { fgColor: { rgb: 'EEEEEE' } }, protection: { locked: true } };

  // Helper: build a head sheet and return { sheetName, entered, received, pending, verified, mismatch }
  function buildHeadSheet(wb, sheetLabel, donations) {
    const rows = [
      ['#', 'Donor Name', 'Phone', 'Family No', 'Head / Sub-head', 'Amt Entered (₹)', 'Amt Received (₹)\n[Enter in App only]', 'Status', 'Receipt No', 'Mun Qty']
    ];
    donations.forEach((d, i) => {
      const status = getDonationStatus(d);
      const receiptNo = d._receipt ? d._receipt.receipt_no : '';
      rows.push([
        i + 1,
        d.donor_name || '',
        d.phone || '',
        d.family_no || '',
        getDonationHeadName(d),
        parseFloat(d.amount || 0),
        parseFloat(d.received_amount || 0),
        status.label,
        receiptNo,
        d.mun_qty || ''
      ]);
    });

    const entered  = donations.reduce((s, d) => s + parseFloat(d.amount || 0), 0);
    const received = donations.reduce((s, d) => s + parseFloat(d.received_amount || 0), 0);
    const pending  = donations.filter(d => !d.received_amount && d.received_amount !== 0).length;
    const verified = donations.filter(d => d.received_amount && parseFloat(d.received_amount) === parseFloat(d.amount) && d.receipt_id).length;
    const mismatch = donations.filter(d => d.received_amount && parseFloat(d.received_amount) !== parseFloat(d.amount)).length;

    if (donations.length > 0) {
      rows.push([]);
      rows.push(['', 'TOTAL', '', '', '', entered, received, '', '', '']);
    }

    const safeName = sheetLabel.substring(0, 28).replace(/[\\\/\?\*\[\]]/g, '').trim() || 'Sheet';
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:4},{wch:22},{wch:13},{wch:10},{wch:42},{wch:16},{wch:20},{wch:12},{wch:14},{wch:10}];

    // Mark Amt Received column (col G = index 6) as grey/locked visually
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let R = 1; R <= range.e.r; R++) {
      const cellAddr = XLSX.utils.encode_cell({ r: R, c: 6 });
      if (ws[cellAddr]) {
        ws[cellAddr].s = lockedStyle;
      }
    }

    XLSX.utils.book_append_sheet(wb, ws, safeName);
    return { sheetName: safeName, entered, received, pending, verified, mismatch };
  }

  // ---- Build all head sheets and collect index data ----
  const indexRows = [];

  // Swapna heads
  const mainSwapnaHeads = reportSwapnaTree.filter(s => !s.parent_id).sort((a,b) => (a.sort_order||0)-(b.sort_order||0));
  mainSwapnaHeads.forEach(mainHead => {
    const descendantSwapnaIds = getSwapnaDescendants(mainHead.id);
    const descendantItemIds = reportSwapnaItems
      .filter(item => descendantSwapnaIds.includes(item.swapna_id))
      .map(item => item.id);
    const filtered = reportAllDonations.filter(d =>
      (d.swapna_id && descendantSwapnaIds.includes(d.swapna_id)) ||
      (d.swapna_item_id && descendantItemIds.includes(d.swapna_item_id))
    );
    const result = buildHeadSheet(wb, mainHead.name, filtered);
    indexRows.push(result);
  });

  // General heads
  const mainGeneralHeads = reportGeneralHeads.filter(h => !h.parent_id).sort((a,b) => (a.display_order||0)-(b.display_order||0));
  mainGeneralHeads.forEach(mainHead => {
    const subIds = reportGeneralHeads
      .filter(h => h.parent_id === mainHead.id || h.id === mainHead.id)
      .map(h => h.id);
    const filtered = reportAllDonations.filter(d =>
      d.general_head_id && subIds.includes(d.general_head_id)
    );
    if (filtered.length === 0) return;
    const label = 'Gen - ' + mainHead.name;
    const result = buildHeadSheet(wb, label, filtered);
    indexRows.push(result);
  });

  // Category sheets (a donation's category, or "Uncategorized" if its head has none set)
  DR_CATEGORIES.concat(['Uncategorized']).forEach(cat => {
    const filtered = reportAllDonations.filter(d => (getDonationCategory(d) || 'Uncategorized') === cat);
    if (filtered.length === 0) return;
    const result = buildHeadSheet(wb, 'Cat - ' + cat, filtered);
    indexRows.push(result);
  });

  // ---- All Donations Sheet ----
  const allRows = [
    ['#', 'Donor Name', 'Phone', 'Family No', 'Head Type', 'Head / Sub-head', 'Amt Entered (₹)', 'Amt Received (₹)\n[Enter in App only]', 'Status', 'Receipt No', 'Date', 'Mun Qty']
  ];
  reportAllDonations.forEach((d, i) => {
    const status = getDonationStatus(d);
    const receiptNo = d._receipt ? d._receipt.receipt_no : '';
    allRows.push([
      i + 1,
      d.donor_name || '',
      d.phone || '',
      d.family_no || '',
      d.head_type === 'swapna_item' || d.head_type === 'swapna' ? 'Paryushan' : 'General',
      getDonationHeadName(d),
      parseFloat(d.amount || 0),
      parseFloat(d.received_amount || 0),
      status.label,
      receiptNo,
      new Date(d.created_at).toLocaleDateString('en-IN'),
      d.mun_qty || ''
    ]);
  });
  // Total row
  allRows.push([]);
  allRows.push(['', 'GRAND TOTAL', '', '', '', '',
    reportAllDonations.reduce((s,d) => s + parseFloat(d.amount||0), 0),
    reportAllDonations.reduce((s,d) => s + parseFloat(d.received_amount||0), 0),
    '', '', '', ''
  ]);

  const allWs = XLSX.utils.aoa_to_sheet(allRows);
  allWs['!cols'] = [{wch:4},{wch:22},{wch:13},{wch:10},{wch:10},{wch:42},{wch:16},{wch:20},{wch:12},{wch:14},{wch:12},{wch:10}];
  // Grey out Amt Received col (col H = index 7)
  const allRange = XLSX.utils.decode_range(allWs['!ref'] || 'A1');
  for (let R = 1; R <= allRange.e.r; R++) {
    const cellAddr = XLSX.utils.encode_cell({ r: R, c: 7 });
    if (allWs[cellAddr]) allWs[cellAddr].s = lockedStyle;
  }
  XLSX.utils.book_append_sheet(wb, allWs, 'All Donations');

  // ---- INDEX Sheet (first sheet) ----
  const totalEntered  = reportAllDonations.reduce((s,d) => s + parseFloat(d.amount||0), 0);
  const totalReceived = reportAllDonations.reduce((s,d) => s + parseFloat(d.received_amount||0), 0);
  const totalPending  = reportAllDonations.filter(d => !d.received_amount && d.received_amount !== 0).length;
  const totalVerified = reportAllDonations.filter(d => d.received_amount && parseFloat(d.received_amount) === parseFloat(d.amount) && d.receipt_id).length;
  const totalMismatch = reportAllDonations.filter(d => d.received_amount && parseFloat(d.received_amount) !== parseFloat(d.amount)).length;

  const eventName = 'All Donations';

  const idxData = [
    ['🛕 Derasar Boli - ' + eventName],
    ['Generated on: ' + new Date().toLocaleString('en-IN')],
    ['⚠️ Amt Received column is READ ONLY — Enter amounts in the App only'],
    [],
    ['', 'Head Name', 'Amt Entered (₹)', 'Amt Received (₹)', 'Pending', 'Verified', 'Mismatch', 'Click to Open'],
  ];

  indexRows.forEach((row, i) => {
    idxData.push([
      i + 1,
      row.sheetName,
      row.entered,
      row.received,
      row.pending,
      row.verified,
      row.mismatch,
      { f: `HYPERLINK("#'${row.sheetName}'!A1","→ Go to Sheet")` }
    ]);
  });

  // Also add All Donations link
  idxData.push([
    '',
    'ALL DONATIONS (Full List)',
    totalEntered,
    totalReceived,
    totalPending,
    totalVerified,
    totalMismatch,
    { f: `HYPERLINK("#'All Donations'!A1","→ Go to Sheet")` }
  ]);

  idxData.push([]);
  idxData.push(['', 'GRAND TOTAL', totalEntered, totalReceived, totalPending, totalVerified, totalMismatch, '']);

  const idxWs = XLSX.utils.aoa_to_sheet(idxData);
  idxWs['!cols'] = [{wch:4},{wch:42},{wch:16},{wch:16},{wch:10},{wch:10},{wch:10},{wch:16}];

  // Insert Index as FIRST sheet
  wb.SheetNames.unshift('Index');
  wb.Sheets['Index'] = idxWs;

  // Download
  const fileName = `DerasarBoli_${eventName.replace(/\s+/g,'_')}_${new Date().toISOString().slice(0,10)}.xlsx`;
  XLSX.writeFile(wb, fileName);
  showToast('✅ Excel downloaded!', 'success');
}

// ==========================================
// RECEIPT REGISTER — date-range audit list across every issued receipt
// (dr_receipt_tokens combined receipts, dr_token_splits split-name
// receipts, and any legacy dr_donations single-line receipts), all
// sharing one numbering sequence, sorted by receipt number so a missing
// or duplicated number is immediately visible.
// ==========================================

function receiptRegisterSectionHTML() {
  return `
    <div class="card">
      <div class="card-title">🔒 Entry Lock</div>
      <div id="lock-control-container"><p style="font-size:13px;color:var(--text-muted);">Loading...</p></div>
    </div>
    <div class="card">
      <div class="card-title">🧾 Receipt Register</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px;">
        <div class="form-group" style="margin-bottom:0;">
          <label>From</label>
          <input type="date" id="register-from" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>To</label>
          <input type="date" id="register-to" />
        </div>
        <button class="btn-primary btn-sm" onclick="loadReceiptRegister()">Load</button>
        <button class="btn-sm btn-secondary" onclick="downloadReceiptRegisterExcel()">⬇️ Excel</button>
        <button class="btn-sm btn-secondary" onclick="printReceiptRegister()">🖨 Print All</button>
      </div>
      <div id="register-table-container"><p style="color:var(--text-muted);font-size:13px;">Pick a date range and click Load.</p></div>
    </div>
    <div class="card">
      <div class="card-title">🖨 Bulk Print Receipts by No.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;">
        <div class="form-group" style="margin-bottom:0;">
          <label>From Receipt No.</label>
          <input type="number" id="bulk-print-from" min="1" style="width:110px;" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>To Receipt No.</label>
          <input type="number" id="bulk-print-to" min="1" style="width:110px;" />
        </div>
        <button class="btn-primary btn-sm" onclick="printReceiptRangeByNoClick()">🖨 Print All in Range</button>
      </div>
      <p style="font-size:11px;color:var(--text-muted);margin-top:6px;">Opens every real receipt in this number range as ONE combined print job — one print dialog, instead of opening each one individually. Useful for catching up on a batch of back-entries (e.g. #1–37).</p>
    </div>
  `;
}

function initReceiptRegisterDates() {
  const fromEl = document.getElementById('register-from');
  const toEl = document.getElementById('register-to');
  if (!fromEl || !toEl || fromEl.value) return; // don't clobber a range the admin already picked
  const today = new Date().toISOString().slice(0, 10);
  fromEl.value = today;
  toEl.value = today;
}

async function loadReceiptRegister() {
  const fromDate = document.getElementById('register-from')?.value;
  const toDate = document.getElementById('register-to')?.value;
  if (!fromDate || !toDate) { showToast('Select a from and to date', 'error'); return; }

  const fromTs = new Date(fromDate + 'T00:00:00').toISOString();
  const toTs = new Date(toDate + 'T23:59:59.999').toISOString();

  // A row whose receipt_no_assigned_at is somehow null (e.g. an early
  // back-entry from before that column was consistently set — real
  // incident 2026-09-09, receipts #1/#2) would otherwise fail BOTH sides
  // of a plain gte/lte range check and become permanently invisible in
  // the Register no matter what dates are picked, with no error to
  // explain why. Falls back to created_at for exactly those rows so a
  // gap like that surfaces instead of silently hiding a real receipt.
  const orFilter = `and(receipt_no_assigned_at.gte.${fromTs},receipt_no_assigned_at.lte.${toTs}),and(receipt_no_assigned_at.is.null,created_at.gte.${fromTs},created_at.lte.${toTs})`;

  const registerResults = await Promise.all([
    db.from('dr_receipt_tokens').select('id, receipt_no, receipt_no_assigned_at, created_at, payer_name, total_amount, payment_mode, status')
      .eq('org_id', currentOrgId).not('receipt_no', 'is', null).or(orFilter),
    db.from('dr_token_splits').select('id, receipt_no, receipt_no_assigned_at, created_at, name, amount, payment_mode')
      .eq('org_id', currentOrgId).not('receipt_no', 'is', null).or(orFilter),
    db.from('dr_donations').select('id, receipt_no, receipt_no_assigned_at, created_at, donor_name, receipt_name, amount, payment_mode')
      .eq('org_id', currentOrgId).not('receipt_no', 'is', null).or(orFilter)
  ]);
  const registerFirstError = registerResults.find(r => r.error)?.error;
  if (registerFirstError) {
    registerRows = null;
    const el = document.getElementById('register-table-container');
    if (el) el.innerHTML = `<p style="color:var(--err);font-size:13px;">Could not load the Receipt Register (${registerFirstError.message}) - please try again. This is NOT "no receipts in this range", do not trust any gap/total shown until this reloads successfully.</p>`;
    return;
  }
  const [{ data: tokens }, { data: splits }, { data: donations }] = registerResults;

  registerRows = [
    // A token with status='allocated' has already been split — its real
    // receipts are the dr_token_splits rows below, also in this list. A
    // receipt_no on the token ITSELF at that point only exists because of
    // the already-split-token bug fixed 2026-09-16 (see buildTokenReceiptBlock
    // in receipt.js) — the number stays valid since real paper was printed
    // for it (real case: token #199 / receipt #283), but its amount must be
    // zeroed here or the register's cash/online totals double-count money
    // already covered by the split receipts.
    //
    // A token with status='cancelled' still carries its receipt_no and
    // total_amount on the row (cancelToken() never deletes the token, only
    // flags it) — real incident: receipt #308 counted in full toward cash
    // even though it was cancelled. Zeroed here the same way, with its own
    // label so the number's audit trail stays visible instead of vanishing.
    ...(tokens || []).map(t => {
      const isDuplicate = t.status === 'allocated';
      const isCancelled = t.status === 'cancelled';
      return {
        receiptNo: t.receipt_no, date: t.receipt_no_assigned_at || t.created_at,
        name: t.payer_name + (isDuplicate ? ' ⚠ DUPLICATE — already split, see other receipts for this payer' : '') + (isCancelled ? ' ⚠ CANCELLED' : ''),
        amount: (isDuplicate || isCancelled) ? 0 : parseFloat(t.total_amount),
        source: 'Token', sourceId: t.id, mode: t.payment_mode || 'cash',
        voidable: !isDuplicate && !isCancelled
      };
    }),
    ...(splits || []).map(s => ({ receiptNo: s.receipt_no, date: s.receipt_no_assigned_at || s.created_at, name: s.name, amount: parseFloat(s.amount), source: 'Split', sourceId: s.id, mode: s.payment_mode || 'cash' })),
    ...(donations || []).map(d => ({ receiptNo: d.receipt_no, date: d.receipt_no_assigned_at || d.created_at, name: d.receipt_name || d.donor_name, amount: parseFloat(d.amount), source: 'Donation', sourceId: d.id, mode: d.payment_mode || 'cash' }))
  ].sort((a, b) => a.receiptNo - b.receiptNo);

  renderReceiptRegisterTable();
}

function renderReceiptRegisterTable() {
  const el = document.getElementById('register-table-container');
  if (!el) return;

  if (registerRows.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No receipts in this range.</p>`;
    return;
  }

  let gapWarning = '';
  for (let i = 1; i < registerRows.length; i++) {
    if (registerRows[i].receiptNo !== registerRows[i - 1].receiptNo + 1) {
      gapWarning = `<p style="color:var(--danger);font-size:12px;font-weight:600;margin-bottom:8px;">⚠ Gap in sequence: #${registerRows[i - 1].receiptNo} → #${registerRows[i].receiptNo}</p>`;
      break;
    }
  }

  const total = registerRows.reduce((s, r) => s + r.amount, 0);
  const cashTotal = registerRows.filter(r => r.mode !== 'online').reduce((s, r) => s + r.amount, 0);
  const onlineTotal = registerRows.filter(r => r.mode === 'online').reduce((s, r) => s + r.amount, 0);

  el.innerHTML = `
    ${gapWarning}
    <div class="total-grid" style="margin-bottom:12px;">
      <div class="total-card">
        <div class="head-name">💵 Cash — to match cash box</div>
        <div class="total-amount">${formatAmount(cashTotal)}</div>
      </div>
      <div class="total-card">
        <div class="head-name">📱 Online</div>
        <div class="total-amount">${formatAmount(onlineTotal)}</div>
      </div>
    </div>
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>Receipt No.</th><th>Date</th><th>Name</th><th style="text-align:right;">💵 Cash Amt</th><th style="text-align:right;">📱 Online Amt</th><th>Source</th><th>Actions</th></tr></thead>
        <tbody>
          ${registerRows.map(r => `
            <tr>
              <td><strong>${r.receiptNo}</strong></td>
              <td style="font-size:12px;">${new Date(r.date).toLocaleDateString('en-IN')}</td>
              <td>${r.name}</td>
              <td style="text-align:right;">${r.mode === 'online' ? '' : formatAmount(r.amount)}</td>
              <td style="text-align:right;">${r.mode === 'online' ? formatAmount(r.amount) : ''}</td>
              <td style="font-size:11px;color:var(--text-muted);">${r.source}</td>
              <td>
                <button class="btn-sm btn-secondary" onclick="reprintRegisterRow('${r.source}','${r.sourceId}')">🖨</button>
                <button class="btn-sm btn-secondary" onclick="editPaymentModeModal('${r.source}','${r.sourceId}')">✏️</button>
                ${r.source === 'Token' && r.voidable ? `<button class="btn-sm btn-danger" onclick="voidRegisterToken('${r.sourceId}')">🚫</button>` : ''}
              </td>
            </tr>
          `).join('')}
          <tr style="font-weight:700;"><td colspan="3">${registerRows.length} receipts</td><td style="text-align:right;">${formatAmount(cashTotal)}</td><td style="text-align:right;">${formatAmount(onlineTotal)}</td><td colspan="2"></td></tr>
        </tbody>
      </table>
    </div>
  `;
}

function reprintRegisterRow(source, id) {
  if (source === 'Token') showCombinedTokenReceipt(id);
  else if (source === 'Split') showSplitReceipt(id);
  else showDonationReceipt(id);
}

// Voiding a receipt AFTER it's already been printed (already has a
// receipt_no, already fully "paid") needs its own entry point here — once a
// token is fully done it drops off the Tokens desk entirely (loadTokensList
// only shows pending/awaiting-split/incomplete-split rows), so its Cancel
// button there becomes unreachable. Reuses cancelToken() as-is (from
// tokens.js, same page) since it doesn't actually check current status
// before allowing cancellation, only whether a split was already printed.
async function voidRegisterToken(tokenId) {
  await cancelToken(tokenId);
  await loadReceiptRegister();
}

function downloadReceiptRegisterExcel() {
  if (registerRows.length === 0) { showToast('Load the register first', 'error'); return; }
  if (typeof XLSX === 'undefined') { showToast('Excel library not loaded. Check internet connection.', 'error'); return; }

  const rows = [['Receipt No.', 'Date', 'Name', 'Cash Amt (₹)', 'Online Amt (₹)', 'Source']];
  registerRows.forEach(r => rows.push([r.receiptNo, new Date(r.date).toLocaleDateString('en-IN'), r.name, r.mode === 'online' ? '' : r.amount, r.mode === 'online' ? r.amount : '', r.source]));
  rows.push([]);
  rows.push(['', 'CASH TOTAL', '', registerRows.filter(r => r.mode !== 'online').reduce((s, r) => s + r.amount, 0), '', '']);
  rows.push(['', 'ONLINE TOTAL', '', '', registerRows.filter(r => r.mode === 'online').reduce((s, r) => s + r.amount, 0), '']);
  rows.push(['', 'GRAND TOTAL', '', registerRows.reduce((s, r) => s + r.amount, 0), '', '']);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Receipt Register');

  const fromDate = document.getElementById('register-from')?.value || '';
  const toDate = document.getElementById('register-to')?.value || '';
  XLSX.writeFile(wb, `Receipt_Register_${fromDate}_to_${toDate}.xlsx`);
  showToast('✅ Excel downloaded!', 'success');
}

// Printed Category-wise/Item-wise summaries only include heads that
// actually received an entry (entered > 0) — the on-screen table
// deliberately keeps every head visible, zero included, so staff can spot
// which heads are still empty; printing all of them would bury the real
// totals under dozens of blank rows. A head with a pending (unpaid) amount
// still counts as non-zero here — "empty" means no entry was ever logged
// against it at all, not that it's unpaid.
function printSummaryReport(title, colLabel, rows) {
  const nonZero = rows.filter(r => r.entered > 0);
  if (nonZero.length === 0) { showToast('No heads with an entered amount to print', 'error'); return; }

  const totalEntered = nonZero.reduce((s, r) => s + r.entered, 0);
  const totalReceived = nonZero.reduce((s, r) => s + r.received, 0);

  const rowsHtml = nonZero.map(r => `
    <tr>
      <td>${r.name}</td>
      <td style="text-align:right;">₹${r.entered.toLocaleString('en-IN')}</td>
      <td style="text-align:right;">₹${r.received.toLocaleString('en-IN')}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${title}</title>
<style>
  body{font-family:Arial,sans-serif;padding:20px;color:#222;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  h2{margin-bottom:2px;}
  table{width:100%;border-collapse:collapse;margin-top:14px;}
  th,td{border:1px solid #999;padding:6px 8px;font-size:12px;text-align:left;}
  th{background:#7B1E3B;color:#fff;}
  tfoot td{font-weight:700;background:#f5f5f5;}
  .btn{margin-top:20px;padding:10px 18px;border:none;border-radius:8px;background:#7B1E3B;color:#fff;font-size:13px;cursor:pointer;}
  @media print{ @page{size:A4;margin:12mm;} .btn{display:none;} }
</style>
</head>
<body>
  <h2>${title}</h2>
  <div style="font-size:12px;color:#555;">${nonZero.length} of ${rows.length} heads had an entry — empty heads omitted from this printout.</div>
  <table>
    <thead><tr><th>${colLabel}</th><th style="text-align:right;">Entered</th><th style="text-align:right;">Received</th></tr></thead>
    <tbody>${rowsHtml}<tr><td>Total</td><td style="text-align:right;">₹${totalEntered.toLocaleString('en-IN')}</td><td style="text-align:right;">₹${totalReceived.toLocaleString('en-IN')}</td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the report', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

function printCategorySummary() { printSummaryReport('Category-wise Summary (8 Khate)', 'Category', categorySummaryRows); }
function printItemWiseSummary() { printSummaryReport('Item-wise Summary (Master List)', 'Head / Item', itemSummaryRows); }

// Detailed version: under each non-zero head, lists every donation line
// that makes up its total — name, receipt no. (via the same resolution
// getDonationReceiptInfo() uses, so it matches what's actually printed on
// each physical receipt), and amount — so a head's total can be checked
// back against the individual receipts it came from.
// Category summary rows bundle EVERY sub-head's donations flat together
// (that's the whole point of the category rollup) — so a Category-wise
// Detailed printout used to list every donor straight under the category
// total with no indication of which of the category's several sub-heads
// (e.g. Swamivatsalya, Pathshala, under સાધારણ ખાતે) each one actually
// belongs to. groupByHead re-splits a category's lines by their own head
// name first, with a subtotal per sub-head, before listing donors under
// each (user request 2026-09-19). Item-wise rows are already at the
// single-head level, so they never need this — only Category passes true.
function getDirectHeadNameForGrouping(d) {
  if (d.head_type === 'general_head' && d.general_head_id) {
    const gh = reportGeneralHeads.find(h => h.id === d.general_head_id);
    return gh?.name || '—';
  }
  return getDonationHeadName(d);
}

function printSummaryReportDetailed(title, colLabel, rows, groupByHead) {
  const nonZero = rows.filter(r => r.entered > 0);
  if (nonZero.length === 0) { showToast('No heads with an entered amount to print', 'error'); return; }

  const totalEntered = nonZero.reduce((s, r) => s + r.entered, 0);

  const donorRowHtml = (d, indent) => {
    const rec = getDonationReceiptInfo(d);
    return `
        <tr>
          <td style="padding-left:${indent}px;">${d.receipt_name || d.donor_name || '—'}</td>
          <td>${rec.label}</td>
          <td style="text-align:right;">₹${parseFloat(d.amount || 0).toLocaleString('en-IN')}</td>
        </tr>`;
  };

  const sectionsHtml = nonZero.map(r => {
    let bodyHtml;
    if (groupByHead) {
      const order = [];
      const byHead = {};
      r.lines.forEach(d => {
        const h = getDirectHeadNameForGrouping(d) || '—';
        if (!byHead[h]) { byHead[h] = []; order.push(h); }
        byHead[h].push(d);
      });
      bodyHtml = order.map(h => {
        const groupLines = byHead[h];
        const subtotal = groupLines.reduce((s, d) => s + parseFloat(d.amount || 0), 0);
        const isDirect = h === r.name;
        return `
      <tr style="background:#faf6ef;font-weight:600;">
        <td colspan="2" style="padding-left:16px;">${h}${isDirect ? ' <span style="font-weight:400;color:#777;font-size:11px;">(main head — direct)</span>' : ''}</td>
        <td style="text-align:right;">₹${subtotal.toLocaleString('en-IN')}</td>
      </tr>
      ${groupLines.map(d => donorRowHtml(d, 34)).join('')}`;
      }).join('');
    } else {
      bodyHtml = r.lines.map(d => donorRowHtml(d, 20)).join('');
    }
    const mainHeadRow = groupByHead
      ? `<tr style="background:#7B1E3B;"><td colspan="3" style="text-align:center;padding:8px;">
           <div style="color:#fff;font-weight:800;font-size:14px;">${r.name}</div>
           <div style="color:#f0d9c8;font-weight:600;font-size:11.5px;margin-top:2px;">Total ₹${r.entered.toLocaleString('en-IN')} (this head + all its sub-heads)</div>
         </td></tr>`
      : `<tr style="background:#f5f0e8;font-weight:700;">
           <td colspan="2">${r.name}</td>
           <td style="text-align:right;">₹${r.entered.toLocaleString('en-IN')}</td>
         </tr>`;
    return `
      ${mainHeadRow}
      ${bodyHtml}
    `;
  }).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${title} — Detailed</title>
<style>
  body{font-family:Arial,sans-serif;padding:20px;color:#222;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  h2{margin-bottom:2px;}
  table{width:100%;border-collapse:collapse;margin-top:14px;}
  th,td{border:1px solid #999;padding:5px 8px;font-size:12px;text-align:left;}
  th{background:#7B1E3B;color:#fff;}
  tfoot td{font-weight:700;background:#f5f5f5;}
  .btn{margin-top:20px;padding:10px 18px;border:none;border-radius:8px;background:#7B1E3B;color:#fff;font-size:13px;cursor:pointer;}
  @media print{ @page{size:A4;margin:12mm;} .btn{display:none;} }
</style>
</head>
<body>
  <h2>${title} — Detailed</h2>
  <div style="font-size:12px;color:#555;">${nonZero.length} of ${rows.length} heads had an entry — empty heads omitted. Each head lists every receipt counted under it.</div>
  <table>
    <thead><tr><th>${colLabel} / Donor</th><th>Receipt No.</th><th style="text-align:right;">Amount</th></tr></thead>
    <tbody>${sectionsHtml}<tr><td colspan="2">Total</td><td style="text-align:right;">₹${totalEntered.toLocaleString('en-IN')}</td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the report', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

function printCategorySummaryDetailed() { printSummaryReportDetailed('Category-wise Summary (8 Khate)', 'Category', categorySummaryRows, true); }
function printItemWiseSummaryDetailed() { printSummaryReportDetailed('Item-wise Summary (Master List)', 'Head / Item', itemSummaryRows, false); }

// A clean tabular printout for the physical audit file — not each receipt
// re-rendered in full branded format (that's already one click away per row
// via the 🖨 reprint button), just the register itself as a signable list.
function printReceiptRegister() {
  if (registerRows.length === 0) { showToast('Load the register first', 'error'); return; }

  const fromDate = document.getElementById('register-from')?.value || '';
  const toDate = document.getElementById('register-to')?.value || '';
  const total = registerRows.reduce((s, r) => s + r.amount, 0);
  const cashTotal = registerRows.filter(r => r.mode !== 'online').reduce((s, r) => s + r.amount, 0);
  const onlineTotal = registerRows.filter(r => r.mode === 'online').reduce((s, r) => s + r.amount, 0);

  const rowsHtml = registerRows.map(r => `
    <tr>
      <td>${r.receiptNo}</td>
      <td>${new Date(r.date).toLocaleDateString('en-IN')}</td>
      <td>${r.name}</td>
      <td style="text-align:right;">₹${r.amount.toLocaleString('en-IN')}</td>
      <td>${r.mode === 'online' ? 'Online' : 'Cash'}</td>
      <td>${r.source}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>Receipt Register ${fromDate} to ${toDate}</title>
<style>
  body{font-family:Arial,sans-serif;padding:20px;color:#222;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  h2{margin-bottom:2px;}
  table{width:100%;border-collapse:collapse;margin-top:14px;}
  th,td{border:1px solid #999;padding:6px 8px;font-size:12px;text-align:left;}
  th{background:#7B1E3B;color:#fff;}
  tfoot td{font-weight:700;background:#f5f5f5;}
  .btn{margin-top:20px;padding:10px 18px;border:none;border-radius:8px;background:#7B1E3B;color:#fff;font-size:13px;cursor:pointer;}
  @media print{ @page{size:A4;margin:12mm;} .btn{display:none;} }
</style>
</head>
<body>
  <h2>Receipt Register</h2>
  <div style="font-size:12px;color:#555;">${fromDate} to ${toDate} — ${registerRows.length} receipts</div>
  <div style="font-size:13px;margin-top:8px;">
    <strong>Cash (to match cash box): ₹${cashTotal.toLocaleString('en-IN')}</strong>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    Online: ₹${onlineTotal.toLocaleString('en-IN')}
  </div>
  <table>
    <thead><tr><th>Receipt No.</th><th>Date</th><th>Name</th><th>Amount</th><th>Mode</th><th>Source</th></tr></thead>
    <tbody>${rowsHtml}<tr><td colspan="3">Total</td><td style="text-align:right;">₹${total.toLocaleString('en-IN')}</td><td colspan="2"></td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the register', 'error'); return; }
  win.document.write(html);
  win.document.close();
}
