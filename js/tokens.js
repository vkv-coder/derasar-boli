// ==========================================
// DERASAR BOLI - Token Desk (Received + Print)
// Rendered as a section inside the Reports page (not its own tab). Entry
// page's "Paid Now" button bypasses this screen entirely for same-counter
// payments — what lands here is only genuine pending tokens from "Token —
// Collect Later" (a pledge/auction bid to be paid afterward). The admin
// looks one up (by name, phone, or token number), confirms cash received,
// and prints immediately for the common single-name case, or defers to
// split-allocation for large auction amounts where the donor wants the
// receipt divided across family names.
// ==========================================

// Simple sequential number (dr_receipt_tokens.token_no, assigned by a DB
// trigger on insert) — not derived from the id, so it's short and easy to
// type/search at the payment counter.
function tokenDisplayCode(t) {
  return String(t.token_no ?? '—');
}

// Latest filtered rows, kept for the Print button — mirrors the pattern
// already used for registerRows/multiFinderRows elsewhere in Reports.
let pendingTokensListRows = [];
let pendingDonorGroupRows = [];

// Collapsed by default — this whole desk is only needed for the
// occasional case of going back to an OLD token to record its payment;
// the normal flow generates a fresh token instead, so these two full
// lists don't need to sit open (and take up scroll) on every visit to
// Reports. Each header shows a live count badge so it's still obvious
// at a glance whether anything's waiting, without opening it.
let tokenDeskCollapsed = { tokens: true, donorGroup: true };

function toggleTokenDeskSection(key) {
  tokenDeskCollapsed[key] = !tokenDeskCollapsed[key];
  const body = document.getElementById('tds-body-' + key);
  const chevron = document.getElementById('tds-chevron-' + key);
  if (body) body.style.display = tokenDeskCollapsed[key] ? 'none' : 'block';
  if (chevron) chevron.textContent = tokenDeskCollapsed[key] ? '▸' : '▾';
}

function setTdsCount(key, n) {
  const el = document.getElementById('tds-count-' + key);
  if (el) el.textContent = n > 0 ? `(${n})` : '';
}

function tokenDeskSectionHTML() {
  return `
    <div class="card">
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;cursor:pointer;" onclick="toggleTokenDeskSection('tokens')">
        <span><span id="tds-chevron-tokens">${tokenDeskCollapsed.tokens ? '▸' : '▾'}</span> 🎫 Tokens — Received &amp; Print <span id="tds-count-tokens" style="font-size:11px;font-weight:600;color:var(--text-muted);"></span></span>
        <button class="btn-sm btn-secondary" onclick="event.stopPropagation();printPendingTokensList()">🖨 Print List</button>
      </div>
      <div id="tds-body-tokens" style="display:${tokenDeskCollapsed.tokens ? 'none' : 'block'};">
        <div class="form-group">
          <input type="text" id="token-search" placeholder="Search by name, phone, or token no. (e.g. 12)..." oninput="loadTokensList()" />
        </div>
        <div id="tokens-list">Loading...</div>
      </div>
    </div>
    <div class="card">
      <div class="card-title" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;cursor:pointer;" onclick="toggleTokenDeskSection('donorGroup')">
        <span><span id="tds-chevron-donorGroup">${tokenDeskCollapsed.donorGroup ? '▸' : '▾'}</span> 👥 Consolidated by Donor — Unpaid <span id="tds-count-donorGroup" style="font-size:11px;font-weight:600;color:var(--text-muted);"></span></span>
        <button class="btn-sm btn-secondary" onclick="event.stopPropagation();printDonorGroupList()">🖨 Print List</button>
      </div>
      <div id="tds-body-donorGroup" style="display:${tokenDeskCollapsed.donorGroup ? 'none' : 'block'};">
        <p style="font-size:11px;color:var(--text-muted);margin-bottom:8px;">One donor may have several separate pending tokens (e.g. gave to more than one head) — this groups all of them together with a combined total still to receive.</p>
        <div id="donor-group-list">Loading...</div>
      </div>
    </div>
  `;
}

