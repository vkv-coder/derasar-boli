// ==========================================
// DERASAR BOLI - Donation Entry (Token Desk)
// ==========================================
// Workflow: pick/enter the donor ONCE for this visit, browse heads and
// "+ Add" each item into a running cart, then one of three ways to close
// it out: "Paid Now" (money is already in hand — mark received and print
// immediately, no extra step), "Token — Collect Later" (a pledge/auction
// bid to be paid later, handled afterward from the Token Desk under
// Reports), or back-entry of an already-issued handwritten paper receipt.

let entryEventId = null;
let expandedEntryHeads = {};
let recentEntries = [];
let lastSavedDonationId = null;
let entryBoliMode = 'rupees';
let entryBoliRate = null;
let entryAaniRate = null;
let entrySplitThreshold = 20000;
let entrySelectedDay = null; // which of the 3/5/7/8 day-tab buttons is active

let currentCart = [];
let cartPayer = null; // { memberId, name, phone, familyNo }
let quickPickMembers = []; // demo-mode only — lets a trial visitor pick a member without knowing what to type

// Resolves the effective unit for a given head, based on the org-wide
// master switch (Boli Unit Setup) — only 'mixed' mode looks at the
// per-head unit_mode (which itself cascades down the tree, see
// entryEffectiveUnit()); rates are always the single org-wide rate
// ("one temple, one rate"), never a per-head value.
function resolveHeadUnit(effectiveUnitMode) {
  if (entryBoliMode === 'rupees') return { mode: 'rupees', rate: null };
  if (entryBoliMode === 'mun') return { mode: 'mun', rate: entryBoliRate };
  if (entryBoliMode === 'aani') return { mode: 'aani', rate: entryAaniRate };
  if (effectiveUnitMode === 'mun') return { mode: 'mun', rate: entryBoliRate };
  if (effectiveUnitMode === 'aani') return { mode: 'aani', rate: entryAaniRate };
  return { mode: 'rupees', rate: null };
}

// Own unit_mode wins if set, otherwise inherits from the parent's resolved value.
function entryEffectiveUnit(ownUnitMode, inheritedUnit) {
  return (ownUnitMode === 'mun' || ownUnitMode === 'rupees' || ownUnitMode === 'aani') ? ownUnitMode : inheritedUnit;
}

function entryUnitBadge(resolvedUnit) {
  if (resolvedUnit === 'mun') return ' <span style="font-size:10px;font-weight:700;background:#E3F2FD;color:#1565C0;padding:2px 6px;border-radius:8px;">MUN</span>';
  if (resolvedUnit === 'aani') return ' <span style="font-size:10px;font-weight:700;background:#F3E5F5;color:#7B1FA2;padding:2px 6px;border-radius:8px;">AANI</span>';
  return '';
}

async function renderEntry() {
  const content = document.getElementById('page-content');

  const [{ data: events, error: eventsErr }, { data: orgData, error: orgErr }] = await Promise.all([
    db.from('dr_events')
      .select('*')
      .eq('is_live', true)
      .eq('org_id', currentOrgId)
      .order('created_at', { ascending: false }),
    db.from('dr_organizations').select('boli_unit_mode, rate_per_mun, rate_per_aani, split_receipt_threshold').eq('id', currentOrgId).single()
  ]);

  if (eventsErr || orgErr) {
    content.innerHTML = `<div class="error-msg">Could not load donation entry settings - please try again. (Do NOT enter donations until this loads correctly, the unit/rate shown may be wrong.)</div>`;
    return;
  }

  entryBoliMode = orgData?.boli_unit_mode || 'rupees';
  entryBoliRate = orgData?.rate_per_mun ?? null;
  entryAaniRate = orgData?.rate_per_aani ?? null;
  entrySplitThreshold = orgData?.split_receipt_threshold ?? 20000;

  currentCart = [];
  cartPayer = null;
  modalSelectedMember = null;

  content.innerHTML = `
    <div class="card">
      <div class="card-title">👤 Current Visit — Who's Donating?</div>
      <div class="form-group">
        <label>Donor Type</label>
        <select id="cart-donor-type" onchange="onCartDonorTypeChange()">
          <option value="">-- Select --</option>
          <option value="other">Other (Type Name)</option>
          <option value="member">Member (Search)</option>
        </select>
      </div>
      <div id="cart-other-fields" style="display:none;">
        <div class="form-group">
          <label>Name</label>
          <input type="text" id="cart-other-name" placeholder="Donor name" />
        </div>
        <div class="form-group">
          <label>Phone No. (10 digits — required, for collection follow-up)</label>
          <div style="display:flex;gap:4px;justify-content:center;margin-top:6px;" id="phone-boxes">
            ${[...Array(10)].map((_, i) => `
              <input type="tel" inputmode="numeric" maxlength="1"
                id="ph-${i}"
                oninput="phoneBoxInput(this,${i})"
                onkeydown="phoneBoxKey(event,${i})"
                onpaste="phoneBoxPaste(event,${i})"
                style="width:28px;height:36px;text-align:center;font-size:16px;font-weight:700;border:2px solid var(--border);border-radius:6px;outline:none;padding:0;"
              />
            `).join('')}
          </div>
          <input type="hidden" id="cart-other-phone" />
        </div>
      </div>
      <div id="cart-member-fields" style="display:none;">
        ${window.isDemoMode ? `
        <div class="form-group">
          <label>Quick Pick (Demo)</label>
          <select id="cart-member-quickpick" onchange="selectQuickPickMember(this.value)">
            <option value="">-- choose a sample member --</option>
          </select>
        </div>
        ` : ''}
        <div class="form-group">
          <label>Search Member</label>
          <input type="text" id="cart-member-search" placeholder="Type name or family no..." oninput="searchCartMember()" onkeydown="handleCartMemberSearchKeydown(event)" />
          <div id="cart-member-results" style="max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:6px;margin-top:4px;display:none;"></div>
        </div>
        <div id="cart-selected-member" style="display:none;padding:8px;background:#FFF8F0;border-radius:6px;border:1.5px solid var(--accent);margin-bottom:8px;">
          <button class="btn-sm" style="float:right;background:#eee;color:#333;font-size:11px;" onclick="clearCartMember()">Change</button>
          <div><strong id="cart-selected-name"></strong> <span id="cart-selected-family" style="font-size:12px;color:var(--text-muted);"></span></div>
          <div id="cart-selected-phone" style="font-size:12px;margin-top:2px;"></div>
        </div>
      </div>
      <div class="form-group">
        <label>Receipt In Name Of</label>
        <select id="cart-receipt-name-select" style="display:none;margin-bottom:6px;" onchange="onCartReceiptNameSelectChange()"></select>
        <input type="text" id="cart-receipt-name" placeholder="e.g. a deceased family member's name" />
      </div>
    </div>

    <div class="card">
      <div class="card-title">🛒 This Visit's Items</div>
      <div id="cart-list"><p style="color:var(--text-muted);font-size:13px;">No items added yet — browse heads below and click "+ Add".</p></div>
      <div id="cart-actions" style="display:none;margin-top:10px;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
          <select id="cart-paidnow-mode" onchange="toggleCartPaidNowRefInput()" style="padding:7px 4px;border:1.5px solid var(--border);border-radius:6px;font-size:13px;">
            <option value="cash" selected>💵 Cash</option>
            <option value="online">📱 Online</option>
          </select>
          <input type="text" id="cart-paidnow-ref" placeholder="Chq/UPI No." style="display:none;width:110px;padding:7px 8px;border:1.5px solid var(--border);border-radius:6px;font-size:13px;" />
          <button class="btn-primary btn-sm" style="background:#1B7B3B;" onclick="collectNowFromCart(this)">💰 Paid Now — Print Receipt</button>
        </div>
        <button class="btn-secondary btn-sm" onclick="generateTokenFromCart(this)">🎫 Token — Collect Later</button>
        <p style="font-size:12px;color:var(--text-muted);margin-top:6px;">Use <strong>Paid Now</strong> when the donor is paying right here, right now — it prints the receipt immediately, nothing further to do. Use <strong>Token — Collect Later</strong> only for a pledge/auction bid that will actually be paid later at the counter.</p>
        <div style="margin-top:8px;">
          <a href="javascript:void(0)" style="font-size:12px;color:var(--text-muted);" onclick="toggleManualReceiptEntry()">📝 Back-entry for an already-issued (handwritten) paper receipt no.</a>
          <div id="cart-manual-receipt-row" style="display:none;margin-top:6px;gap:6px;align-items:center;">
            <input type="number" id="cart-manual-receipt-no" placeholder="Receipt No." min="1" style="width:100px;display:inline-block;" />
            <input type="date" id="cart-manual-receipt-date" title="Leave blank for today's date" style="display:inline-block;" />
            <select id="cart-manual-payment-mode" onchange="toggleManualRefInput()" style="display:inline-block;">
              <option value="cash" selected>💵 Cash</option>
              <option value="online">📱 Online</option>
            </select>
            <input type="text" id="cart-manual-payment-ref" placeholder="Chq/UPI No." style="display:none;width:110px;padding:6px 8px;border:1.5px solid var(--border);border-radius:6px;font-size:13px;" />
            <button class="btn-secondary btn-sm" onclick="generateManualReceiptFromCart(this)">Save as Already-Paid</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Days 3/5/7/8 — one tap each, per the printed Paryushan day-wise
         head-display sheet (2026-09-12); combines general + event(swapna)
         heads tagged for whichever day is picked. Placed above General
         Heads since picking a festival day is the more common first move
         during Paryushan itself. The old "Select Event" dropdown is gone —
         every head is now reachable via Day 1/3/5/7/8, so it served no
         purpose; the one live event still auto-resolves behind the scenes
         for event_id on swapna-type adds (see renderEntry below). -->
    <div class="card">
      <div class="form-group" style="margin-bottom:0;">
        <label>📅 Days</label>
        <div id="entry-day-tab-buttons" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
          ${[3, 5, 7, 8].map(d => `<button type="button" class="btn-secondary btn-sm day-tab-btn" data-day="${d}" onclick="selectEntryDayTab(${d})" style="flex:1;min-width:70px;">Day ${d}</button>`).join('')}
        </div>
      </div>
      <div id="day-tab-heads-entry"></div>
    </div>

    <!-- Day 1 heads — always shown directly (labeled "General Heads": these
         are the evergreen general heads relevant every day of collection,
         not specific to one festival day, so they stay on-screen without
         needing a tap). -->
    <div class="card">
      <div class="section-header">
        <h3>🔷 General Heads</h3>
      </div>
      <div id="day1-heads-entry">Loading...</div>
    </div>

    <!-- Heads marked "hidden from entry" (show_in_entry=false) still need
         an occasional way in — e.g. a kept-but-uncommon head like
         Membership Fee that isn't part of a Sangh's everyday 13 but still
         needs a donation recorded against it sometimes. Collapsed by
         default, and the whole card hides itself if an org has none. -->
    <div class="card" id="more-heads-card" style="display:none;">
      <div class="section-header" style="cursor:pointer;" onclick="toggleMoreHeadsEntry()">
        <h3><span id="more-heads-chevron">▸</span> More Heads</h3>
      </div>
      <div id="more-heads-entry" style="display:none;"></div>
    </div>

    <!-- Recent entries -->
    <div class="card">
      <div class="card-title">Recent Entries (This Session)</div>
      <div id="recent-entries"><p style="color:var(--text-muted);font-size:13px;">No entries yet this session.</p></div>
    </div>
  `;

  // No visible event picker anymore — every head is reachable via the
  // Day 1/3/5/7/8 tabs instead. Swapna-type day-tab adds still need an
  // event_id though, so this resolves the one live event silently behind
  // the scenes (the normal case during Paryushan). If there were ever
  // 0 or 2+ live events this can't guess which one — not a real scenario
  // today, but worth knowing if a future Paryushan adds a second live event.
  entryEventId = (events && events.length === 1) ? events[0].id : null;
  expandedEntryHeads = {};
  entrySelectedDay = null;
  if (window.isDemoMode) loadQuickPickMembers();
  await loadDay1HeadsEntry();
  await loadMoreHeadsEntry();
}