async function loadTokensList() {
  const el = document.getElementById('tokens-list');
  if (!el) return;

  const { data: tokens, error } = await db.from('dr_receipt_tokens')
    .select('*').eq('org_id', currentOrgId)
    .in('status', ['pending', 'paid_awaiting_split'])
    .order('created_at', { ascending: false });

  if (error) { el.innerHTML = `<p style="color:var(--danger);">Error: ${error.message}</p>`; return; }

  // Allocated tokens don't just vanish — they stay on this list until every
  // split receipt has actually been printed (dr_token_splits.receipt_no is
  // only set once showSplitReceipt() runs for that row), not merely allocated.
  const { data: allocatedTokens, error: allocatedErr } = await db.from('dr_receipt_tokens')
    .select('*, dr_token_splits(id, receipt_no)')
    .eq('org_id', currentOrgId)
    .eq('status', 'allocated')
    .order('created_at', { ascending: false });

  if (allocatedErr) { el.innerHTML = `<p style="color:var(--danger);">Error: ${allocatedErr.message}</p>`; return; }

  const incompletePrint = (allocatedTokens || [])
    .filter(t => (t.dr_token_splits || []).some(s => !s.receipt_no))
    .map(t => ({
      ...t,
      _printStatus: true,
      _printed: (t.dr_token_splits || []).filter(s => s.receipt_no).length,
      _splitTotal: (t.dr_token_splits || []).length
    }));

  const allTokens = [...(tokens || []), ...incompletePrint];
  setTdsCount('tokens', allTokens.length);

  if (allTokens.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No tokens awaiting action.</p>`;
    return;
  }

  const tokenIds = allTokens.map(t => t.id);
  const { data: lines } = await db.from('dr_donations').select('token_id').in('token_id', tokenIds);
  const countByToken = {};
  (lines || []).forEach(l => { countByToken[l.token_id] = (countByToken[l.token_id] || 0) + 1; });

  const q = (document.getElementById('token-search')?.value || '').toLowerCase().trim();
  const filtered = q
    ? allTokens.filter(t =>
        (t.payer_name || '').toLowerCase().includes(q) ||
        (t.phone || '').toLowerCase().includes(q) ||
        tokenDisplayCode(t).toLowerCase().includes(q))
    : allTokens;

  pendingTokensListRows = filtered
    .slice()
    .sort((a, b) => (a.token_no ?? 0) - (b.token_no ?? 0))
    .map(t => ({
      tokenNo: tokenDisplayCode(t),
      name: t.payer_name,
      phone: t.phone || '—',
      amount: parseFloat(t.total_amount),
      status: t.status === 'pending' ? 'Pending'
        : t._printStatus ? `Printed ${t._printed}/${t._splitTotal}`
        : 'Paid — Split Pending'
    }));

  renderDonorGroupList(filtered);

  if (filtered.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No matching tokens.</p>`;
    return;
  }

  el.innerHTML = `
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>Code</th><th>Payer</th><th>Phone</th><th>Items</th><th>Amount</th><th>Amt Received</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${filtered.map(t => `
            <tr>
              <td style="font-size:12px;">${tokenDisplayCode(t)}</td>
              <td><strong>${t.payer_name}</strong></td>
              <td style="font-size:12px;">${t.phone || '—'}</td>
              <td>${countByToken[t.id] || 0}</td>
              <td><strong>${formatAmount(parseFloat(t.total_amount))}</strong></td>
              <td>
                ${t.status === 'pending' ? `
                  <input type="number" id="token-recd-${t.id}" placeholder="0" min="0" step="0.01"
                    style="width:90px;padding:4px 6px;border:1.5px solid var(--border);border-radius:6px;font-size:13px;font-weight:600;" />
                  <select id="token-mode-${t.id}" onchange="toggleTokenRefInput('${t.id}')" style="width:90px;padding:4px 2px;border:1.5px solid var(--border);border-radius:6px;font-size:12px;margin-top:3px;">
                    <option value="cash" selected>💵 Cash</option>
                    <option value="online">📱 Online</option>
                  </select>
                  <input type="text" id="token-ref-${t.id}" placeholder="Chq/UPI No." style="display:none;width:100px;padding:4px 6px;border:1.5px solid var(--border);border-radius:6px;font-size:12px;margin-top:3px;" />
                  <input type="date" id="token-date-${t.id}" title="Leave blank for today — only set this if the money actually came in earlier and you're just entering it now" style="width:100px;padding:4px 2px;border:1.5px solid var(--border);border-radius:6px;font-size:11px;margin-top:3px;" />
                ` : `
                  <div>${t.payment_mode === 'online' ? `📱 Online${t.payment_ref ? `<div style="font-size:11px;color:var(--text-muted);">${t.payment_ref}</div>` : ''}` : '💵 Cash'}</div>
                  <button class="btn-sm btn-secondary" style="font-size:11px;padding:2px 6px;margin-top:3px;" onclick="editPaymentModeModal('Token','${t.id}')">✏️ Edit</button>
                `}
              </td>
              <td>${
                t.status === 'pending' ? '<span style="color:#ff9800;">Pending</span>' :
                t._printStatus ? `<span style="color:#6A1B9A;">🖨 ${t._printed}/${t._splitTotal} Printed</span>` :
                '<span style="color:#1565C0;">Paid — Split Pending</span>'
              }</td>
              <td>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">
                  ${t.status === 'pending' ? `
                    <button class="btn-sm btn-primary" onclick="confirmTokenReceived('${t.id}', false, this)">✅ Print</button>
                    <button class="btn-sm btn-secondary" onclick="confirmTokenReceived('${t.id}', true, this)">✅ Split Later</button>
                    <button class="btn-sm btn-danger" onclick="cancelToken('${t.id}')">Cancel</button>
                  ` : t._printStatus ? `
                    <button class="btn-sm btn-primary" onclick="showTokenSplitsModal('${t.id}')">View &amp; Print Remaining</button>
                    ${t._printed === 0 ? `
                      <button class="btn-sm btn-secondary" onclick="undoTokenSplit('${t.id}')">↩ Undo Split</button>
                      <button class="btn-sm btn-danger" onclick="cancelToken('${t.id}')">Cancel</button>
                    ` : ''}
                  ` : `
                    <button class="btn-sm btn-primary" onclick="printTokenAsSingle('${t.id}')">🖨 Print as Single</button>
                    <button class="btn-sm btn-secondary" onclick="showAllocateTokenModal('${t.id}')">Split Into Names</button>
                    <button class="btn-sm btn-danger" onclick="cancelToken('${t.id}')">Cancel</button>
                  `}
                  <button class="btn-sm btn-secondary" onclick="showTokenSlip('${t.id}')">🖨 Slip</button>
                </div>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function showTokenSplitsModal(tokenId) {
  const { data: splits, error } = await db.from('dr_token_splits').select('*').eq('token_id', tokenId).order('created_at');
  if (error || !splits) { showToast('Could not load splits', 'error'); return; }
  await showAllocationResultsModal(splits, tokenId);
}

// Cash admin enters ONE amount against the whole token — left blank rather
// than pre-filled, so the cashier has to actually type what they counted
// instead of confirming the total by reflex. That single figure cascades
// to every item under it, scaled proportionally, so nobody has to type an
// amount per line. Entering the full total (the normal case) means every
// item is marked fully received exactly as listed.
function toggleTokenRefInput(tokenId) {
  const mode = document.getElementById(`token-mode-${tokenId}`)?.value;
  const refInput = document.getElementById(`token-ref-${tokenId}`);
  if (refInput) refInput.style.display = mode === 'online' ? 'block' : 'none';
}

async function confirmTokenReceived(tokenId, splitLater, btn) {
  const input = document.getElementById(`token-recd-${tokenId}`);
  const enteredAmount = input ? parseFloat(input.value) : NaN;
  if (!enteredAmount || enteredAmount <= 0) { showToast('Enter a valid received amount', 'error'); return; }
  const paymentMode = document.getElementById(`token-mode-${tokenId}`)?.value || 'cash';
  const paymentRef = paymentMode === 'online'
    ? (document.getElementById(`token-ref-${tokenId}`)?.value || '').trim() || null
    : null;

  // Optional backdate — left blank (meaning "today") unless the money
  // actually came in earlier and this is just the app catching up on the
  // paperwork (e.g. large cash counted/verified over several days, or an
  // online payment entered a few days after it landed). Only the DATE
  // shown on the receipt changes; the receipt NUMBER still comes from
  // today's real next-in-line sequence via getOrAssignReceiptNo — same
  // relationship a paper receipt book has between its pre-printed number
  // and whatever date you happen to write on a given day.
  const dateInput = document.getElementById(`token-date-${tokenId}`);
  let backdatedIso = null;
  if (dateInput?.value) {
    const [y, m, d] = dateInput.value.split('-').map(Number);
    const now = new Date();
    now.setFullYear(y, m - 1, d);
    backdatedIso = now.toISOString();
  }

  // Explicit stop-and-check before it's written and printed — the mode
  // select silently defaults to Cash, so a cashier who doesn't notice/change
  // it for an Online payment produces a receipt with the wrong method on it
  // (real, repeated incidents 2026-09-08/09, corrected by hand afterward
  // each time). This is the one point that's cheap to fix after the fact
  // becomes expensive (already printed, already handed to the donor).
  const confirmMsg = `Confirm payment method before saving:\n\n₹${enteredAmount.toLocaleString('en-IN')} received via ${paymentMode === 'online' ? 'ONLINE' : 'CASH'}${paymentRef ? ' (Ref: ' + paymentRef + ')' : ''}${backdatedIso ? `\nReceipt will be dated ${dateInput.value.split('-').reverse().join('-')} (not today)` : ''}\n\nIs this correct?`;
  if (!confirm(confirmMsg)) return;

  // The row still reads "Pending" until loadTokensList() re-renders at the
  // end of this — several sequential DB round-trips away — so without an
  // immediate visual change here a cashier assumes the click didn't
  // register and clicks Print again, which is exactly how a token can end
  // up printed/received twice.
  const row = btn ? btn.closest('tr') : null;
  const rowButtons = row ? row.querySelectorAll('button') : [];
  if (row) {
    rowButtons.forEach(b => { b.disabled = true; });
    if (btn) btn.textContent = 'Saving…';
  }

  try {
    const { data: lines, error: lErr } = await db.from('dr_donations').select('id, amount').eq('token_id', tokenId);
    if (lErr || !lines || lines.length === 0) { showToast('Could not load token items', 'error'); return; }

    const lineTotal = lines.reduce((s, l) => s + parseFloat(l.amount), 0);
    const ratio = enteredAmount / lineTotal;

    for (const line of lines) {
      const recd = Math.round(parseFloat(line.amount) * ratio * 100) / 100;
      const lineUpdate = { received_amount: recd, payment_mode: paymentMode, payment_ref: paymentRef };
      if (backdatedIso) lineUpdate.created_at = backdatedIso;
      const { error } = await db.from('dr_donations')
        .update(lineUpdate)
        .eq('id', line.id);
      if (error) { showToast('Error: ' + error.message, 'error'); return; }
    }

    const newStatus = splitLater ? 'paid_awaiting_split' : 'paid';
    // paid_at always records the real moment this was actually processed
    // (never backdated) — created_at is what prints on the receipt and is
    // the only field the backdate box touches, so there's always a clear
    // trail distinguishing "when the money came in" from "when this was
    // entered" if that's ever questioned.
    const tokenUpdate = { status: newStatus, paid_at: new Date().toISOString(), payment_mode: paymentMode, payment_ref: paymentRef };
    if (backdatedIso) tokenUpdate.created_at = backdatedIso;
    const { error: tErr } = await db.from('dr_receipt_tokens')
      .update(tokenUpdate)
      .eq('id', tokenId);
    if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }

    showToast(splitLater ? '✅ Marked received — split & print whenever ready' : '✅ Received — opening receipt', 'success');
    await loadTokensList();
    if (!splitLater) showCombinedTokenReceipt(tokenId);
  } finally {
    // On success loadTokensList() has already replaced this row entirely;
    // on an error path above the row is still there, so unlock it.
    if (row && document.body.contains(row)) rowButtons.forEach(b => { b.disabled = false; });
  }
}

// Print a token's single combined receipt directly, skipping the split
// screen entirely — for a token that was marked "Split Later" but turns
// out not to need splitting (the normal case), and also how to finish a
// token right after Undo Split below. Marks the token 'paid' afterward so
// it drops off this pending list, matching what the original "✅ Print"
// button (at initial entry) already does.
async function printTokenAsSingle(tokenId) {
  await showCombinedTokenReceipt(tokenId);
  const { error } = await db.from('dr_receipt_tokens').update({ status: 'paid' }).eq('id', tokenId);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  await loadTokensList();
}

// Reverses a wrong "Split Into Names" allocation — deletes the split rows
// and puts the token back to "Paid — Split Pending" so it can be
// re-allocated correctly or printed as a single receipt instead. Only
// offered (see the button above) while NO split under this token has a
// receipt_no yet — re-checked here against the live DB too, since
// deleting a split whose receipt was already printed and handed to
// someone would silently orphan that paper receipt (it would still exist
// in the donor's hand, but vanish from the system with no record).
async function undoTokenSplit(tokenId) {
  const { data: tokenRow, error: tErr } = await db.from('dr_receipt_tokens').select('created_at').eq('id', tokenId).single();
  if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }
  if (await guardLockedEdit(tokenRow?.created_at)) return;
  const { data: splits, error } = await db.from('dr_token_splits').select('id, receipt_no').eq('token_id', tokenId);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  if ((splits || []).some(s => s.receipt_no)) {
    showToast('Cannot undo — one or more split receipts were already printed. Cancel/edit that specific receipt instead (Receipt Register).', 'error');
    return;
  }
  if (!confirm('Undo this split? The names entered will be removed and the token goes back to "Paid — Split Pending", ready to re-split or print as a single receipt.')) return;

  const { error: delErr } = await db.from('dr_token_splits').delete().eq('token_id', tokenId);
  if (delErr) { showToast('Error: ' + delErr.message, 'error'); return; }

  const { error: updErr } = await db.from('dr_receipt_tokens')
    .update({ status: 'paid_awaiting_split', allocated_by: null, allocated_at: null })
    .eq('id', tokenId);
  if (updErr) { showToast('Error: ' + updErr.message, 'error'); return; }

  showToast('✅ Split undone', 'success');
  await loadTokensList();
}