// ========== DAY 1 HEADS (always visible) ==========
async function loadDay1HeadsEntry() {
  const el = document.getElementById('day1-heads-entry');
  if (!el) return;

  const { data, error } = await db
    .from('dr_general_heads')
    .select('*')
    .eq('org_id', currentOrgId)
    .eq('paryushan_day', 1)
    .eq('show_in_entry', true)
    .order('display_order');

  if (error) {
    console.error('loadDay1HeadsEntry failed:', error.message);
    el.innerHTML = `<p style="color:#D32F2F;font-size:13px;">Could not load Day 1 heads (${error.message}). Please refresh.</p>`;
    return;
  }
  if (!data || data.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No Day 1 heads found.</p>`;
    return;
  }

  const rootUnit = entryBoliMode === 'mun' ? 'mun' : entryBoliMode === 'aani' ? 'aani' : 'rupees';
  const byId = {};
  data.forEach(h => { byId[h.id] = h; });
  const resolveGeneralUnit = h => {
    if (h.unit_mode === 'mun' || h.unit_mode === 'rupees' || h.unit_mode === 'aani') return h.unit_mode;
    const parent = h.parent_id ? byId[h.parent_id] : null;
    return parent ? resolveGeneralUnit(parent) : rootUnit;
  };

  el.innerHTML = data.map(h => {
    const myUnit = resolveGeneralUnit(h);
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:14px;color:var(--text);">${h.name}${entryUnitBadge(myUnit)}${feeHeadEntryBadge(h)}</span>
      ${feeHeadAddButton(h, myUnit)}
    </div>
  `; }).join('');
}

function toggleMoreHeadsEntry() {
  const body = document.getElementById('more-heads-entry');
  const chevron = document.getElementById('more-heads-chevron');
  if (!body) return;
  const showing = body.style.display !== 'none';
  body.style.display = showing ? 'none' : 'block';
  if (chevron) chevron.textContent = showing ? '▸' : '▾';
}

// Heads marked show_in_entry=false (kept for records/reports, hidden from
// day-to-day entry) still need an occasional way in - e.g. a kept-but-rare
// head someone still pays against once in a while. Collapsed behind a
// "More Heads" toggle instead of cluttering the main list; hides the
// whole card for any org with none (the normal case everywhere else).
async function loadMoreHeadsEntry() {
  const card = document.getElementById('more-heads-card');
  if (!card) return;

  // Needs every head, not just the hidden ones, so a hidden sub-head
  // whose parent is a normally-visible head (e.g. Membership Fee under
  // શ્રી સાધારણ ખાતે) still resolves its inherited unit correctly.
  const { data: allHeads, error } = await db
    .from('dr_general_heads')
    .select('*')
    .eq('org_id', currentOrgId)
    .order('display_order');

  if (error || !allHeads) { card.style.display = 'none'; return; }
  const hidden = allHeads.filter(h => h.show_in_entry === false);
  if (hidden.length === 0) { card.style.display = 'none'; return; }
  card.style.display = 'block';

  const rootUnit = entryBoliMode === 'mun' ? 'mun' : entryBoliMode === 'aani' ? 'aani' : 'rupees';
  const byId = {};
  allHeads.forEach(h => { byId[h.id] = h; });
  const resolveUnit = h => {
    if (h.unit_mode === 'mun' || h.unit_mode === 'rupees' || h.unit_mode === 'aani') return h.unit_mode;
    const parent = h.parent_id ? byId[h.parent_id] : null;
    return parent ? resolveUnit(parent) : rootUnit;
  };

  const el = document.getElementById('more-heads-entry');
  el.innerHTML = hidden.map(h => {
    const myUnit = resolveUnit(h);
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:14px;color:var(--text);">${h.name}${entryUnitBadge(myUnit)}${feeHeadEntryBadge(h)}</span>
      ${feeHeadAddButton(h, myUnit)}
    </div>
  `; }).join('');
}

// ========== FEE / PASS HEADS (fixed yearly fee, or fixed price × qty) ==========
// A head can be flagged (via ⚙ Properties in Heads Setup) as a Membership
// Fee (one fixed amount/family/year, no typing needed at the counter — and
// checked against this year's donations so the same family isn't charged
// twice) or a Pass (fixed price × however many the family wants — a
// function can have its own pass head at its own price, since Swamivatsalya
// passes vary by function, not one fixed price app-wide — user request
// 2026-09-15).
function feeHeadEntryBadge(h) {
  if (h.fee_type === 'membership') return ` <span style="font-size:10px;font-weight:700;background:#E8F5E9;color:#2E7D32;padding:2px 6px;border-radius:8px;">₹${h.unit_price || 0}/family/yr</span>`;
  if (h.fee_type === 'pass') return ` <span style="font-size:10px;font-weight:700;background:#E3F2FD;color:#1565C0;padding:2px 6px;border-radius:8px;">₹${h.unit_price || 0}/pass</span>`;
  return '';
}

function feeHeadAddButton(h, myUnit, headType) {
  const nameEsc = h.name.replace(/'/g, "\\'");
  if (h.fee_type === 'membership') {
    return `<button class="btn-accent btn-sm" style="background:#2E7D32;" onclick="addMembershipFeeToCart('${h.id}','${nameEsc}',${h.unit_price || 0})">+ Add</button>`;
  }
  if (h.fee_type === 'pass') {
    return `<button class="btn-accent btn-sm" style="background:#1565C0;" onclick="showAddPassToCartModal('${h.id}','${nameEsc}',${h.unit_price || 0})">+ Add</button>`;
  }
  const noteArg = h.note_prompt ? `'${h.note_prompt.replace(/'/g,"\\'")}'` : 'null';
  return `<button class="btn-accent btn-sm" onclick="showAddToCartModal('${h.id}','${nameEsc}','${headType || 'general'}','${myUnit}',${noteArg})">+ Add</button>`;
}

// Membership Fee adds straight to the cart at the fixed price — no amount
// entry — but needs the donor picked first (unlike a regular head, which
// can be added before the donor is chosen) so it can check whether this
// family already paid for the current calendar year and warn instead of
// silently double-charging them.
async function addMembershipFeeToCart(headId, headName, unitPrice) {
  const payer = getCartPayer();
  if (!payer) return;
  if (!unitPrice || unitPrice <= 0) { showToast('This head has no price set yet — set it via ⚙ in Heads Setup', 'error'); return; }

  if (payer.familyNo) {
    const year = new Date().getFullYear();
    const yearStart = new Date(year, 0, 1).toISOString();
    const { data: existing, error: existingErr } = await db.from('dr_donations')
      .select('amount, created_at')
      .eq('org_id', currentOrgId).eq('head_type', 'general_head').eq('general_head_id', headId)
      .eq('family_no', payer.familyNo).gte('created_at', yearStart)
      .order('created_at', { ascending: false }).limit(1);
    if (existingErr) {
      showToast('Could not check for a duplicate payment (' + existingErr.message + ') — try again', 'error');
      return;
    }
    if (existing && existing.length) {
      const e = existing[0];
      const dt = new Date(e.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
      if (!confirm(`${payer.name}'s family (${payer.familyNo}) already paid ${headName} — ${formatAmount(parseFloat(e.amount))} on ${dt}, for ${year}.\n\nAdd it again anyway?`)) return;
    }
  }

  currentCart.push({ headId, headName, headType: 'general', amount: unitPrice, qty: null, unit: 'rupees', rate: null, feeType: 'membership' });
  renderCartList();
  showToast(`✅ Added ${headName} — ${formatAmount(unitPrice)}`, 'success');
}

function showAddPassToCartModal(headId, headName, unitPrice) {
  if (!unitPrice || unitPrice <= 0) { showToast('This head has no price set yet — set it via ⚙ in Heads Setup', 'error'); return; }
  showModal(`
    <div class="modal-title">+ Add to Cart</div>
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">${headName} — ₹${unitPrice}/pass</div>
    <div class="form-group">
      <label>No. of Passes</label>
      <input type="number" id="cart-pass-qty" placeholder="e.g. 2" min="1" step="1" inputmode="numeric" oninput="updatePassPreview(${unitPrice})" />
      <div id="cart-pass-preview" style="font-size:12px;color:var(--text-muted);margin-top:4px;">@ ₹${unitPrice}/pass</div>
    </div>
    <div class="modal-actions">
      <button class="btn-primary" onclick="addPassToCart('${headId}','${headName.replace(/'/g,"\\'")}',${unitPrice})">+ Add</button>
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

function updatePassPreview(unitPrice) {
  const el = document.getElementById('cart-pass-preview');
  if (!el) return;
  const qty = parseInt(document.getElementById('cart-pass-qty')?.value, 10) || 0;
  el.textContent = `@ ₹${unitPrice}/pass = ${formatAmount(qty * unitPrice)}`;
}

function addPassToCart(headId, headName, unitPrice) {
  const qty = parseInt(document.getElementById('cart-pass-qty')?.value, 10);
  if (!qty || qty <= 0) { showToast('Enter a valid number of passes', 'error'); return; }
  currentCart.push({ headId, headName, headType: 'general', amount: qty * unitPrice, qty: null, unit: 'rupees', rate: null, feeType: 'pass', passQty: qty });
  closeModal();
  renderCartList();
}

// ========== DAY 3/5/7/8 TAB (tap-button selected, combines general + swapna) ==========
function selectEntryDayTab(day) {
  entrySelectedDay = (entrySelectedDay === day) ? null : day; // tap again to close
  document.querySelectorAll('.day-tab-btn').forEach(btn => {
    const isActive = entrySelectedDay && parseInt(btn.dataset.day, 10) === entrySelectedDay;
    btn.classList.toggle('btn-primary', !!isActive);
    btn.classList.toggle('btn-secondary', !isActive);
  });
  loadDayTabHeadsEntry();
}

async function loadDayTabHeadsEntry() {
  const day = entrySelectedDay;
  const el = document.getElementById('day-tab-heads-entry');
  if (!el) return;
  if (!day) { el.innerHTML = ''; return; }
  el.innerHTML = 'Loading...';

  const [{ data: genHeads, error: genErr }, { data: swHeads, error: swErr }] = await Promise.all([
    db.from('dr_general_heads').select('*').eq('org_id', currentOrgId).eq('paryushan_day', day).eq('show_in_entry', true).order('display_order'),
    db.from('dr_swapna').select('*').eq('org_id', currentOrgId).eq('paryushan_day', day).order('sort_order')
  ]);

  if (genErr || swErr) {
    console.error('loadDayTabHeadsEntry failed:', (genErr || swErr).message);
    el.innerHTML = `<p style="color:#D32F2F;font-size:13px;margin-top:10px;">Could not load Day ${day} heads (${(genErr || swErr).message}). Please refresh.</p>`;
    return;
  }

  const items = [
    ...(genHeads || []).map(h => ({ id: h.id, name: h.name, headType: 'general', unitMode: h.unit_mode, feeType: h.fee_type, unitPrice: h.unit_price, notePrompt: h.note_prompt })),
    ...(swHeads || []).map(h => ({ id: h.id, name: h.name, headType: 'swapna', unitMode: h.unit_mode, feeType: null, unitPrice: null, notePrompt: null }))
  ];

  if (items.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;margin-top:10px;">No heads found for Day ${day}.</p>`;
    return;
  }

  const rootUnit = entryBoliMode === 'mun' ? 'mun' : entryBoliMode === 'aani' ? 'aani' : 'rupees';
  el.innerHTML = `<div style="margin-top:10px;">` + items.map(it => {
    const myUnit = entryEffectiveUnit(it.unitMode, rootUnit);
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:14px;color:var(--text);">${it.name}${entryUnitBadge(myUnit)}${feeHeadEntryBadge({ fee_type: it.feeType, unit_price: it.unitPrice })}</span>
      ${feeHeadAddButton({ id: it.id, name: it.name, fee_type: it.feeType, unit_price: it.unitPrice, note_prompt: it.notePrompt }, myUnit, it.headType)}
    </div>
  `; }).join('') + `</div>`;
}

// ========== EVENT HEADS (3-level collapsible) ==========
async function loadEventHeadsEntry() {
  const el = document.getElementById('event-heads-list');
  if (!el) return;
  el.innerHTML = 'Loading...';

  const { data, error } = await db
    .from('dr_swapna')
    .select('*, dr_swapna_items(*)')
    .eq('event_id', entryEventId)
    .eq('org_id', currentOrgId)
    .order('sort_order');

  if (error) {
    console.error('loadEventHeadsEntry failed:', error.message);
    el.innerHTML = `<p style="color:#D32F2F;font-size:13px;">Could not load heads for this event (${error.message}). Please refresh.</p>`;
    return;
  }
  if (!data || data.length === 0) {
    el.innerHTML = `<div class="empty-state"><p>No heads found for this event.</p></div>`;
    return;
  }

  const topLevel = data.filter(s => !s.parent_id);
  const children = data.filter(s => s.parent_id);
  const rootUnit = entryBoliMode === 'mun' ? 'mun' : entryBoliMode === 'aani' ? 'aani' : 'rupees';

  el.innerHTML = topLevel.map(head => renderEntryMainHead(head, children, data, rootUnit)).join('');
}

function renderEntryMainHead(head, children, allData, rootUnit) {
  const isExpanded = expandedEntryHeads[head.id];
  const myChildren = children.filter(c => c.parent_id === head.id);
  const hasChildren = myChildren.length > 0;
  const hasItems = (head.dr_swapna_items || []).length > 0;
  const myUnit = entryEffectiveUnit(head.unit_mode, rootUnit);

  return `
    <div style="border:2px solid var(--primary);border-radius:10px;margin-bottom:10px;overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#ffffff;cursor:pointer;"
           onclick="toggleEntryHead('${head.id}')">
        <strong style="color:var(--primary);font-size:14px;">
          ${isExpanded ? '▼' : '▶'} ${head.name}${entryUnitBadge(myUnit)}
        </strong>
      </div>
      ${isExpanded ? `
        <div style="padding:8px 12px 12px 20px;">
          ${hasChildren ? myChildren.sort((a,b)=>(a.sort_order||0)-(b.sort_order||0))
            .map(child => renderEntryChildHead(child, allData, myUnit)).join('') : ''}
          ${hasItems ? renderEntrySwapnaItems(head, myUnit) : ''}
          ${!hasChildren && !hasItems ? renderEntryAddButton(head.id, head.name, 'swapna', myUnit) : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderEntryChildHead(child, allData, inheritedUnit) {
  const isExpanded = expandedEntryHeads[child.id];
  const grandChildren = allData.filter(s => s.parent_id === child.id);
  const hasGrandChildren = grandChildren.length > 0;
  const hasItems = (child.dr_swapna_items || []).length > 0;
  const myUnit = entryEffectiveUnit(child.unit_mode, inheritedUnit);

  return `
    <div style="border:1.5px solid var(--border);border-radius:8px;margin-bottom:8px;overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#fafafa;cursor:pointer;"
           onclick="toggleEntryHead('${child.id}')">
        <span style="color:var(--primary);font-size:13px;font-weight:600;">
          ${isExpanded ? '▼' : '▶'} ${child.name}${entryUnitBadge(myUnit)}
        </span>
      </div>
      ${isExpanded ? `
        <div style="padding:6px 12px 10px 20px;">
          ${hasGrandChildren ? grandChildren.sort((a,b)=>(a.sort_order||0)-(b.sort_order||0))
            .map(gc => renderEntryLeafHead(gc, myUnit)).join('') : ''}
          ${hasItems ? renderEntrySwapnaItems(child, myUnit) : ''}
          ${!hasGrandChildren && !hasItems ? renderEntryAddButton(child.id, child.name, 'swapna', myUnit) : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderEntryLeafHead(item, inheritedUnit) {
  const isExpanded = expandedEntryHeads[item.id];
  const hasItems = (item.dr_swapna_items || []).length > 0;
  const myUnit = entryEffectiveUnit(item.unit_mode, inheritedUnit);

  return `
    <div style="border:1px solid var(--border);border-radius:6px;margin-bottom:6px;overflow:hidden;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#fff;cursor:pointer;"
           onclick="toggleEntryHead('${item.id}')">
        <span style="font-size:13px;color:var(--text);">
          ${isExpanded ? '▼' : '▶'} ${item.name}${entryUnitBadge(myUnit)}
        </span>
      </div>
      ${isExpanded ? `
        <div style="padding:6px 12px 8px 20px;">
          ${hasItems ? renderEntrySwapnaItems(item, myUnit) : renderEntryAddButton(item.id, item.name, 'swapna', myUnit)}
        </div>
      ` : ''}
    </div>
  `;
}

function renderEntrySwapnaItems(swapna, inheritedUnit) {
  const items = (swapna.dr_swapna_items || []).sort((a,b)=>(a.sort_order||0)-(b.sort_order||0));
  return items.map(item => {
    const myUnit = entryEffectiveUnit(item.unit_mode, inheritedUnit);
    return `
    <div style="padding:6px 0;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);">
      <span style="font-size:13px;">• ${item.name}${entryUnitBadge(myUnit)}</span>
      <button class="btn-accent btn-sm" onclick="showAddToCartModal('${item.id}','${(swapna.name+' → '+item.name).replace(/'/g,"\\'")}','swapna_item','${myUnit}')">+ Add</button>
    </div>
  `; }).join('');
}

function renderEntryAddButton(id, name, type, resolvedUnit) {
  return `
    <div style="padding:8px 0;">
      <button class="btn-accent btn-sm" onclick="showAddToCartModal('${id}','${name.replace(/'/g,"\\'")}','${type}','${resolvedUnit}')">+ Add Donation</button>
    </div>
  `;
}

async function toggleEntryHead(id) {
  expandedEntryHeads[id] = !expandedEntryHeads[id];
  await loadEventHeadsEntry();
}

// ========== GENERAL HEADS ENTRY ==========
async function loadGeneralHeadsEntry() {
  const { data, error } = await db
    .from('dr_general_heads')
    .select('*')
    .eq('org_id', currentOrgId)
    .eq('show_in_entry', true)
    .order('display_order');

  const el = document.getElementById('general-heads-entry');
  if (!el) return;

  if (error) {
    console.error('loadGeneralHeadsEntry failed:', error.message);
    el.innerHTML = `<p style="color:#D32F2F;font-size:13px;">Could not load general heads (${error.message}). Please refresh.</p>`;
    return;
  }
  if (!data || data.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No general heads found.</p>`;
    return;
  }

  const rootUnit = entryBoliMode === 'mun' ? 'mun' : entryBoliMode === 'aani' ? 'aani' : 'rupees';
  const byId = {};
  data.forEach(h => { byId[h.id] = h; });
  const resolveGeneralUnit = h => {
    if (h.unit_mode === 'mun' || h.unit_mode === 'rupees' || h.unit_mode === 'aani') return h.unit_mode;
    const parent = h.parent_id ? byId[h.parent_id] : null;
    return parent ? resolveGeneralUnit(parent) : rootUnit;
  };

  el.innerHTML = data.map(h => {
    const myUnit = resolveGeneralUnit(h);
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);">
      <span style="font-size:14px;color:var(--text);">${h.name}${entryUnitBadge(myUnit)}</span>
      <button class="btn-accent btn-sm" onclick="showAddToCartModal('${h.id}','${h.name.replace(/'/g,"\\'")}','general','${myUnit}',${h.note_prompt ? `'${h.note_prompt.replace(/'/g,"\\'")}'` : 'null'})">+ Add</button>
    </div>
  `; }).join('');
}

// ========== ADD-TO-CART MODAL (amount/qty only — donor is set once per visit) ==========
function showAddToCartModal(headId, headName, headType, unitMode, notePrompt) {
  const resolved = resolveHeadUnit(unitMode);
  const notePromptEsc = notePrompt ? notePrompt.replace(/'/g,"\\'") : null;

  showModal(`
    <div class="modal-title">+ Add to Cart</div>
    <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">${headName}</div>

    ${resolved.mode === 'rupees' ? `
      <div class="form-group">
        <label>Amount (₹)</label>
        <input type="number" id="cart-item-amount" placeholder="0" min="1" inputmode="numeric" />
      </div>
    ` : `
      <div class="form-group">
        <label>Quantity (${resolved.mode === 'mun' ? 'Mun' : 'Aani'})</label>
        <input type="number" id="cart-item-qty" placeholder="0" min="0.01" step="0.01" inputmode="decimal" oninput="updateCartItemPreview()" />
        <div id="cart-item-preview" style="font-size:12px;color:var(--text-muted);margin-top:4px;">@ ₹${resolved.rate}/${resolved.mode}</div>
        <input type="hidden" id="cart-item-rate" value="${resolved.rate}" />
        <input type="hidden" id="cart-item-unit" value="${resolved.mode}" />
      </div>
    `}

    ${notePrompt ? `
      <div class="form-group">
        <label>${notePrompt} (optional)</label>
        <input type="text" id="cart-item-note" placeholder="${notePrompt}" />
      </div>
    ` : ''}

    <div class="modal-actions">
      <button class="btn-primary" onclick="addToCart('${headId}','${headName.replace(/'/g,"\\'")}','${headType}','${resolved.mode}',${resolved.rate || 'null'}${notePromptEsc ? `,'${notePromptEsc}'` : ',null'})">+ Add</button>
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

function updateCartItemPreview() {
  const previewEl = document.getElementById('cart-item-preview');
  const qtyInput = document.getElementById('cart-item-qty');
  if (!previewEl || !qtyInput) return;
  const rate = parseFloat(document.getElementById('cart-item-rate').value) || 0;
  const unit = document.getElementById('cart-item-unit').value;
  const qty = parseFloat(qtyInput.value) || 0;
  previewEl.textContent = `@ ₹${rate}/${unit} = ₹${(qty * rate).toLocaleString('en-IN')}`;
}

function addToCart(headId, headName, headType, unit, rate, notePrompt) {
  let amount, qty = null;
  if (unit === 'rupees') {
    amount = parseFloat(document.getElementById('cart-item-amount').value);
    if (!amount || amount <= 0) { showToast('Enter a valid amount', 'error'); return; }
  } else {
    qty = parseFloat(document.getElementById('cart-item-qty').value);
    if (!qty || qty <= 0) { showToast(`Enter a valid ${unit} quantity`, 'error'); return; }
    amount = qty * rate;
  }
  const noteText = notePrompt ? (document.getElementById('cart-item-note')?.value || '').trim() : '';

  currentCart.push({ headId, headName, headType, amount, qty, unit, rate, notePrompt: notePrompt || null, noteText: noteText || null });
  closeModal();
  renderCartList();
}

function removeCartItem(index) {
  currentCart.splice(index, 1);
  renderCartList();
}

function renderCartList() {
  const listEl = document.getElementById('cart-list');
  const actionsEl = document.getElementById('cart-actions');
  if (!listEl) return;

  if (currentCart.length === 0) {
    listEl.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No items added yet — browse heads below and click "+ Add".</p>`;
    actionsEl.style.display = 'none';
    return;
  }

  const total = currentCart.reduce((s, c) => s + c.amount, 0);
  listEl.innerHTML = `
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>Head</th><th>Amount</th><th></th></tr></thead>
        <tbody>
          ${currentCart.map((c, i) => `
            <tr>
              <td style="font-size:13px;">${c.headName}${c.qty ? `<div style="font-size:11px;color:var(--text-muted);">${c.qty} ${c.unit}</div>` : ''}${c.passQty ? `<div style="font-size:11px;color:var(--text-muted);">${c.passQty} pass${c.passQty === 1 ? '' : 'es'}</div>` : ''}${c.noteText ? `<div style="font-size:11px;color:var(--text-muted);">${c.notePrompt}: ${c.noteText}</div>` : ''}</td>
              <td><strong>${formatAmount(c.amount)}</strong></td>
              <td><button class="btn-sm btn-danger" onclick="removeCartItem(${i})">✕</button></td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot><tr style="font-weight:700;"><td>Total</td><td>${formatAmount(total)}</td><td></td></tr></tfoot>
      </table>
    </div>
  `;
  actionsEl.style.display = 'flex';
}

// ========== CART-LEVEL DONOR SELECTION ==========
function onCartDonorTypeChange() {
  const type = document.getElementById('cart-donor-type').value;
  document.getElementById('cart-other-fields').style.display = type === 'other' ? 'block' : 'none';
  document.getElementById('cart-member-fields').style.display = type === 'member' ? 'block' : 'none';
  if (type !== 'member') clearCartMember();
}

function phoneBoxInput(el, index) {
  el.value = el.value.replace(/[^0-9]/g, "");
  if (el.value.length === 1 && index < 9) {
    document.getElementById("ph-" + (index + 1)).focus();
  }
  updateHiddenPhone();
}

function phoneBoxKey(e, index) {
  if (e.key === "Backspace") {
    const el = document.getElementById("ph-" + index);
    if (!el.value && index > 0) {
      document.getElementById("ph-" + (index - 1)).focus();
    }
    updateHiddenPhone();
  }
}

function phoneBoxPaste(e, startIndex) {
  e.preventDefault();
  const pasted = (e.clipboardData || window.clipboardData).getData("text").replace(/[^0-9]/g, "");
  for (let i = 0; i < pasted.length && (startIndex + i) < 10; i++) {
    document.getElementById("ph-" + (startIndex + i)).value = pasted[i];
  }
  updateHiddenPhone();
  const next = Math.min(startIndex + pasted.length, 9);
  document.getElementById("ph-" + next).focus();
}

function updateHiddenPhone() {
  let val = "";
  for (let i = 0; i < 10; i++) {
    const box = document.getElementById("ph-" + i);
    if (box) val += box.value;
  }
  const hidden = document.getElementById("cart-other-phone");
  if (hidden) hidden.value = val;
  for (let i = 0; i < 10; i++) {
    const box = document.getElementById("ph-" + i);
    if (box) box.style.borderColor = box.value ? "var(--primary)" : "var(--border)";
  }
}

let modalMemberTimer = null;
let modalSelectedMember = null;
let cartMemberSearchResults = [];
let cartMemberHighlightIndex = -1;

// Demo mode only: a plain dropdown of every member in the (small) demo
// org, so a trial visitor can pick someone without knowing a name/family
// no. to type into the real search box. Real orgs never see this — only
// rendered when window.isDemoMode (see the cart-member-fields markup above).
async function loadQuickPickMembers() {
  const sel = document.getElementById('cart-member-quickpick');
  if (!sel) return;
  const { data } = await db.from('dr_members').select('*').eq('org_id', currentOrgId).order('family_no');
  quickPickMembers = data || [];
  sel.innerHTML = `
    <option value="">-- choose a sample member --</option>
    ${quickPickMembers.map((m, i) => `<option value="${i}">${m.family_no} — ${m.person_name}</option>`).join('')}
  `;
}

function selectQuickPickMember(idx) {
  if (idx === '') return;
  const m = quickPickMembers[idx];
  if (!m) return;
  selectCartMember(m.id, m.person_name, m.family_no, m.phone_no || '');
}

function searchCartMember() {
  clearTimeout(modalMemberTimer);
  modalMemberTimer = setTimeout(async () => {
    const q = document.getElementById('cart-member-search').value.trim();
    const resultsEl = document.getElementById('cart-member-results');
    if (q.length < 1) { resultsEl.style.display = 'none'; cartMemberSearchResults = []; cartMemberHighlightIndex = -1; return; }

    const { data, error } = await db
      .from('dr_members')
      .select('*')
      .eq('org_id', currentOrgId)
      .or(`person_name.ilike.%${q}%,family_no.ilike.%${q}%`)
      .limit(8);

    resultsEl.style.display = 'block';

    if (error) {
      console.error('searchCartMember failed:', error.message);
      cartMemberSearchResults = [];
      cartMemberHighlightIndex = -1;
      resultsEl.innerHTML = '<p style="padding:8px;font-size:13px;color:#D32F2F;">Search failed (' + error.message + ') — try again.</p>';
      return;
    }

    cartMemberSearchResults = data || [];
    cartMemberHighlightIndex = cartMemberSearchResults.length > 0 ? 0 : -1;

    if (cartMemberSearchResults.length === 0) {
      resultsEl.innerHTML = '<p style="padding:8px;font-size:13px;color:var(--text-muted);">No members found.</p>';
      return;
    }

    renderCartMemberResults();
  }, 300);
}

function renderCartMemberResults() {
  const resultsEl = document.getElementById('cart-member-results');
  if (!resultsEl) return;
  resultsEl.innerHTML = cartMemberSearchResults.map((m, i) => `
    <div id="cart-mr-${i}"
         style="padding:8px 10px;cursor:pointer;border-bottom:1px solid var(--border);font-size:13px;background:${i === cartMemberHighlightIndex ? '#FFF8F0' : ''};"
         onmouseenter="cartMemberHighlightIndex=${i};highlightCartMemberResults();"
         onclick="selectCartMember('${m.id}','${m.person_name.replace(/'/g,"\\'")}','${m.family_no}','${(m.phone_no || '').replace(/'/g,"\\'")}')">
      <strong>${m.person_name}</strong>
      <span style="color:var(--text-muted);margin-left:6px;">Family: ${m.family_no}</span>
    </div>
  `).join('');
}

// Re-colors the already-rendered result rows and scrolls the active one
// into view, without re-querying the DB — used by both arrow-key and
// mouse-hover navigation so the two stay in sync.
function highlightCartMemberResults() {
  cartMemberSearchResults.forEach((_, i) => {
    const el = document.getElementById('cart-mr-' + i);
    if (el) el.style.background = i === cartMemberHighlightIndex ? '#FFF8F0' : '';
  });
  const activeEl = document.getElementById('cart-mr-' + cartMemberHighlightIndex);
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
}

function handleCartMemberSearchKeydown(e) {
  const resultsEl = document.getElementById('cart-member-results');
  if (!resultsEl || resultsEl.style.display === 'none' || cartMemberSearchResults.length === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    cartMemberHighlightIndex = (cartMemberHighlightIndex + 1) % cartMemberSearchResults.length;
    highlightCartMemberResults();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    cartMemberHighlightIndex = (cartMemberHighlightIndex - 1 + cartMemberSearchResults.length) % cartMemberSearchResults.length;
    highlightCartMemberResults();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const m = cartMemberSearchResults[cartMemberHighlightIndex];
    if (m) selectCartMember(m.id, m.person_name, m.family_no, m.phone_no || '');
  } else if (e.key === 'Escape') {
    resultsEl.style.display = 'none';
  }
}

async function selectCartMember(id, name, familyNo, phone) {
  modalSelectedMember = { id, name, familyNo, phone: phone || null };
  document.getElementById('cart-member-results').style.display = 'none';
  document.getElementById('cart-member-search').value = '';
  document.getElementById('cart-selected-member').style.display = 'block';
  document.getElementById('cart-selected-name').textContent = name;
  document.getElementById('cart-selected-family').textContent = 'Family: ' + familyNo;
  const phoneEl = document.getElementById('cart-selected-phone');
  if (phone) {
    phoneEl.style.color = 'var(--text-muted)';
    phoneEl.textContent = '📞 ' + phone;
  } else {
    phoneEl.style.color = '#D32F2F';
    phoneEl.textContent = '⚠ No phone on file for this member';
  }

  await loadCartReceiptNameOptions(familyNo);
}

async function loadCartReceiptNameOptions(familyNo) {
  const sel = document.getElementById('cart-receipt-name-select');
  const freeText = document.getElementById('cart-receipt-name');
  if (!sel) return;

  const { data: members, error } = await db.from('dr_family_individuals')
    .select('person_name').eq('org_id', currentOrgId).eq('family_no', familyNo)
    .order('is_head', { ascending: false });
  if (error) console.error('loadCartReceiptNameOptions failed:', error.message);

  sel.innerHTML = `
    <option value="">-- Same as Donor --</option>
    ${(members || []).map(m => `<option value="${m.person_name.replace(/"/g, '&quot;')}">${m.person_name}</option>`).join('')}
    <option value="__other__">Other (type name below)</option>
  `;
  sel.style.display = 'block';
  freeText.style.display = 'none';
  freeText.value = '';
}

function onCartReceiptNameSelectChange() {
  const sel = document.getElementById('cart-receipt-name-select');
  const freeText = document.getElementById('cart-receipt-name');
  if (sel.value === '__other__') {
    freeText.style.display = 'block';
    freeText.value = '';
    freeText.focus();
  } else {
    freeText.style.display = 'none';
    freeText.value = '';
  }
}

// Clears the donor name/phone/member-selection fields after a successful
// save so the form is ready for the NEXT donor immediately — previously
// only currentCart (the items) was cleared; the donor's name/phone/selected
// member stayed on screen, so the cashier had to manually clear them (or
// navigate away and back to Donation Entry) before starting the next
// person. Deliberately leaves the Donor Type selector (Other/Member) as-is
// — most donors at a stretch are the same type, so not resetting that saves
// a click rather than costing one.
function resetCartDonorFields() {
  const nameEl = document.getElementById('cart-other-name');
  if (nameEl) nameEl.value = '';
  for (let i = 0; i < 10; i++) {
    const box = document.getElementById('ph-' + i);
    if (box) box.value = '';
  }
  const hiddenPhone = document.getElementById('cart-other-phone');
  if (hiddenPhone) hiddenPhone.value = '';
  clearCartMember();
}

function clearCartMember() {
  modalSelectedMember = null;
  document.getElementById('cart-selected-member').style.display = 'none';
  document.getElementById('cart-member-search').value = '';
  document.getElementById('cart-member-results').style.display = 'none';
  const sel = document.getElementById('cart-receipt-name-select');
  const freeText = document.getElementById('cart-receipt-name');
  sel.style.display = 'none';
  sel.innerHTML = '';
  freeText.style.display = 'block';
  freeText.value = '';
}

function getCartPayer() {
  const donorType = document.getElementById('cart-donor-type').value;
  if (donorType === 'other') {
    const name = document.getElementById('cart-other-name').value.trim();
    const phone = document.getElementById('cart-other-phone').value.trim();
    if (!name) { showToast('Enter donor name', 'error'); return null; }
    if (phone.length !== 10) { showToast('Enter a 10-digit phone number', 'error'); return null; }
    return { memberId: null, name, phone, familyNo: null };
  } else if (donorType === 'member') {
    if (!modalSelectedMember) { showToast('Select a member', 'error'); return null; }
    return { memberId: modalSelectedMember.id, name: modalSelectedMember.name, phone: modalSelectedMember.phone || null, familyNo: modalSelectedMember.familyNo };
  }
  showToast('Select donor type first', 'error');
  return null;
}

function getCartReceiptName() {
  const sel = document.getElementById('cart-receipt-name-select');
  if (sel && sel.style.display !== 'none' && sel.value && sel.value !== '__other__') {
    return sel.value;
  }
  return document.getElementById('cart-receipt-name').value.trim();
}

// ========== SAVE CART ==========
function buildCartRecords(payer, receiptName) {
  return currentCart.map(c => ({
    org_id: currentOrgId,
    event_id: c.headType !== 'general' ? entryEventId : null,
    head_type: c.headType === 'swapna_item' ? 'swapna_item' : c.headType === 'swapna' ? 'swapna' : 'general_head',
    swapna_item_id: c.headType === 'swapna_item' ? c.headId : null,
    swapna_id: c.headType === 'swapna' ? c.headId : null,
    general_head_id: c.headType === 'general' ? c.headId : null,
    member_id: payer.memberId,
    donor_name: payer.name,
    receipt_name: receiptName || null,
    family_no: payer.familyNo || null,
    phone: payer.phone || null,
    amount: c.amount,
    mun_qty: c.unit === 'mun' ? c.qty : null,
    rate_per_mun_used: c.unit === 'mun' ? c.rate : null,
    aani_qty: c.unit === 'aani' ? c.qty : null,
    rate_per_aani_used: c.unit === 'aani' ? c.rate : null,
    pass_qty: c.passQty || null,
    note: (c.notePrompt && c.noteText) ? (c.notePrompt + ': ' + c.noteText) : null,
    entered_by: currentUser?.id || null
  }));
}

async function generateTokenFromCart(btn) {
  if (currentCart.length === 0) { showToast('Add at least one item first', 'error'); return; }
  const payer = getCartPayer();
  if (!payer) return;
  // Guard against a double-click/double-tap creating two separate tokens for
  // the same cart before the first request finishes and the cart clears —
  // the button gives no other feedback that anything is happening, so a
  // cashier used to instant response taps again and both requests go through.
  if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Saving…'; }
  const receiptName = getCartReceiptName();
  const total = currentCart.reduce((s, c) => s + c.amount, 0);

  try {
    const { data: token, error: tErr } = await db.from('dr_receipt_tokens').insert({
      org_id: currentOrgId,
      member_id: payer.memberId,
      payer_name: payer.name,
      phone: payer.phone,
      family_no: payer.familyNo,
      total_amount: total,
      created_by: currentUser?.id || null,
      status: 'pending'
    }).select().single();
    if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }

    const records = buildCartRecords(payer, receiptName).map(r => ({ ...r, token_id: token.id }));
    const { data: saved, error: dErr } = await db.from('dr_donations').insert(records).select();
    if (dErr) { showToast('Error: ' + dErr.message, 'error'); return; }

    showToast(`✅ All entries saved successfully — 🎫 Token issued for ${formatAmount(total)}. Give the slip to the donor.`, 'success');
    lastSavedDonationId = saved[saved.length - 1].id;

    saved.forEach((s, i) => recentEntries.unshift({ id: s.id, donor: s.donor_name, family: s.family_no || '—', phone: s.phone || '—', head: currentCart[i]?.headName || '—', amount: s.amount, munQty: s.mun_qty, passQty: s.pass_qty }));
    updateRecentEntries();

    showTokenSlip(token.id);

    currentCart = [];
    renderCartList();
    resetCartDonorFields();
    await loadDay1HeadsEntry();
    if (entrySelectedDay) await loadDayTabHeadsEntry();
  } finally {
    // On success renderCartList() replaces this button (cart-actions hides
    // since the cart is now empty); on an error path above it's still on
    // screen, so re-enable it so the cashier isn't stuck.
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = '🎫 Token — Collect Later'; }
  }
}

function toggleCartPaidNowRefInput() {
  const mode = document.getElementById('cart-paidnow-mode')?.value;
  const refInput = document.getElementById('cart-paidnow-ref');
  if (refInput) refInput.style.display = mode === 'online' ? 'inline-block' : 'none';
}

// For a donor paying in full, right now, at this counter — skips the
// pending-token -> Token Desk -> confirm-received detour entirely.
// Mirrors generateManualReceiptFromCart below, except the receipt number
// is left for the normal auto-assign RPC to hand out at print time (via
// showCombinedTokenReceipt -> getOrAssignReceiptNo), since this is a brand
// new payment, not a back-entered old paper receipt with its own number.
async function collectNowFromCart(btn) {
  if (currentCart.length === 0) { showToast('Add at least one item first', 'error'); return; }
  const payer = getCartPayer();
  if (!payer) return;
  const paymentMode = document.getElementById('cart-paidnow-mode')?.value || 'cash';
  const paymentRef = paymentMode === 'online'
    ? (document.getElementById('cart-paidnow-ref')?.value || '').trim() || null
    : null;
  const receiptName = getCartReceiptName();
  const total = currentCart.reduce((s, c) => s + c.amount, 0);

  // Same stop-and-check as the Token Desk flow — see tokens.js
  // confirmTokenReceived() for why this matters (real repeated mistakes,
  // caught only after the receipt was already printed and handed out).
  const confirmMsg = `Confirm payment method before saving:\n\n₹${total.toLocaleString('en-IN')} received via ${paymentMode === 'online' ? 'ONLINE' : 'CASH'}${paymentRef ? ' (Ref: ' + paymentRef + ')' : ''}\n\nIs this correct?`;
  if (!confirm(confirmMsg)) return;

  if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Saving…'; }

  try {
    const nowIso = new Date().toISOString();
    const { data: token, error: tErr } = await db.from('dr_receipt_tokens').insert({
      org_id: currentOrgId,
      member_id: payer.memberId,
      payer_name: payer.name,
      phone: payer.phone,
      family_no: payer.familyNo,
      total_amount: total,
      created_by: currentUser?.id || null,
      status: 'paid',
      created_at: nowIso,
      paid_at: nowIso,
      payment_mode: paymentMode,
      payment_ref: paymentRef
    }).select().single();
    if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }

    const records = buildCartRecords(payer, receiptName).map(r => ({ ...r, token_id: token.id, received_amount: r.amount, payment_mode: paymentMode, payment_ref: paymentRef, created_at: nowIso }));
    const { data: saved, error: dErr } = await db.from('dr_donations').insert(records).select();
    if (dErr) { showToast('Error: ' + dErr.message, 'error'); return; }

    showToast('✅ Payment received — opening receipt', 'success');
    lastSavedDonationId = saved[saved.length - 1].id;

    saved.forEach((s, i) => recentEntries.unshift({ id: s.id, donor: s.donor_name, family: s.family_no || '—', phone: s.phone || '—', head: currentCart[i]?.headName || '—', amount: s.amount, munQty: s.mun_qty, passQty: s.pass_qty }));
    updateRecentEntries();

    await showCombinedTokenReceipt(token.id);

    currentCart = [];
    renderCartList();
    resetCartDonorFields();
    await loadDay1HeadsEntry();
    if (entrySelectedDay) await loadDayTabHeadsEntry();
  } finally {
    // On success renderCartList() replaces this button (cart-actions hides
    // since the cart is now empty); on an error path above it's still on
    // screen, so re-enable it so the cashier isn't stuck.
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = '💰 Paid Now — Print Receipt'; }
  }
}

function toggleManualReceiptEntry() {
  const row = document.getElementById('cart-manual-receipt-row');
  if (!row) return;
  const showing = row.style.display !== 'none';
  row.style.display = showing ? 'none' : 'flex';
  if (!showing) document.getElementById('cart-manual-receipt-no')?.focus();
}

// For back-entering paper receipts written by hand before this token existed
// (e.g. receipts 1-37 from before the app was in use) — skips the
// pending → Token Desk → receive-amount flow entirely since these are
// already fully paid on paper, and takes the exact receipt number instead
// of the next one off the counter, so the app's numbering doesn't collide
// with numbers already handed out.
function toggleManualRefInput() {
  const mode = document.getElementById('cart-manual-payment-mode')?.value;
  const refInput = document.getElementById('cart-manual-payment-ref');
  if (refInput) refInput.style.display = mode === 'online' ? 'inline-block' : 'none';
}

async function generateManualReceiptFromCart(btn) {
  if (currentCart.length === 0) { showToast('Add at least one item first', 'error'); return; }
  const payer = getCartPayer();
  if (!payer) return;
  const noInput = document.getElementById('cart-manual-receipt-no');
  const manualNo = parseInt(noInput?.value, 10);
  if (!manualNo || manualNo <= 0) { showToast('Enter a valid receipt number', 'error'); return; }
  const dateInput = document.getElementById('cart-manual-receipt-date');
  const paymentMode = document.getElementById('cart-manual-payment-mode')?.value || 'cash';
  const paymentRef = paymentMode === 'online'
    ? (document.getElementById('cart-manual-payment-ref')?.value || '').trim() || null
    : null;
  const receiptName = getCartReceiptName();
  const total = currentCart.reduce((s, c) => s + c.amount, 0);

  // Same stop-and-check as the Token Desk flow — see js/tokens.js
  // confirmTokenReceived() for why this matters (real repeated mistakes,
  // caught only after the receipt was already printed and handed out).
  const confirmMsg = `Confirm payment method before saving:\n\n₹${total.toLocaleString('en-IN')} for Receipt No. ${manualNo} via ${paymentMode === 'online' ? 'ONLINE' : 'CASH'}${paymentRef ? ' (Ref: ' + paymentRef + ')' : ''}\n\nIs this correct?`;
  if (!confirm(confirmMsg)) return;

  if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Saving…'; }

  try {
    const [{ count: c1 }, { count: c2 }, { count: c3 }] = await Promise.all([
      db.from('dr_receipt_tokens').select('id', { count: 'exact', head: true }).eq('org_id', currentOrgId).eq('receipt_no', manualNo),
      db.from('dr_donations').select('id', { count: 'exact', head: true }).eq('org_id', currentOrgId).eq('receipt_no', manualNo),
      db.from('dr_token_splits').select('id', { count: 'exact', head: true }).eq('org_id', currentOrgId).eq('receipt_no', manualNo)
    ]);
    if ((c1 || 0) + (c2 || 0) + (c3 || 0) > 0) {
      showToast(`Receipt No. ${manualNo} is already used — check Receipt Register`, 'error');
      return;
    }

    // receipt_no_assigned_at is what the Receipt Register filters/searches
    // by (it's normally stamped by the auto-assign RPC, which we're
    // bypassing here) — set it directly so this back-entry shows up in the
    // Register and is reprintable from any admin's device, exactly like a
    // normal receipt.
    // An optional date box lets this back-entry carry the paper receipt's
    // real date instead of today's — same keep-the-time/swap-the-day
    // approach as the Receipt Register's own date-correction field (see
    // tokens.js editPaymentModeModal), so this stays one consistent
    // pattern across the app rather than two different date conventions.
    const now = new Date();
    if (dateInput?.value) {
      const [y, m, d] = dateInput.value.split('-').map(Number);
      now.setFullYear(y, m - 1, d);
    }
    const nowIso = now.toISOString();
    const { data: token, error: tErr } = await db.from('dr_receipt_tokens').insert({
      org_id: currentOrgId,
      member_id: payer.memberId,
      payer_name: payer.name,
      phone: payer.phone,
      family_no: payer.familyNo,
      total_amount: total,
      created_by: currentUser?.id || null,
      status: 'paid',
      created_at: nowIso,
      paid_at: nowIso,
      receipt_no: manualNo,
      receipt_no_assigned_at: nowIso,
      payment_mode: paymentMode,
      payment_ref: paymentRef
    }).select().single();
    if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }

    // Push the auto-assign counter past this manually-claimed number —
    // without this, a later normal entry's auto-assigned number can
    // naturally arrive at the same number again (real collision hit
    // 2026-11-30: a manual back-entry claimed #319, the counter was never
    // told, and #319 got auto-assigned a second time two months later).
    await db.rpc('dr_bump_receipt_counter', { p_org_id: currentOrgId, p_used_no: manualNo });

    const records = buildCartRecords(payer, receiptName).map(r => ({ ...r, token_id: token.id, received_amount: r.amount, payment_mode: paymentMode, payment_ref: paymentRef, created_at: nowIso }));
    const { data: saved, error: dErr } = await db.from('dr_donations').insert(records).select();
    if (dErr) { showToast('Error: ' + dErr.message, 'error'); return; }

    showToast(`✅ Saved as Receipt No. ${manualNo} — opening receipt`, 'success');
    lastSavedDonationId = saved[saved.length - 1].id;

    saved.forEach((s, i) => recentEntries.unshift({ id: s.id, donor: s.donor_name, family: s.family_no || '—', phone: s.phone || '—', head: currentCart[i]?.headName || '—', amount: s.amount, munQty: s.mun_qty, passQty: s.pass_qty }));
    updateRecentEntries();

    showCombinedTokenReceipt(token.id);

    currentCart = [];
    renderCartList();
    resetCartDonorFields();
    if (noInput) noInput.value = '';
    if (dateInput) dateInput.value = '';
    const refInput = document.getElementById('cart-manual-payment-ref');
    if (refInput) { refInput.value = ''; refInput.style.display = 'none'; }
    await loadDay1HeadsEntry();
    if (entrySelectedDay) await loadDayTabHeadsEntry();
  } finally {
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = 'Save as Already-Paid'; }
  }
}

// Both "Find & Generate Token" and the Recent Entries "select + Generate
// Token for Selected" flow (bundleDonationsIntoToken/
// generateTokenFromRecentSelection, plus the .recent-entry-check checkbox
// column) removed 2026-09-13 — user request, checked first: zero
// dr_donations rows have ever existed with token_id null in this org's
// data. Both existed for a "Save Individually" flow from earlier in the
// app's history that no longer exists; every donation has required a
// token from entry onward for as long as there's been real data, so both
// flows would always reject with "already has a token" if attempted today.

function updateRecentEntries() {
  const el = document.getElementById('recent-entries');
  if (!el || recentEntries.length === 0) return;
  el.innerHTML = `
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead>
          <tr><th>Donor</th><th>Phone</th><th>Head</th><th>Amount</th><th>Actions</th></tr>
        </thead>
        <tbody>
          ${recentEntries.slice(0, 10).map(e => `
            <tr>
              <td>${e.donor}</td>
              <td>${e.phone || '—'}</td>
              <td style="font-size:12px;">${e.head}</td>
              <td><strong>${formatAmount(e.amount)}</strong>${e.munQty ? `<div style="font-size:11px;color:var(--text-muted);">${e.munQty} mun</div>` : ''}${e.passQty ? `<div style="font-size:11px;color:var(--text-muted);">${e.passQty} pass${e.passQty === 1 ? '' : 'es'}</div>` : ''}</td>
              <td>
                <div style="display:flex;gap:4px;">
                  <button class="btn-sm btn-secondary" onclick="showDonationReceipt('${e.id}')">🧾</button>
                  ${e.passQty > 1 ? `<button class="btn-sm" style="background:#1565C0;color:white;" onclick="printPassSlips('${e.id}')" title="Print ${e.passQty} separate pass slips">🎟 ${e.passQty}</button>` : ''}
                  <button class="btn-sm" style="background:#25D366;color:white;" onclick="whatsappDonation('${e.id}')">📲</button>
                  ${isAdmin() ? `<button class="btn-sm btn-danger" onclick="deleteDonation('${e.id}','entry')">✕</button>` : ''}
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function whatsappDonation(id) {
  const e = recentEntries.find(r => r.id === id);
  if (!e) return;
  const msg = `🛕 *Derasar Boli - Pending Donation*\n\n` +
    `👤 Donor: ${e.donor}\n` +
    `📱 Phone: ${e.phone || '—'}\n` +
    `🏠 Family: ${e.family || '—'}\n` +
    `📋 Head: ${e.head}\n` +
    `💰 Amount Pledged: ${formatAmount(e.amount)}${e.munQty ? ' (' + e.munQty + ' mun)' : ''}\n` +
    `⏳ Payment Pending — kindly complete at your earliest convenience.\n\n` +
    `🙏 Jai Jinendra`;
  window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
}

function printLastReceipt() {
  if (lastSavedDonationId) showDonationReceipt(lastSavedDonationId);
}

// ========== EDIT / DELETE DONATIONS ==========
async function showEditDonationModal(id, refreshFn) {
  const { data: d, error } = await db.from('dr_donations').select('*').eq('id', id).eq('org_id', currentOrgId).single();
  if (error || !d) { showToast('Could not load', 'error'); return; }

  showModal(`
    <div class="modal-title">Edit Donation</div>
    <input type="hidden" id="edit-don-created-at" value="${d.created_at || ''}" />
    <div style="font-size:13px;color:var(--text-muted);margin-bottom:14px;">
      <strong>${d.donor_name}</strong>${d.family_no ? ' · Family: ' + d.family_no : ''}
    </div>
    <div class="form-group">
      <label>Donor Name</label>
      <input type="text" id="edit-don-name" value="${d.donor_name || ''}" />
    </div>
    <div class="form-group">
      <label>Phone</label>
      <input type="tel" id="edit-don-phone" value="${d.phone || ''}" placeholder="Mobile number" />
    </div>
    <div class="form-group">
      <label>Receipt In Name Of (optional)</label>
      <input type="text" id="edit-don-receipt-name" value="${d.receipt_name || ''}" placeholder="Leave blank to use donor's name" />
    </div>
    ${d.mun_qty ? `
      <div class="form-group">
        <label>Quantity (Mun)</label>
        <input type="number" id="edit-don-mun-qty" value="${d.mun_qty}" min="0.01" step="0.01" />
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">@ ₹${d.rate_per_mun_used}/mun</div>
        <input type="hidden" id="edit-don-mun-rate" value="${d.rate_per_mun_used}" />
      </div>
    ` : d.aani_qty ? `
      <div class="form-group">
        <label>Quantity (Aani)</label>
        <input type="number" id="edit-don-aani-qty" value="${d.aani_qty}" min="0.01" step="0.01" />
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">@ ₹${d.rate_per_aani_used}/aani</div>
        <input type="hidden" id="edit-don-aani-rate" value="${d.rate_per_aani_used}" />
      </div>
    ` : `
      <div class="form-group">
        <label>Amount</label>
        <input type="number" id="edit-don-amount" value="${d.amount}" min="1" />
      </div>
    `}
    <div class="modal-actions">
      <button class="btn-primary" onclick="updateDonation('${id}','${refreshFn}')">Update</button>
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

async function updateDonation(id, refreshFn) {
  const entryCreatedAt = document.getElementById('edit-don-created-at')?.value;
  if (await guardLockedEdit(entryCreatedAt)) return;

  const donor_name = document.getElementById('edit-don-name').value.trim();
  const phone = document.getElementById('edit-don-phone').value.trim();
  const receipt_name = document.getElementById('edit-don-receipt-name').value.trim();

  const munQtyInput = document.getElementById('edit-don-mun-qty');
  const aaniQtyInput = document.getElementById('edit-don-aani-qty');
  const update = { donor_name, phone: phone || null, receipt_name: receipt_name || null };

  if (munQtyInput) {
    const munQty = parseFloat(munQtyInput.value);
    const rate = parseFloat(document.getElementById('edit-don-mun-rate').value);
    if (!munQty || munQty <= 0) { showToast('Enter valid mun quantity', 'error'); return; }
    update.mun_qty = munQty;
    update.amount = munQty * rate;
  } else if (aaniQtyInput) {
    const aaniQty = parseFloat(aaniQtyInput.value);
    const rate = parseFloat(document.getElementById('edit-don-aani-rate').value);
    if (!aaniQty || aaniQty <= 0) { showToast('Enter valid aani quantity', 'error'); return; }
    update.aani_qty = aaniQty;
    update.amount = aaniQty * rate;
  } else {
    const amount = parseFloat(document.getElementById('edit-don-amount').value);
    if (!amount || amount <= 0) { showToast('Enter valid amount', 'error'); return; }
    update.amount = amount;
  }

  const { error } = await db.from('dr_donations')
    .update(update)
    .eq('id', id).eq('org_id', currentOrgId);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }

  closeModal();
  showToast('Donation updated!', 'success');
  if (refreshFn === 'live') loadLiveData();
  else if (refreshFn === 'reports') loadReport();
}

// Guards against silently orphaning an already-paid/printed receipt.
// The plain per-line ✕ delete used to have no awareness of the parent
// dr_receipt_tokens row at all — deleting the last (or only) line under a
// token that had already been marked paid/receipted left that token stuck
// showing a receipt number with zero items behind it, unprintable
// (showCombinedTokenReceipt bails when it finds no lines). Real incident:
// 2026-09-08, receipt #7 (Gurupujan, Paryushan) went unprintable this way.
async function deleteDonation(id, refreshFn) {
  const { data: d, error: dErr } = await db.from('dr_donations')
    .select('id, token_id, receipt_no, received_amount, created_at')
    .eq('id', id).eq('org_id', currentOrgId).single();
  if (dErr || !d) { showToast('Could not load donation', 'error'); return; }
  if (await guardLockedEdit(d.created_at)) return;

  let token = null;
  let siblingCount = 0;
  if (d.token_id) {
    const { data: t, error: tokErr } = await db.from('dr_receipt_tokens')
      .select('status, receipt_no, token_no').eq('id', d.token_id).single();
    if (tokErr) {
      // Can't verify whether this line's parent token is already paid — refuse
      // to delete rather than risk silently orphaning a paid/printed receipt
      // the way receipt #7 did on 2026-09-08 when this guard was bypassed.
      showToast('Could not verify this item\'s receipt status (' + tokErr.message + ') — try again before deleting', 'error');
      return;
    }
    token = t || null;
    const { count, error: countErr } = await db.from('dr_donations')
      .select('id', { count: 'exact', head: true }).eq('token_id', d.token_id);
    if (countErr) {
      showToast('Could not verify this item\'s receipt status (' + countErr.message + ') — try again before deleting', 'error');
      return;
    }
    siblingCount = count || 0;
  }

  const tokenAlreadyPaid = token && ['paid', 'paid_awaiting_split', 'allocated'].includes(token.status);
  const standaloneAlreadyReceipted = !d.token_id && (d.receipt_no || parseFloat(d.received_amount || 0) > 0);

  // Deleting the only remaining line under an already-paid token leaves the
  // token orphaned (receipt number assigned, zero items, unprintable) —
  // block outright rather than warn, since there's no way to recover the
  // line's original amount/head from the token row alone once it's gone.
  if (tokenAlreadyPaid && siblingCount <= 1) {
    showToast(
      `⚠️ This is the only item on Token #${token.token_no}${token.receipt_no ? ' / Receipt #' + token.receipt_no : ''}, which is already paid. Deleting it would make the receipt unprintable with no way to recover it. Cancel the whole token from the Tokens tab instead if this payment needs to be voided.`,
      'error'
    );
    return;
  }

  const warning = (tokenAlreadyPaid || standaloneAlreadyReceipted)
    ? `⚠️ This donation was already ${token ? `paid on Token #${token.token_no}` : 'received'}${(token?.receipt_no || d.receipt_no) ? ' and Receipt #' + (token?.receipt_no || d.receipt_no) + ' was already printed' : ''}. Deleting it now will NOT update that receipt — the receipt will still show it, but the record will be gone. This cannot be undone. Delete anyway?`
    : 'Delete this donation entry? This cannot be undone.';

  if (!confirm(warning)) return;

  const { error } = await db.from('dr_donations').delete().eq('id', id).eq('org_id', currentOrgId);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  showToast('Donation deleted');
  if (refreshFn === 'live') loadLiveData();
  else if (refreshFn === 'reports') loadReport();
  else if (refreshFn === 'entry') {
    recentEntries = recentEntries.filter(e => e.id !== id);
    updateRecentEntries();
  }
}