async function cancelToken(tokenId) {
  // A token that got as far as being split into names carries dr_token_splits
  // rows too, not just dr_donations lines — block cancelling if any of THOSE
  // already has a receipt_no (already printed and handed to a donor;
  // cancelling the parent token must not silently delete that record).
  const { data: tokenRow, error: tErr } = await db.from('dr_receipt_tokens').select('id, receipt_no, org_id, created_at').eq('id', tokenId).single();
  if (tErr) { showToast('Error: ' + tErr.message, 'error'); return; }
  if (await guardLockedEdit(tokenRow?.created_at)) return;
  const { data: splits, error: sErr } = await db.from('dr_token_splits').select('id, receipt_no').eq('token_id', tokenId);
  if (sErr) { showToast('Error: ' + sErr.message, 'error'); return; }
  if ((splits || []).some(s => s.receipt_no)) {
    showToast('Cannot cancel — one or more split receipts were already printed. Cancel/edit that specific receipt instead (Receipt Register).', 'error');
    return;
  }

  if (!confirm('Cancel this token? Its donation lines (and any split rows) will be deleted too. This cannot be undone.')) return;
  const { error: dErr } = await db.from('dr_donations').delete().eq('token_id', tokenId);
  if (dErr) { showToast('Error: ' + dErr.message, 'error'); return; }
  if (splits && splits.length > 0) {
    const { error: spErr } = await db.from('dr_token_splits').delete().eq('token_id', tokenId);
    if (spErr) { showToast('Error: ' + spErr.message, 'error'); return; }
  }
  const { error } = await db.from('dr_receipt_tokens').update({ status: 'cancelled' }).eq('id', tokenId).eq('org_id', currentOrgId);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }

  // Best-effort: this token's own receipt_no gets stamped the moment its
  // preview is built (before an actual print is ever confirmed — see
  // getOrAssignReceiptNo in receipt.js). Give it back so the next receipt
  // doesn't skip a number, unless something has already been numbered since
  // (then the gap is unavoidable and correctly left as-is).
  if (tokenRow && tokenRow.receipt_no) {
    await db.rpc('dr_release_receipt_no', { p_org_id: tokenRow.org_id, p_no: tokenRow.receipt_no });
  }

  showToast('Token cancelled');
  await loadTokensList();
}

async function showAllocateTokenModal(tokenId) {
  const { data: t, error } = await db.from('dr_receipt_tokens').select('*').eq('id', tokenId).single();
  if (error || !t) { showToast('Could not load token', 'error'); return; }

  showModal(`
    <div class="modal-title">Allocate Token — ${t.payer_name}</div>
    <div style="font-size:13px;color:var(--text-muted);margin-bottom:12px;">Total: ${formatAmount(parseFloat(t.total_amount))}</div>
    <div id="token-allocate-builder">${renderSplitRows('token-alloc-rows', t.total_amount, t.family_no, t.payer_name)}</div>
    <div class="modal-actions">
      <button class="btn-primary" onclick="saveTokenAllocation('${t.id}')">💾 Save Split</button>
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

async function saveTokenAllocation(tokenId) {
  const rows = readSplitRows('token-alloc-rows');
  if (!rows) return;

  // Carry the parent token's Cash/Online mode (and Chq/UPI ref, if any) onto
  // each split receipt, so the Receipt Register and the printed receipt
  // itself can read it straight off the split row without a join back to
  // the token.
  const { data: parentToken } = await db.from('dr_receipt_tokens').select('payment_mode, payment_ref').eq('id', tokenId).single();

  const records = rows.map(r => ({
    token_id: tokenId,
    org_id: currentOrgId,
    name: r.name,
    amount: r.amount,
    member_id: r.memberId,
    family_no: r.familyNo || null,
    payment_mode: parentToken?.payment_mode || 'cash',
    payment_ref: parentToken?.payment_ref || null
  }));

  const { data: saved, error: insErr } = await db.from('dr_token_splits').insert(records).select();
  if (insErr) { showToast('Error: ' + insErr.message, 'error'); return; }

  // readSplitRows() above already rejected anything that doesn't add up to
  // the token's exact total, so every line under it is now fully accounted
  // for by name — reconcile received_amount to match, since it can still be
  // stale from whatever partial figure was typed in at the earlier "Confirm
  // Received" step (that box is free-typed, not locked to the full total —
  // real incident 2026-09-16, Token #199: ₹18,000 was entered there though
  // the token totaled ₹21,000, and splitting into the two real names later
  // never corrected it, so the item's "Received" total stayed short by
  // ₹3,000 even though both split receipts had been printed and paid).
  // supabase-js has no column-to-column SQL expression in .update(), so this
  // needs each line's own amount — fetch then write, same as the loop
  // confirmTokenReceived() already does for the non-split path.
  const { data: tokenLines } = await db.from('dr_donations').select('id, amount').eq('token_id', tokenId);
  let reconcileError = null;
  for (const line of (tokenLines || [])) {
    const { error: lineErr } = await db.from('dr_donations').update({ received_amount: line.amount }).eq('id', line.id);
    if (lineErr) reconcileError = lineErr;
  }

  const { error: updErr } = await db.from('dr_receipt_tokens')
    .update({ status: 'allocated', allocated_by: currentUser?.id || null, allocated_at: new Date().toISOString() })
    .eq('id', tokenId);
  if (updErr) { showToast('Error: ' + updErr.message, 'error'); return; }

  showToast(`✅ Allocated into ${saved.length} receipts`, 'success');
  if (reconcileError) {
    showToast('Note: received amount may be stale on one or more lines — ' + reconcileError.message, 'error');
  }
  await showAllocationResultsModal(saved.map(s => ({ ...s, receipt_no: null })), tokenId);
  await loadTokensList();
}

// A browser only allows one popup per user click — so rather than trying to
// auto-open every split receipt at once (which gets blocked after the
// first), list them with individual print buttons. Stays open on the same
// token (reload from DB) after each print so the ✅ Printed marker updates
// live — this is also what "View & Print Remaining" reopens later.
async function showAllocationResultsModal(splits, tokenId) {
  showModal(`
    <div class="modal-title">Split Receipts</div>
    <p style="font-size:13px;color:var(--text-muted);margin-bottom:10px;">Print each receipt:</p>
    ${splits.map(s => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);">
        <span>${s.name} — <strong>${formatAmount(parseFloat(s.amount))}</strong>${s.receipt_no ? ` <span style="font-size:11px;color:#4CAF50;">✅ Printed (#${s.receipt_no})</span>` : ''}</span>
        <button class="btn-sm btn-secondary" onclick="printSplitAndRefresh('${s.id}','${tokenId}')">🖨 ${s.receipt_no ? 'Reprint' : 'Print'}</button>
      </div>
    `).join('')}
    <div class="modal-actions"><button class="btn-secondary" onclick="closeModal(); loadTokensList();">Close</button></div>
  `);
}

async function printSplitAndRefresh(splitId, tokenId) {
  await showSplitReceipt(splitId);
  await showTokenSplitsModal(tokenId);
}

// ========== EDIT RECEIPT (self-service correction: name/amount/payment/date) ==========
// Started as just Cash/Online (2026-09-08/09 fixes), then Receipt Date
// (2026-09-11) — kept growing because the same handful of corrections
// (wrong name, wrong amount, wrong split allocation) had to be fixed by
// hand via direct DB queries over and over (2026-09-12/13: receipts #78,
// #95, #172/#173). User feedback 2026-09-13: "edit receipt does not give
// option to edit everything." Now covers Name and Amount too, callable
// from both the Tokens list and the Receipt Register (any source —
// Token/Split/Donation), since `source`/`sourceId` already match the
// shape reprintRegisterRow() uses.
const PAYMENT_MODE_TABLE = { Token: 'dr_receipt_tokens', Split: 'dr_token_splits', Donation: 'dr_donations' };
const EDIT_NAME_FIELD = { Token: 'payer_name', Split: 'name', Donation: 'donor_name' };
const EDIT_AMOUNT_FIELD = { Token: 'total_amount', Split: 'amount', Donation: 'amount' };

async function editPaymentModeModal(source, id) {
  const table = PAYMENT_MODE_TABLE[source];
  if (!table) return;
  const { data: row, error } = await db.from(table).select('*').eq('id', id).single();
  if (error || !row) { showToast('Could not load receipt', 'error'); return; }

  const nameField = EDIT_NAME_FIELD[source];
  const amountField = EDIT_AMOUNT_FIELD[source];
  const currentName = row[nameField] || '';
  const currentAmount = parseFloat(row[amountField] || 0);
  const mode = row.payment_mode || 'cash';
  const ref = row.payment_ref || '';
  // Local calendar date the receipt currently shows — this is what prints
  // on the paper receipt (created_at) and what the Register's date column/
  // filter reads (receipt_no_assigned_at), kept in sync with each other.
  const currentDate = row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '';

  // A Token's amount is the SUM of its own dr_donations lines — editing it
  // is only safe/unambiguous when there's exactly one line underneath (the
  // common case); with 2+ lines it's not clear which one the new total
  // should apply to, so the amount field is hidden and a note points to
  // editing the individual lines in Reports instead.
  let lineCount = 1;
  if (source === 'Token') {
    const { count } = await db.from('dr_donations').select('id', { count: 'exact', head: true }).eq('token_id', id);
    lineCount = count || 0;
  }
  const amountEditable = source !== 'Token' || lineCount === 1;

  showModal(`
    <div class="modal-title">Edit Receipt${row.receipt_no ? ' — #' + row.receipt_no : ''}</div>
    <input type="hidden" id="edit-pm-created-at" value="${row.created_at || ''}" />
    <div class="form-group">
      <label>Name</label>
      <input type="text" id="edit-pm-name" value="${currentName.replace(/"/g, '&quot;')}" />
    </div>
    <div class="form-group">
      ${amountEditable ? `
        <label>Amount (₹)</label>
        <input type="number" id="edit-pm-amount" value="${currentAmount}" min="1" step="0.01" />
      ` : `
        <label>Amount (₹)</label>
        <div style="font-weight:700;padding:8px 0;">₹${currentAmount.toLocaleString('en-IN')}</div>
        <p style="font-size:11px;color:var(--text-muted);">This token has ${lineCount} donation lines under it — edit each one's amount individually from Reports instead of here, so it's clear which line changes.</p>
      `}
    </div>
    <div class="form-group">
      <label>Payment Mode</label>
      <select id="edit-pm-mode" onchange="toggleEditPmRef()">
        <option value="cash" ${mode === 'cash' ? 'selected' : ''}>💵 Cash</option>
        <option value="online" ${mode === 'online' ? 'selected' : ''}>📱 Online</option>
      </select>
    </div>
    <div class="form-group" id="edit-pm-ref-row" style="display:${mode === 'online' ? 'block' : 'none'};">
      <label>Chq/UPI No.</label>
      <input type="text" id="edit-pm-ref" value="${ref}" placeholder="Chq/UPI No." />
    </div>
    <div class="form-group">
      <label>Receipt Date</label>
      <input type="date" id="edit-pm-date" value="${currentDate}" />
      <p style="font-size:11px;color:var(--text-muted);margin-top:4px;">For fixing back-entries where the paper receipt's real date differs from when it was typed into the app (e.g. receipts #1–37).</p>
    </div>
    <div class="modal-actions">
      <button class="btn-primary" onclick="savePaymentModeEdit('${source}','${id}')">💾 Save</button>
      <button class="btn-secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

function toggleEditPmRef() {
  const mode = document.getElementById('edit-pm-mode')?.value;
  const row = document.getElementById('edit-pm-ref-row');
  if (row) row.style.display = mode === 'online' ? 'block' : 'none';
}

async function savePaymentModeEdit(source, id) {
  const table = PAYMENT_MODE_TABLE[source];
  const nameField = EDIT_NAME_FIELD[source];
  const amountField = EDIT_AMOUNT_FIELD[source];

  const entryCreatedAt = document.getElementById('edit-pm-created-at')?.value;
  if (await guardLockedEdit(entryCreatedAt)) return;

  const newName = (document.getElementById('edit-pm-name')?.value || '').trim();
  if (!newName) { showToast('Name cannot be blank', 'error'); return; }

  const amountInput = document.getElementById('edit-pm-amount');
  let newAmount = null;
  if (amountInput) {
    newAmount = parseFloat(amountInput.value);
    if (!newAmount || newAmount <= 0) { showToast('Enter a valid amount', 'error'); return; }
  }

  const mode = document.getElementById('edit-pm-mode')?.value || 'cash';
  const ref = mode === 'online' ? (document.getElementById('edit-pm-ref')?.value || '').trim() || null : null;

  const update = { [nameField]: newName, payment_mode: mode, payment_ref: ref };
  if (newAmount !== null) update[amountField] = newAmount;

  // Swap just the calendar date, keeping the original time-of-day, rather
  // than resetting to midnight — this only matters for back-entries where
  // the paper receipt's real date differs from when it was typed into the
  // app (receipts #1-37, entered as a batch 2026-09-08 but individually
  // dated earlier on paper). created_at is what prints on the receipt;
  // receipt_no_assigned_at is what the Register's date column/filter
  // reads — both updated together so they can't drift apart.
  const dateVal = document.getElementById('edit-pm-date')?.value;
  const oldCreatedAt = document.getElementById('edit-pm-created-at')?.value;
  if (dateVal) {
    const newDt = oldCreatedAt ? new Date(oldCreatedAt) : new Date();
    const [y, m, d] = dateVal.split('-').map(Number);
    newDt.setFullYear(y, m - 1, d);
    update.created_at = newDt.toISOString();
    update.receipt_no_assigned_at = newDt.toISOString();
  }

  const { error } = await db.from(table).update(update).eq('id', id);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }

  // A token's own donation lines carry their own copy of donor_name/
  // payment_mode/ref (used as the fallback in showDonationReceipt when a
  // single line is reprinted directly) — keep them in sync so every
  // reprint path shows the correction, not just the combined-token
  // receipt. Amount is different: only cascade it when there's exactly one
  // line (the modal only offers the amount field in that case to begin
  // with — see editPaymentModeModal), since the line's own amount/
  // received_amount need to move together to stay consistent with an
  // already-paid token (real incident 2026-09-12: receipt #78's line and
  // token total were edited separately and drifted apart).
  let donationSyncError = null;
  if (source === 'Token') {
    const donationUpdate = { donor_name: newName, payment_mode: mode, payment_ref: ref, ...(update.created_at ? { created_at: update.created_at } : {}) };
    if (newAmount !== null) {
      const { data: lines } = await db.from('dr_donations').select('id').eq('token_id', id);
      if (lines && lines.length === 1) {
        donationUpdate.amount = newAmount;
        donationUpdate.received_amount = newAmount;
      }
    }
    const { error: syncErr } = await db.from('dr_donations').update(donationUpdate).eq('token_id', id);
    donationSyncError = syncErr;
  }

  closeModal();
  showToast('✅ Receipt updated', 'success');
  if (donationSyncError) {
    showToast('Note: receipt line may not have synced — ' + donationSyncError.message, 'error');
  }
  if (document.getElementById('register-table-container')) await loadReceiptRegister();
  if (document.getElementById('tokens-list')) await loadTokensList();
}

// Combined Donor / Token No. / Amount printout for the currently-loaded
// pending list (respects whatever search filter is active) — user request
// 2026-09-13: a quick way to see amount pledged per donor across all
// outstanding tokens, not tied to any one receipt.
function printPendingTokensList() {
  if (pendingTokensListRows.length === 0) { showToast('No tokens to print — nothing loaded', 'error'); return; }

  const total = pendingTokensListRows.reduce((s, r) => s + r.amount, 0);
  const rowsHtml = pendingTokensListRows.map(r => `
    <tr>
      <td>${r.tokenNo}</td>
      <td>${r.name}</td>
      <td>${r.phone}</td>
      <td style="text-align:right;">₹${r.amount.toLocaleString('en-IN')}</td>
      <td>${r.status}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>Pending Tokens</title>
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
  <h2>Pending Tokens — Donor / Token No. / Amount</h2>
  <div style="font-size:12px;color:#555;">${pendingTokensListRows.length} token(s) awaiting action, as of ${new Date().toLocaleString('en-IN')}</div>
  <table>
    <thead><tr><th>Token No.</th><th>Name</th><th>Phone</th><th style="text-align:right;">Amount</th><th>Status</th></tr></thead>
    <tbody>${rowsHtml}<tr><td colspan="3">Total</td><td style="text-align:right;">₹${total.toLocaleString('en-IN')}</td><td></td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the list', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Groups the same pending/unpaid tokens by donor identity (member_id when
// known, else name+phone — same key style donors.js's groupByDonor already
// uses) so a donor who gave to more than one head under separate tokens
// shows as ONE row with every token number and a combined total still to
// receive, instead of one row per token. User request 2026-09-13.
function renderDonorGroupList(tokens) {
  const el = document.getElementById('donor-group-list');
  if (!el) return;

  const map = {};
  tokens.forEach(t => {
    const key = t.member_id || (t.payer_name + '|' + (t.phone || ''));
    if (!map[key]) {
      map[key] = { name: t.payer_name, phone: t.phone || '—', familyNo: t.family_no || '—', tokenNos: [], total: 0 };
    }
    map[key].tokenNos.push(tokenDisplayCode(t));
    map[key].total += parseFloat(t.total_amount);
  });

  pendingDonorGroupRows = Object.values(map)
    .filter(g => g.tokenNos.length > 0)
    .sort((a, b) => b.total - a.total);
  setTdsCount('donorGroup', pendingDonorGroupRows.length);

  if (pendingDonorGroupRows.length === 0) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No donors with unpaid tokens.</p>`;
    return;
  }

  const grandTotal = pendingDonorGroupRows.reduce((s, g) => s + g.total, 0);

  el.innerHTML = `
    <div style="overflow-x:auto;">
      <table class="data-table">
        <thead><tr><th>Name</th><th>Phone</th><th>Family</th><th>Token No(s).</th><th style="text-align:right;">Total Due</th></tr></thead>
        <tbody>
          ${pendingDonorGroupRows.map(g => `
            <tr>
              <td><strong>${g.name}</strong></td>
              <td style="font-size:12px;">${g.phone}</td>
              <td style="font-size:12px;">${g.familyNo}</td>
              <td style="font-size:12px;">${g.tokenNos.join(', ')}${g.tokenNos.length > 1 ? ` <span style="color:var(--text-muted);">(${g.tokenNos.length})</span>` : ''}</td>
              <td style="text-align:right;"><strong>${formatAmount(g.total)}</strong></td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot><tr style="font-weight:700;"><td colspan="4">${pendingDonorGroupRows.length} donor(s)</td><td style="text-align:right;">${formatAmount(grandTotal)}</td></tr></tfoot>
      </table>
    </div>
  `;
}

function printDonorGroupList() {
  if (pendingDonorGroupRows.length === 0) { showToast('No donors to print — nothing loaded', 'error'); return; }

  const total = pendingDonorGroupRows.reduce((s, g) => s + g.total, 0);
  const rowsHtml = pendingDonorGroupRows.map(g => `
    <tr>
      <td>${g.name}</td>
      <td>${g.phone}</td>
      <td>${g.familyNo}</td>
      <td>${g.tokenNos.join(', ')}</td>
      <td style="text-align:right;">₹${g.total.toLocaleString('en-IN')}</td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>Consolidated Unpaid by Donor</title>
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
  <h2>Consolidated Unpaid by Donor</h2>
  <div style="font-size:12px;color:#555;">${pendingDonorGroupRows.length} donor(s) with tokens still to receive, as of ${new Date().toLocaleString('en-IN')}</div>
  <table>
    <thead><tr><th>Name</th><th>Phone</th><th>Family</th><th>Token No(s).</th><th style="text-align:right;">Total Due</th></tr></thead>
    <tbody>${rowsHtml}<tr><td colspan="4">Total</td><td style="text-align:right;">₹${total.toLocaleString('en-IN')}</td></tr></tbody>
  </table>
  <button class="btn" onclick="window.print()">🖨 Print</button>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=800,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view the list', 'error'); return; }
  win.document.write(html);
  win.document.close();
}
