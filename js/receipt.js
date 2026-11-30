// ==========================================
// DERASAR BOLI - Receipt Generator (v3 - Multi-tenant)
// ==========================================

function buildTempleHeader(org) {
  if (!org) org = {};
  return `
  <div class="org-header">
    ${org.namah_text ? `<div class="org-namah">${org.namah_text}</div>` : ''}
    <div class="org-name">${org.name || 'Derasar Boli'}</div>
    ${org.address ? `<div class="org-addr">${org.address}</div>` : ''}
    ${org.pan_no ? `<div class="org-reg">PAN : ${org.pan_no}</div>` : ''}
  </div>`;
}

// Cash/Online + Chq/UPI No. line, printed on every receipt (user request
// 2026-09-08). Online always shows the "Chq/UPI No." label — filled with
// the captured reference if we have one, otherwise a blank line for the
// counter clerk to write in by hand (some Online payments come in without
// the cashier having a ref number handy at confirm time).
function paymentInfoHTML(mode, ref) {
  const isOnline = mode === 'online';
  const label = isOnline ? 'ઓનલાઇન (Online)' : 'રોકડ (Cash)';
  return `
    <div class="pay-info">
      <strong>ચૂકવણી :</strong> ${label}
      ${isOnline ? `<br><strong>Chq/UPI No. :</strong> ${ref ? ref : '________________'}` : ''}
    </div>`;
}

const RECEIPT_CSS = `
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Hind Vadodara','Noto Sans Gujarati',Arial,sans-serif;font-weight:700;background:#f0ece4;display:flex;flex-direction:column;align-items:center;padding:24px;gap:16px;min-height:100vh;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  .receipt{background:#fff;width:360px;border:3px solid #c00;border-radius:4px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.18)}
  .org-header{border-bottom:2px solid #c00;padding:10px 12px;text-align:center;background:#fff}
  .org-namah{font-size:12px;color:#222;margin-bottom:3px}
  .org-name{font-size:15px;font-weight:800;color:#c00;line-height:1.35;margin-bottom:3px}
  .org-addr{font-size:11px;color:#222;line-height:1.4;margin-bottom:3px}
  .org-reg{font-size:9.5px;color:#333;line-height:1.4;border-top:1px solid #eee;padding-top:4px;margin-top:4px}
  .receipt-body{padding:12px}
  .receipt-title{display:flex;justify-content:space-between;align-items:center;color:#c00;border:1.5px solid #c00;padding:5px 8px;margin-bottom:10px}
  .receipt-title .rt-label{font-size:10px;font-weight:600;letter-spacing:2px}
  .receipt-title .rt-no{font-size:19px;font-weight:800;letter-spacing:0.5px}
  .meta{display:flex;justify-content:space-between;font-size:11px;color:#222;margin-bottom:10px}
  .row{display:flex;border-bottom:1px solid #e0c0c0;padding:5px 0;align-items:flex-start;font-size:13px}
  .row-label{color:#222;width:110px;flex-shrink:0;font-size:12px}
  .row-value{font-weight:800;color:#1a1a1a;flex:1}
  .heads-table{width:100%;border-collapse:collapse;margin:10px 0;font-size:12px}
  .heads-table th{background:#c00;color:#fff;padding:5px 6px;text-align:left;font-weight:800}
  .heads-table th:last-child{text-align:right}
  .heads-table td{padding:5px 6px;border-bottom:1px solid #e0c0c0;vertical-align:top}
  .heads-table td:last-child{text-align:right;font-weight:700;color:#c00;white-space:nowrap}
  .heads-table tr:last-child td{border-bottom:none}
  .total-row{display:flex;justify-content:space-between;padding:8px 6px;background:#fff4f4;border:1.5px solid #c00;border-radius:3px;margin-bottom:6px;font-weight:700;font-size:14px}
  .total-row .lbl{color:#555;font-size:12px}
  .total-row .val{color:#c00;font-size:16px}
  .words-row{text-align:left;font-size:11.5px;color:#1a1a1a;font-style:italic;font-weight:700;margin-bottom:10px;padding:4px 6px;background:#FFF8F0;border-radius:3px}
  .pay-info{font-size:11px;color:#222;font-weight:700;margin-bottom:10px;padding:6px;background:#f9f9f9;border:1px solid #e8e8e8;border-radius:3px;line-height:1.8}
  .pay-info strong{color:#111}
  .sys-note{text-align:center;font-size:9.5px;color:#555;font-weight:700;margin-top:10px;padding:6px 4px;border-top:1px dashed #ddd;line-height:1.6}
  .footer{text-align:center;color:#c00;font-weight:700;font-size:13px;padding:8px 0 4px}
  .btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:10px}
  .btn{padding:10px 18px;border:none;border-radius:8px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:600}
  .btn-print{background:#c00;color:#fff}
  .btn-dl{background:#1565C0;color:#fff}
  .btn-wa{background:#25D366;color:#fff}
  .btn-close{background:#e8e8e8;color:#333}
  .pending-badge{display:inline-block;background:#ff9800;color:#fff;font-size:10px;padding:2px 8px;border-radius:10px;font-weight:700;margin-bottom:6px}
  @media print{
    @page{size:A5;margin:8mm}
    body{background:#fff;padding:0;margin:0}
    .receipt{box-shadow:none;border:1.5px solid #c00;width:100%;max-width:100%;min-height:186mm;display:flex;flex-direction:column}
    .receipt-body{flex:1;display:flex;flex-direction:column}
    .footer{margin-top:auto}
    .btns,#wa-info{display:none}
  }`;

// Shared WhatsApp image-share capability for the three live receipt
// viewers (donation / token / split) — adapted from the html2canvas +
// navigator.share pattern originally built for the legacy dr_receipts
// path below (showReceiptById), now parameterized so any receipt's
// phone number + assigned number can use it. Renders straight into the
// popup window's <head> since these documents are built via
// win.document.write(), not loaded as separate script files.
function receiptWhatsAppScript(receiptNo, phone) {
  const memberPhone = (phone || '').replace(/\D/g, '');
  return `
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>
<script>
const MEMBER_PHONE = '${memberPhone}';
const RECEIPT_NO = '${receiptNo || ''}';

let _receiptBlob = null;
async function captureReceiptBlob() {
  try {
    const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
    canvas.toBlob(function(b) { _receiptBlob = b; }, 'image/png');
  } catch(e) {}
}

async function sendWA() {
  if (MEMBER_PHONE.length !== 10) { alert('No phone number on file for this receipt.\\nAdd it via Edit Receipt, then reprint.'); return; }
  const waNum = '91' + MEMBER_PHONE;
  const waUrl = 'https://wa.me/' + waNum + '?text=' + encodeURIComponent('🙏 Receipt No. ' + RECEIPT_NO);
  const fileName = 'Receipt-' + RECEIPT_NO + '.png';
  const waBtn = document.getElementById('wa-btn');
  const info = document.getElementById('wa-info');
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  async function tryShare(blob) {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Receipt ' + RECEIPT_NO, text: '🙏 Receipt No. ' + RECEIPT_NO }); return true; }
      catch(e) { if (e.name === 'AbortError') return true; }
    }
    return false;
  }

  function desktopSend(blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (info) info.style.display = 'block';
    setTimeout(function() { window.open(waUrl); }, 500);
  }

  if (isMobile) {
    if (_receiptBlob) { await tryShare(_receiptBlob); return; }
    if (waBtn) { waBtn.textContent = '⏳ Preparing...'; waBtn.disabled = true; }
    try {
      const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
      canvas.toBlob(async function(blob) {
        _receiptBlob = blob;
        if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
        if (!await tryShare(blob)) desktopSend(blob);
      }, 'image/png');
    } catch(err) {
      if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
      window.open(waUrl);
    }
    return;
  }

  if (waBtn) { waBtn.textContent = '⏳ Preparing...'; waBtn.disabled = true; }
  try {
    const blob = _receiptBlob ? _receiptBlob : await new Promise(async function(res) {
      const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
      canvas.toBlob(res, 'image/png');
    });
    if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
    desktopSend(blob);
  } catch(err) {
    if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
    window.open(waUrl);
  }
}

document.addEventListener('DOMContentLoaded', function() { setTimeout(captureReceiptBlob, 200); });
</script>`;
}

const RECEIPT_WA_BUTTON_HTML = `<button id="wa-btn" class="btn btn-wa" onclick="sendWA()">📲 WhatsApp</button>`;
const RECEIPT_WA_INFO_HTML = `<div id="wa-info" style="display:none;background:#e8f5e9;border:1.5px solid #4CAF50;border-radius:8px;padding:10px 14px;margin:8px 0;font-size:12px;color:#1b5e20;text-align:center;line-height:1.6;">
  ✅ Receipt PNG downloaded. WhatsApp opened.<br>In WhatsApp: tap 📎 Attach → select PNG → Send.
</div>`;

async function showReceiptById(receiptId, sendWhatsApp, phoneHint) {
  const { data: receipt, error: rErr } = await db.from('dr_receipts').select('*').eq('id', receiptId).single();
  if (rErr || !receipt) { showToast('Could not load receipt', 'error'); return; }

  const { data: donations } = await db.from('dr_donations').select('*').eq('receipt_id', receiptId);
  const { data: ev } = await db.from('dr_events').select('name').eq('id', receipt.event_id).single();
  const { data: memberData } = await db.from('dr_members').select('phone_no').eq('id', receipt.member_id).single();
  const memberPhone = ((phoneHint || memberData?.phone_no || '')).replace(/\D/g, '');

  // Load org for this receipt
  const { data: orgData } = await db.from('dr_organizations').select('*').eq('id', receipt.org_id || currentOrgId).single();
  const org = orgData || currentOrg;
  const templeHeader = buildTempleHeader(org);

  // Resolve head names
  const rows = [];
  let sno = 1;
  for (const d of (donations || [])) {
    let headName = '';
    if (d.head_type === 'general_head' && d.general_head_id) {
      const { data: h } = await db.from('dr_general_heads').select('name').eq('id', d.general_head_id).single();
      headName = h?.name || 'General';
    } else if (d.head_type === 'swapna_item' && d.swapna_item_id) {
      const { data: item } = await db.from('dr_swapna_items').select('name, dr_swapna(name)').eq('id', d.swapna_item_id).single();
      headName = (item?.dr_swapna?.name || 'Swapna') + (item?.name ? ' → ' + item.name : '');
    }
    rows.push({ sno: sno++, headName, amount: parseFloat(d.amount), munQty: d.mun_qty });
  }

  const dt = new Date(receipt.created_at);
  const dateStr = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const total = parseFloat(receipt.total_amount);
  const isPaid = receipt.is_paid;
  const payMode = receipt.payment_mode;
  const payModeDisplay = { cash: 'રોકડ (Cash)', cheque: 'ચેક (Cheque)', online: 'ઓનલાઇન / UPI', pending: 'બાકી (Pending)' };

  const tableRows = rows.map(r => `
    <tr>
      <td style="text-align:center;color:#888;">${r.sno}</td>
      <td>${r.headName}${r.munQty ? `<br><span style="font-size:10px;color:#888;">${r.munQty} mun</span>` : ''}</td>
      <td>₹ ${r.amount.toLocaleString('en-IN')}</td>
    </tr>`).join('');

  const payInfoHTML = isPaid ? `
    <div class="pay-info">
      <strong>ચૂકવણી પ્રકાર :</strong> ${payModeDisplay[payMode] || payMode}
      ${(payMode === 'cheque' || payMode === 'online') && receipt.bank_name ? `<br><strong>Bank :</strong> ${receipt.bank_name}` : ''}
      ${(payMode === 'cheque' || payMode === 'online') && receipt.utr_no ? `<br><strong>${payMode === 'cheque' ? 'Cheque No.' : 'UTR No.'} :</strong> ${receipt.utr_no}` : ''}
    </div>` : `<div style="text-align:center;margin-bottom:8px;"><span class="pending-badge">⏳ PENDING PAYMENT</span></div>`;

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt – ${receipt.receipt_name} – ${receipt.receipt_no}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>
<script>
const MEMBER_PHONE = '${memberPhone}';
const AUTO_SEND = ${sendWhatsApp ? 'true' : 'false'};
const RECEIPT_NO = '${receipt.receipt_no}';

function downloadReceipt() {
  const h = '<!DOCTYPE html>' + document.documentElement.outerHTML;
  const blob = new Blob([h], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'Receipt-' + RECEIPT_NO + '.html';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
}

let _receiptBlob = null;
async function captureReceiptBlob() {
  try {
    const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
    canvas.toBlob(function(b) { _receiptBlob = b; }, 'image/png');
  } catch(e) {}
}

async function sendWA() {
  const waNum = MEMBER_PHONE.length === 10 ? '91' + MEMBER_PHONE : MEMBER_PHONE;
  const waUrl = 'https://wa.me/' + waNum + '?text=' + encodeURIComponent('🙏 Receipt No. ' + RECEIPT_NO);
  const fileName = 'Receipt-' + RECEIPT_NO + '.png';
  const waBtn = document.getElementById('wa-btn');
  const info = document.getElementById('wa-info');
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  async function tryShare(blob) {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Receipt ' + RECEIPT_NO, text: '🙏 Receipt No. ' + RECEIPT_NO }); return true; }
      catch(e) { if (e.name === 'AbortError') return true; }
    }
    return false;
  }

  function desktopSend(blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (info) info.style.display = 'block';
    setTimeout(function() { window.open(waUrl); }, 500);
  }

  if (isMobile) {
    if (_receiptBlob) { await tryShare(_receiptBlob); return; }
    if (waBtn) { waBtn.textContent = '⏳ Preparing...'; waBtn.disabled = true; }
    try {
      const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
      canvas.toBlob(async function(blob) {
        _receiptBlob = blob;
        if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
        if (!await tryShare(blob)) desktopSend(blob);
      }, 'image/png');
    } catch(err) {
      if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
      window.open(waUrl);
    }
    return;
  }

  if (waBtn) { waBtn.textContent = '⏳ Preparing...'; waBtn.disabled = true; }
  try {
    const blob = _receiptBlob ? _receiptBlob : await new Promise(async function(res) {
      const canvas = await html2canvas(document.querySelector('.receipt'), { scale: 2, useCORS: true, logging: false, backgroundColor: '#ffffff' });
      canvas.toBlob(res, 'image/png');
    });
    if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
    desktopSend(blob);
  } catch(err) {
    if (waBtn) { waBtn.textContent = '📲 WhatsApp'; waBtn.disabled = false; }
    window.open(waUrl);
  }
}

document.addEventListener('DOMContentLoaded', function() {
  setTimeout(captureReceiptBlob, 200);
  if (AUTO_SEND) setTimeout(sendWA, 800);
});

function numToGujaratiWords(n) {
  if (!n || n === 0) return 'શૂન્ય';
  const ones = ['','એક','બે','ત્રણ','ચાર','પાંચ','છ','સાત','આઠ','નવ','દસ','અગિયાર','બાર','તેર','ચૌદ','પંદર','સોળ','સત્તર','અઢાર','ઓગણીસ'];
  const tens = ['','','વીસ','ત્રીસ','ચાળીસ','પચાસ','સાઈઠ','સિત્તેર','એંસી','નેવું'];
  function conv(x) {
    if (x === 0) return '';
    if (x < 20) return ones[x];
    if (x < 100) return tens[Math.floor(x/10)] + (x%10?' '+ones[x%10]:'');
    if (x < 1000) return ones[Math.floor(x/100)] + ' સો' + (x%100?' '+conv(x%100):'');
    if (x < 100000) return conv(Math.floor(x/1000)) + ' હજાર' + (x%1000?' '+conv(x%1000):'');
    return conv(Math.floor(x/100000)) + ' લાખ' + (x%100000?' '+conv(x%100000):'');
  }
  return conv(Math.floor(n));
}
</script>
</head>
<body>
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title">
      <span class="rt-label">પહોંચ &nbsp;·&nbsp; RECEIPT</span>
      <span class="rt-no">ન.&nbsp;${receipt.receipt_no}</span>
    </div>
    ${!isPaid ? '<div style="text-align:center;margin-bottom:6px;"><span class="pending-badge">⏳ ચૂકવણી બાકી (PENDING)</span></div>' : ''}
    <div class="meta" style="justify-content:flex-end;"><span>તા. : ${dateStr}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${receipt.receipt_name}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${receipt.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${payInfoHTML}
    ${receipt.notes ? `<div class="row" style="margin-bottom:8px;"><span class="row-label">નોંધ :</span><span class="row-value" style="font-size:11px;">${receipt.notes}</span></div>` : ''}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>
<div id="wa-info" style="display:none;background:#e8f5e9;border:1.5px solid #4CAF50;border-radius:8px;padding:10px 14px;margin:8px 0;font-size:12px;color:#1b5e20;text-align:center;line-height:1.6;">
  ✅ Receipt PNG downloaded. WhatsApp opened.<br>In WhatsApp: tap 📎 Attach → select PNG → Send.
</div>
<div class="btns">
  <button class="btn btn-print" onclick="window.print()">🖨 Print (A5)</button>
  <button class="btn btn-dl" onclick="downloadReceipt()">⬇ Download HTML</button>
  <button id="wa-btn" class="btn btn-wa" onclick="sendWA()">📲 WhatsApp</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=800,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Assigns a real sequential receipt number the first time a receipt is
// printed and reuses the same stored number on every reprint — done via a
// SECURITY DEFINER RPC per table (dr_assign_receipt_no_donation/_token/
// _split) so the check-then-assign happens atomically server-side (two
// rapid clicks can't get two different numbers) and doesn't depend on the
// caller having UPDATE rights on the underlying table (which is admin-only
// via RLS on dr_donations/dr_receipt_tokens). Prefix is org-configurable
// (blank by default) and can be set later without touching this logic.
const RECEIPT_NO_RPC = {
  dr_donations: 'dr_assign_receipt_no_donation',
  dr_receipt_tokens: 'dr_assign_receipt_no_token',
  dr_token_splits: 'dr_assign_receipt_no_split',
  dr_membership_fees: 'dr_assign_receipt_no_membership_fee',
  dr_function_passes: 'dr_assign_receipt_no_function_pass',
  dr_enrollment_fees: 'dr_assign_receipt_no_enrollment_fee'
};

async function getOrAssignReceiptNo(table, row) {
  if (row.receipt_no) return row.receipt_no;
  const { data: no, error } = await db.rpc(RECEIPT_NO_RPC[table], { p_id: row.id });
  if (error) { console.error(error); return null; }
  return no;
}

function formatReceiptNo(prefix, no) {
  if (!no) return '—';
  return (prefix || '') + no;
}

// Returns just the `.receipt` div markup for one standalone (non-token)
// donation, plus its assigned number — shared by the single-popup viewer
// below and the bulk range-printer, so the two never drift apart.
async function buildDonationReceiptBlock(donationId) {
  const { data: d, error } = await db.from('dr_donations').select('*').eq('id', donationId).single();
  if (error || !d) return null;
  if (!d.received_amount || parseFloat(d.received_amount) <= 0) return { pendingPayment: true };
  if (d.receipt_id) return { legacyReceiptId: d.receipt_id };
  if (d.token_id) return { tokenId: d.token_id };

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', d.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  let headName = '', itemName = '';
  if (d.head_type === 'general_head' && d.general_head_id) {
    const { data: h } = await db.from('dr_general_heads').select('name').eq('id', d.general_head_id).single();
    headName = h?.name || '';
  } else if (d.head_type === 'swapna_item' && d.swapna_item_id) {
    const { data: item } = await db.from('dr_swapna_items').select('name, dr_swapna(name)').eq('id', d.swapna_item_id).single();
    headName = item?.dr_swapna?.name || 'Swapna';
    itemName = item?.name || '';
  }

  const dt = new Date(d.created_at);
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_donations', d);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = parseFloat(d.amount);

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title">પહોંચ &nbsp;·&nbsp; RECEIPT</div>
    <div class="meta"><span>ન. : ${receiptNo}</span><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${d.receipt_name || d.donor_name}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${d.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody><tr><td style="text-align:center;color:#888;">1</td><td>${headName}${itemName ? ' → ' + itemName : ''}${d.mun_qty ? `<br><span style="font-size:10px;color:#888;">${d.mun_qty} mun</span>` : ''}${d.aani_qty ? `<br><span style="font-size:10px;color:#888;">${d.aani_qty} aani</span>` : ''}${d.pass_qty ? `<br><span style="font-size:10px;color:#888;">${d.pass_qty} pass${d.pass_qty === 1 ? '' : 'es'}</span>` : ''}</td><td>₹ ${total.toLocaleString('en-IN')}</td></tr></tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(d.payment_mode, d.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  return { html, receiptNo: assignedNo, phone: d.phone };
}

// Same shape as buildDonationReceiptBlock, for a dr_membership_fees row —
// a single-line "Membership Fee — Year <Y>" receipt, sharing the org's one
// continuous receipt_no sequence (getOrAssignReceiptNo/RECEIPT_NO_RPC above)
// rather than a separate number range of its own.
async function buildMembershipFeeReceiptBlock(feeId) {
  const { data: f, error } = await db.from('dr_membership_fees').select('*').eq('id', feeId).single();
  if (error || !f) return null;

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', f.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  const { data: head } = await db.from('dr_family_individuals')
    .select('person_name').eq('org_id', f.org_id).eq('family_no', f.family_no).eq('is_head', true).maybeSingle();

  const dt = new Date(f.created_at);
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_membership_fees', f);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = parseFloat(f.amount);

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title">પહોંચ &nbsp;·&nbsp; RECEIPT</div>
    <div class="meta"><span>ન. : ${receiptNo}</span><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${head?.person_name || f.family_no}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${f.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody><tr><td style="text-align:center;color:#888;">1</td><td>Membership Fee — ${f.year}</td><td>₹ ${total.toLocaleString('en-IN')}</td></tr></tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(f.payment_mode, f.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  return { html, receiptNo: assignedNo, phone: null };
}

async function showMembershipFeeReceipt(feeId) {
  const block = await buildMembershipFeeReceiptBlock(feeId);
  if (!block) { showToast('Could not load membership fee record', 'error'); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
</head>
<body>
${block.html}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=720,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Same shape as buildMembershipFeeReceiptBlock, for a paid dr_function_passes
// row - a single-line "<Event Name> — N person(s)" receipt, sharing the
// org's one continuous receipt_no sequence.
async function buildFunctionPassReceiptBlock(passId) {
  const { data: p, error } = await db.from('dr_function_passes').select('*, dr_functions(name, event_date)').eq('id', passId).single();
  if (error || !p) return null;
  if (!p.total_amount || parseFloat(p.total_amount) <= 0) return { pendingPayment: true };

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', p.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  const { data: head } = await db.from('dr_family_individuals')
    .select('person_name').eq('org_id', p.org_id).eq('family_no', p.family_no).eq('is_head', true).maybeSingle();

  const dt = new Date(p.updated_at || p.receipt_no_assigned_at || Date.now());
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_function_passes', p);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = parseFloat(p.total_amount);
  const eventName = p.dr_functions?.name || 'Event';

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title">પહોંચ &nbsp;·&nbsp; RECEIPT</div>
    <div class="meta"><span>ન. : ${receiptNo}</span><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${head?.person_name || p.family_no}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${p.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody><tr><td style="text-align:center;color:#888;">1</td><td>${eventName} — ${p.allowed_count} person${p.allowed_count === 1 ? '' : 's'}</td><td>₹ ${total.toLocaleString('en-IN')}</td></tr></tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(p.payment_mode, p.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  return { html, receiptNo: assignedNo, phone: null };
}

async function showFunctionPassReceipt(passId) {
  const block = await buildFunctionPassReceiptBlock(passId);
  if (!block) { showToast('Could not load pass record', 'error'); return; }
  if (block.pendingPayment) { showToast('This pass has no amount recorded - nothing to print', 'error'); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
</head>
<body>
${block.html}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=720,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Same shape as buildMembershipFeeReceiptBlock, for a dr_enrollment_fees
// row - a genuinely one-time (not per-year) "New Member Enrollment Fee"
// receipt, sharing the org's one continuous receipt_no sequence.
async function buildEnrollmentFeeReceiptBlock(feeId) {
  const { data: f, error } = await db.from('dr_enrollment_fees').select('*').eq('id', feeId).single();
  if (error || !f) return null;

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', f.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  const { data: head } = await db.from('dr_family_individuals')
    .select('person_name').eq('org_id', f.org_id).eq('family_no', f.family_no).eq('is_head', true).maybeSingle();

  const dt = new Date(f.created_at);
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_enrollment_fees', f);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = parseFloat(f.amount);

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title">પહોંચ &nbsp;·&nbsp; RECEIPT</div>
    <div class="meta"><span>ન. : ${receiptNo}</span><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${head?.person_name || f.family_no}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${f.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody><tr><td style="text-align:center;color:#888;">1</td><td>New Member Enrollment Fee</td><td>₹ ${total.toLocaleString('en-IN')}</td></tr></tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(f.payment_mode, f.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  return { html, receiptNo: assignedNo, phone: null };
}

async function showEnrollmentFeeReceipt(feeId) {
  const block = await buildEnrollmentFeeReceiptBlock(feeId);
  if (!block) { showToast('Could not load enrollment fee record', 'error'); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
</head>
<body>
${block.html}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=720,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

async function showDonationReceipt(donationId) {
  const block = await buildDonationReceiptBlock(donationId);
  if (!block) { showToast('Could not load donation', 'error'); return; }
  if (block.pendingPayment) {
    showToast('Enter the received amount first — receipt is only generated once payment is confirmed', 'error');
    return;
  }
  if (block.legacyReceiptId) { await showReceiptById(block.legacyReceiptId, false); return; }
  // A donation entered through the normal flow always belongs to a token
  // (both "Paid Now" and "Token — Collect Later" create one under the
  // hood) — that token is the real receipt, with its own receipt_no.
  // Without this check, clicking 🧾 here
  // on a token-bundled line stamped a SEPARATE standalone receipt_no
  // directly onto this one donation row, alongside the token's real number
  // — two receipt numbers for one payment. Real incident 2026-09-09:
  // Jagdish C Shah's token was already receipt #52, but clicking this
  // button also minted #56 on the same donation, unprintable/confusing
  // since it duplicated money already receipted under #52.
  if (block.tokenId) { await showCombinedTokenReceipt(block.tokenId); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
${receiptWhatsAppScript(block.receiptNo, block.phone)}
</head>
<body>
${block.html}
${RECEIPT_WA_INFO_HTML}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  ${RECEIPT_WA_BUTTON_HTML}
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=720,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Returns just the `.receipt` div markup for a token's combined receipt
// (every dr_donations line under it, itemized, one grand total), plus its
// assigned number — shared by the single-popup viewer below and the bulk
// range-printer, so the two never drift apart.
async function buildTokenReceiptBlock(tokenId) {
  const { data: t, error: tErr } = await db.from('dr_receipt_tokens').select('*').eq('id', tokenId).single();
  if (tErr || !t) return null;

  // A token that's already been split has its real receipt numbers on the
  // dr_token_splits rows, not here — this combined view has no status guard
  // of its own, so anything that still routes an already-split token
  // through it (🧾 on a token-bundled donation line, the Receipt Register's
  // generic "Print" dispatch, etc.) would silently mint a brand-new,
  // duplicate receipt number directly on the token, on top of the real
  // split receipts already printed for the same money. Real incident
  // 2026-09-16: Token #199 (Jatin Anikumar Vora, already split into
  // receipts #252/#253) picked up an extra, erroneous receipt #283 this
  // way.
  if (t.status === 'allocated') return { alreadySplit: true, tokenId };

  const { data: lines, error: lErr } = await db.from('dr_donations').select('*').eq('token_id', tokenId).order('created_at');
  if (lErr || !lines || lines.length === 0) return null;

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', t.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  const rows = [];
  let sno = 1;
  for (const d of lines) {
    let headName = '', itemName = '';
    if (d.head_type === 'general_head' && d.general_head_id) {
      const { data: h } = await db.from('dr_general_heads').select('name').eq('id', d.general_head_id).single();
      headName = h?.name || 'General';
    } else if (d.head_type === 'swapna_item' && d.swapna_item_id) {
      const { data: item } = await db.from('dr_swapna_items').select('name, dr_swapna(name)').eq('id', d.swapna_item_id).single();
      headName = item?.dr_swapna?.name || 'Swapna';
      itemName = item?.name || '';
    } else if (d.head_type === 'swapna' && d.swapna_id) {
      const { data: s } = await db.from('dr_swapna').select('name').eq('id', d.swapna_id).single();
      headName = s?.name || 'Swapna';
    }
    rows.push({ sno: sno++, headName: headName + (itemName ? ' → ' + itemName : ''), amount: parseFloat(d.amount), munQty: d.mun_qty, aaniQty: d.aani_qty, passQty: d.pass_qty, note: d.note });
  }

  const dt = new Date(t.created_at);
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_receipt_tokens', t);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const receiptName = lines[0].receipt_name || t.payer_name;

  const tableRows = rows.map(r => `
    <tr>
      <td style="text-align:center;color:#888;">${r.sno}</td>
      <td>${r.headName}${r.munQty ? `<br><span style="font-size:10px;color:#888;">${r.munQty} mun</span>` : ''}${r.aaniQty ? `<br><span style="font-size:10px;color:#888;">${r.aaniQty} aani</span>` : ''}${r.passQty ? `<br><span style="font-size:10px;color:#888;">${r.passQty} pass${r.passQty === 1 ? '' : 'es'}</span>` : ''}${r.note ? `<br><span style="font-size:10px;color:#888;">${r.note}</span>` : ''}</td>
      <td>₹ ${r.amount.toLocaleString('en-IN')}</td>
    </tr>`).join('');

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title"><span class="rt-label">પહોંચ &nbsp;·&nbsp; RECEIPT</span><span class="rt-no">ન.&nbsp;${receiptNo}</span></div>
    <div class="meta" style="justify-content:flex-end;"><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${receiptName}</span></div>
    <div class="row"><span class="row-label">કુટુંબ ક્રમ :</span><span class="row-value">${t.family_no || '—'}</span></div>
    <table class="heads-table">
      <thead><tr><th style="width:28px;text-align:center;">ક્ર.</th><th>દાન ની વિગત</th><th>રકમ</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(t.payment_mode, t.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  return { html, receiptNo: assignedNo, phone: t.phone };
}

// Default single-name receipt for a token: every dr_donations line under
// this token, itemized, one grand total — for the common case where the
// donor doesn't need the amount split across other names.
async function showCombinedTokenReceipt(tokenId) {
  const block = await buildTokenReceiptBlock(tokenId);
  if (!block) { showToast('Could not load token', 'error'); return; }
  if (block.alreadySplit) {
    showToast('This token was already split into named receipts — open it from Token Desk (👥 View Splits) to print those instead.', 'error');
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
${receiptWhatsAppScript(block.receiptNo, block.phone)}
</head>
<body>
${block.html}
${RECEIPT_WA_INFO_HTML}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  ${RECEIPT_WA_BUTTON_HTML}
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=800,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipt', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Returns just the `.receipt` div markup for one split receipt (Name +
// Amount + the donation head(s) the parent token's total came from), plus
// its assigned number — shared by the single-popup viewer below and the
// bulk range-printer, so the two never drift apart. No family number,
// since the receipt-holder isn't necessarily on the payer's own family
// roster row.
//
// Head name is resolved from the PARENT TOKEN's own donation lines, not
// from the split row itself — dr_token_splits only ever stored name/amount,
// since a token can in principle span several different heads, and a share
// divided by name can't be cleanly attributed back to one specific head in
// that case (real user report 2026-09-13: split receipts showed no head at
// all, only the amount). In practice every split so far has come from a
// single-head token, so showing that head (or joining names if a token
// genuinely does span more than one) is safe and was the missing piece.
// A token spanning several heads (e.g. one visit covering Pathshala,
// Devdravya, Sadharan, etc. all at once) still gets split by NAME, not by
// head — so which head(s) a given named share actually paid for isn't
// stored anywhere. When the split amounts happen to line up exactly with
// one or more of the token's own donation lines (the common real case: one
// person's share was literally "the Sadharan line", another's was "all the
// rest"), this finds that exact partition so each receipt can show only
// ITS OWN head(s) instead of every head on every split receipt. Real
// incident 2026-09-18, Token #294 (Vipinchandra A Shah, 6 heads, split into
// Hardik ₹11,000 / Henil ₹6,000): both receipts were showing all 6 heads.
// Falls back to null (caller shows every head, old behavior) whenever no
// exact assignment exists — never guesses at a partial/ambiguous match.
function partitionDonationLinesBySplits(lines, splitAmounts) {
  const n = lines.length;
  const used = new Array(n).fill(false);
  const result = splitAmounts.map(() => []);

  function fillSplit(splitIdx, startLine, remaining) {
    if (Math.abs(remaining) < 0.005) return assignSplit(splitIdx + 1);
    if (remaining < -0.005) return false;
    for (let i = startLine; i < n; i++) {
      if (used[i]) continue;
      used[i] = true;
      result[splitIdx].push(lines[i]);
      if (fillSplit(splitIdx, i + 1, remaining - lines[i].amount)) return true;
      result[splitIdx].pop();
      used[i] = false;
    }
    return false;
  }
  function assignSplit(splitIdx) {
    if (splitIdx === splitAmounts.length) return used.every(u => u);
    return fillSplit(splitIdx, 0, splitAmounts[splitIdx]);
  }

  return assignSplit(0) ? result : null;
}

async function resolveDonationHeadName(d) {
  if (d.head_type === 'general_head' && d.general_head_id) {
    const { data: h } = await db.from('dr_general_heads').select('name').eq('id', d.general_head_id).single();
    return h?.name || '';
  } else if (d.head_type === 'swapna_item' && d.swapna_item_id) {
    const { data: item } = await db.from('dr_swapna_items').select('name, dr_swapna(name)').eq('id', d.swapna_item_id).single();
    return (item?.dr_swapna?.name || '') + (item?.name ? ' → ' + item.name : '');
  } else if (d.head_type === 'swapna' && d.swapna_id) {
    const { data: sw } = await db.from('dr_swapna').select('name').eq('id', d.swapna_id).single();
    return sw?.name || '';
  }
  return '';
}

async function buildSplitReceiptBlock(splitId) {
  const { data: s, error } = await db.from('dr_token_splits').select('*, dr_receipt_tokens(org_id, phone)').eq('id', splitId).single();
  if (error || !s) return null;

  const { data: org } = await db.from('dr_organizations').select('*').eq('id', s.dr_receipt_tokens?.org_id || currentOrgId).single();
  const templeHeader = buildTempleHeader(org);

  const [{ data: lines }, { data: allSplits }] = await Promise.all([
    db.from('dr_donations').select('*').eq('token_id', s.token_id),
    db.from('dr_token_splits').select('id, amount').eq('token_id', s.token_id).order('created_at')
  ]);

  const lineObjs = [];
  const headNames = [];
  for (const d of (lines || [])) {
    const headName = await resolveDonationHeadName(d);
    lineObjs.push({ amount: parseFloat(d.amount), headName });
    if (headName && !headNames.includes(headName)) headNames.push(headName);
  }

  let headDisplay = headNames.join(', ');
  if (headNames.length > 1 && (allSplits || []).length > 1) {
    const partition = partitionDonationLinesBySplits(lineObjs, allSplits.map(sp => parseFloat(sp.amount)));
    if (partition) {
      const myIdx = allSplits.findIndex(sp => sp.id === s.id);
      const myHeads = [...new Set(partition[myIdx].map(l => l.headName).filter(Boolean))];
      if (myHeads.length) headDisplay = myHeads.join(', ');
    }
  }

  const dt = new Date(s.created_at);
  const receiptDate = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const assignedNo = await getOrAssignReceiptNo('dr_token_splits', s);
  const receiptNo = formatReceiptNo(org?.receipt_prefix, assignedNo);
  const total = parseFloat(s.amount);

  const html = `
<div class="receipt">
  ${templeHeader}
  <div class="receipt-body">
    <div class="receipt-title"><span class="rt-label">પહોંચ &nbsp;·&nbsp; RECEIPT</span><span class="rt-no">ન.&nbsp;${receiptNo}</span></div>
    <div class="meta" style="justify-content:flex-end;"><span>તા. : ${receiptDate}</span></div>
    <div class="row"><span class="row-label">નામ :</span><span class="row-value">${s.name}</span></div>
    ${headDisplay ? `<div class="row"><span class="row-label">દાન ની વિગત :</span><span class="row-value">${headDisplay}</span></div>` : ''}
    <div class="total-row"><span class="lbl">કુલ (Total)</span><span class="val">₹ ${total.toLocaleString('en-IN')} /-</span></div>
    <div class="words-row">અંકે ${numToGujaratiWords(total)} રૂપિયા</div>
    ${paymentInfoHTML(s.payment_mode, s.payment_ref)}
    <div class="footer">🙏 જય જિનેન્દ્ર 🙏</div>
    <div class="sys-note">આ સ્વ-ઉત્પન્ન (Computer Generated) પહોંચ છે.<br>સહી ની જ઼રૂર નથી. &nbsp;·&nbsp; Signature not required.</div>
  </div>
</div>`;

  // dr_token_splits has no phone column of its own (name/amount only, by
  // design — see the head-resolution comment above) — the donor's number
  // lives on the parent token.
  return { html, receiptNo: assignedNo, phone: s.dr_receipt_tokens?.phone };
}

async function showSplitReceipt(splitId) {
  const block = await buildSplitReceiptBlock(splitId);
  if (!block) { showToast('Could not load receipt', 'error'); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipt</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>${RECEIPT_CSS}</style>
${receiptWhatsAppScript(block.receiptNo, block.phone)}
</head>
<body>
${block.html}
${RECEIPT_WA_INFO_HTML}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print / PDF</button>
  ${RECEIPT_WA_BUTTON_HTML}
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=720,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view slip', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// Prints every receipt in a receipt-number range as ONE combined print job
// — one popup, one print dialog — instead of opening each individually.
// User request 2026-09-10: catching up on back-entered receipts (e.g.
// #1-37) one popup at a time was too slow. A browser only allows one
// popup per user click, so N separate windows was never an option for a
// real batch — each receipt instead becomes its own `.receipt` block
// (built via the exact same functions the single-print viewers use, so
// there's only one place that ever renders a receipt's actual content)
// inside one document, each forced onto its own printed page.
async function printReceiptRangeByNo(fromNo, toNo) {
  showToast(`Loading receipts #${fromNo}-${toNo}…`, 'success');

  const [{ data: tokens }, { data: splits }, { data: donations }] = await Promise.all([
    db.from('dr_receipt_tokens').select('id, receipt_no').eq('org_id', currentOrgId)
      .not('receipt_no', 'is', null).gte('receipt_no', fromNo).lte('receipt_no', toNo),
    db.from('dr_token_splits').select('id, receipt_no').eq('org_id', currentOrgId)
      .not('receipt_no', 'is', null).gte('receipt_no', fromNo).lte('receipt_no', toNo),
    db.from('dr_donations').select('id, receipt_no, token_id').eq('org_id', currentOrgId)
      .not('receipt_no', 'is', null).gte('receipt_no', fromNo).lte('receipt_no', toNo)
  ]);

  // A token-bundled donation can carry its own copy of receipt_no too (see
  // getDonationReceiptInfo's fallback chain) — only include genuinely
  // standalone ones here so a token's receipt doesn't get printed twice.
  const items = [
    ...(tokens || []).map(t => ({ source: 'Token', id: t.id, no: t.receipt_no })),
    ...(splits || []).map(s => ({ source: 'Split', id: s.id, no: s.receipt_no })),
    ...(donations || []).filter(d => !d.token_id).map(d => ({ source: 'Donation', id: d.id, no: d.receipt_no }))
  ].sort((a, b) => a.no - b.no);

  if (items.length === 0) { showToast('No receipts found in that range', 'error'); return; }

  const blocks = [];
  for (const item of items) {
    let block = null;
    if (item.source === 'Token') block = await buildTokenReceiptBlock(item.id);
    else if (item.source === 'Split') block = await buildSplitReceiptBlock(item.id);
    else block = await buildDonationReceiptBlock(item.id);
    if (block?.html) blocks.push(block.html);
  }

  if (blocks.length === 0) { showToast('Could not load any receipts in that range', 'error'); return; }

  const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="UTF-8"/>
<title>Receipts #${fromNo}-${toNo}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Hind+Vadodara:wght@400;600;700&display=swap" rel="stylesheet">
<style>
${RECEIPT_CSS}
.receipt{page-break-after:always;margin:0 auto 16px;}
.receipt:last-child{page-break-after:auto;}
.btns{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:10;}
@media print{ body{display:block;padding:0;} .receipt{box-shadow:none;margin:0;} }
</style>
</head>
<body>
${blocks.join('\n')}
<div class="btns">
  <button class="btn btn-print" onclick="window.print();this.disabled=true;this.textContent='✅ Printed';">🖨 Print All (${blocks.length})</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=460,height=900,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view receipts', 'error'); return; }
  win.document.write(html);
  win.document.close();
  showToast(`✅ Loaded ${blocks.length} receipts — click Print All`, 'success');
}

function printReceiptRangeByNoClick() {
  const from = parseInt(document.getElementById('bulk-print-from')?.value, 10);
  const to = parseInt(document.getElementById('bulk-print-to')?.value, 10);
  if (!from || !to || from > to) { showToast('Enter a valid From/To receipt number range', 'error'); return; }
  printReceiptRangeByNo(from, to);
}

// Remembers the last paper size picked at the printer so the next token
// slip opens pre-set to it (different printers on site support different
// sizes — e.g. one Canon here has no A6 tray option, another printer does).
function setTokenSlipSize(v) {
  try { localStorage.setItem('dr_token_slip_size', v); } catch (e) {}
}

// Deliberately minimal, no org name/phone/head-detail — just Offer Accepted,
// Name, Amount, Code No. Both A5 and A6 print two identical copies (Donor/
// Office) stacked on one sheet, torn in half — A6 just uses a tighter,
// smaller layout to fit both copies on the smaller sheet.
async function showTokenSlip(tokenId) {
  const { data: t, error } = await db.from('dr_receipt_tokens').select('id, payer_name, total_amount, created_at, token_no').eq('id', tokenId).single();
  if (error || !t) { showToast('Could not load token', 'error'); return; }

  const dt = new Date(t.created_at);
  const dateStr = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const code = t.token_no ?? '—';
  const amountStr = parseFloat(t.total_amount).toLocaleString('en-IN');

  let startSize = 'A5';
  try { startSize = localStorage.getItem('dr_token_slip_size') || 'A5'; } catch (e) {}

  const slipBlock = (label) => `
    <div class="slip">
      <div class="slip-label">${label}</div>
      <div class="slip-title">OFFER ACCEPTED</div>
      <div class="slip-row"><span>Name</span><span>${t.payer_name}</span></div>
      <div class="slip-row"><span>Amount</span><span>₹ ${amountStr}</span></div>
      <div class="slip-row"><span>Token No.</span><span>${code}</span></div>
      <div class="slip-row"><span>Date</span><span>${dateStr}</span></div>
      <div class="slip-stamp">Stamp / Sign</div>
    </div>
  `;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${code}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:Arial,sans-serif;}
  body{background:#eee;display:flex;flex-direction:column;align-items:center;padding:16px;gap:12px;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  .page{background:#fff;width:396px;border:1px solid #ccc;}
  .page.size-a6{width:361px;}
  .slip{padding:16px;border-bottom:2px dashed #999;position:relative;}
  .slip:last-child{border-bottom:none;}
  .slip-label{font-size:10px;color:#888;text-align:right;margin-bottom:4px;}
  .slip-title{font-size:15px;font-weight:700;text-align:center;letter-spacing:1px;margin-bottom:10px;}
  .slip-row{display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px solid #eee;}
  .slip-row span:first-child{color:#555;}
  .slip-row span:last-child{font-weight:700;}
  .slip-stamp{margin-top:14px;height:40px;border:1px dashed #bbb;display:flex;align-items:center;justify-content:center;font-size:10px;color:#aaa;}
  .page.size-a6 .slip{padding:13px;}
  .page.size-a6 .slip-title{font-size:16px;margin-bottom:6px;}
  .page.size-a6 .slip-row{font-size:14px;padding:4px 0;}
  .page.size-a6 .slip-label{font-size:10px;margin-bottom:3px;}
  .page.size-a6 .slip-stamp{margin-top:8px;height:28px;font-size:10px;}
  .cut-gap{height:0;}
  .page.size-a6 .slip{border-bottom:none;}
  .page.size-a6 .cut-gap{height:1in;display:flex;align-items:center;justify-content:center;}
  .cut-line{width:100%;border-top:1.5px dashed #999;position:relative;}
  .cut-line::after{content:'✂';position:absolute;top:-9px;left:50%;transform:translateX(-50%);background:#fff;padding:0 5px;font-size:11px;color:#999;}
  .btns{display:flex;gap:10px;align-items:center;flex-wrap:wrap;}
  .btn{padding:10px 18px;border:none;border-radius:8px;font-size:13px;cursor:pointer;font-weight:600;font-family:inherit;}
  .btn-print{background:#333;color:#fff;}
  .btn-close{background:#e8e8e8;color:#333;}
  .size-picker{display:flex;gap:6px;align-items:center;font-size:13px;}
  .size-picker select{padding:6px 8px;border-radius:6px;border:1.5px solid #ccc;font-size:13px;}
  .size-note{font-size:11px;color:#888;width:100%;}
  #print-style-a5, #print-style-a6{ display:none; }
</style>
</head>
<body>
<div class="page" id="slip-page">
  ${slipBlock('Donor Copy')}
  <div class="cut-gap"><div class="cut-line"></div></div>
  <div id="office-copy">${slipBlock('Office Copy')}</div>
</div>
<div class="btns">
  <span class="size-picker">
    <label for="paper-size">Paper:</label>
    <select id="paper-size">
      <option value="A5">A5 (2 copies, 1 sheet)</option>
      <option value="A6">A6 (2 copies, 1 sheet)</option>
    </select>
  </span>
  <button class="btn btn-print" id="print-btn" onclick="window.print()">🖨 Print</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
  <div class="size-note" id="size-note"></div>
</div>
<style id="page-size-style"></style>
<script>
  var pageSizeStyle = document.getElementById('page-size-style');
  var officeCopy = document.getElementById('office-copy');
  var slipPage = document.getElementById('slip-page');
  var printBtn = document.getElementById('print-btn');
  var sizeNote = document.getElementById('size-note');
  var select = document.getElementById('paper-size');

  function applySize(v) {
    if (v === 'A6') {
      pageSizeStyle.textContent = '@media print{ @page{size:A6;margin:3mm;} body{background:#fff;padding:0;} .page{border:none;width:100%;} .btns{display:none;} }';
      officeCopy.style.display = '';
      slipPage.classList.add('size-a6');
      printBtn.textContent = '🖨 Print (A6, 2 copies)';
      sizeNote.textContent = '';
    } else {
      pageSizeStyle.textContent = '@media print{ @page{size:A5;margin:6mm;} body{background:#fff;padding:0;} .page{border:none;width:100%;} .btns{display:none;} }';
      officeCopy.style.display = '';
      slipPage.classList.remove('size-a6');
      printBtn.textContent = '🖨 Print (A5, 2 copies)';
      sizeNote.textContent = '';
    }
  }

  select.value = ${JSON.stringify(startSize)};
  applySize(select.value);
  select.onchange = function() {
    applySize(this.value);
    if (window.opener && window.opener.setTokenSlipSize) window.opener.setTokenSlipSize(this.value);
  };
</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=430,height=760,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view slip', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

// A Pass-type donation (Swamivatsalya Pass, નિશાળ ગરણું, etc.) is entered
// and receipted as ONE line for the whole family — but the family members
// attending may come through the gate separately, each needing their own
// individual pass in hand, not one shared paper for all of them (user
// request 2026-09-24). This prints pass_qty separate small tear-off slips
// ("Pass 1 of 4", "Pass 2 of 4", ...) from that single donation line, same
// physical-ticket pattern as showTokenSlip above, just repeated N times
// and laid out to flow several per sheet instead of a fixed 2-copy split.
async function printPassSlips(donationId) {
  const { data: d, error } = await db.from('dr_donations').select('*').eq('id', donationId).single();
  if (error || !d) { showToast('Could not load entry', 'error'); return; }
  if (!d.pass_qty || d.pass_qty <= 0) { showToast('This entry has no pass quantity to print', 'error'); return; }

  const { data: org } = await db.from('dr_organizations').select('name').eq('id', d.org_id || currentOrgId).single();
  const { data: h } = d.general_head_id ? await db.from('dr_general_heads').select('name').eq('id', d.general_head_id).single() : { data: null };

  // Best-effort receipt number for display only (never assigns one) —
  // checks the line itself, then its parent token, then that token's
  // printed splits, same fallback order Reports uses.
  let receiptLabel = 'Pending print';
  if (d.receipt_no) {
    receiptLabel = String(d.receipt_no);
  } else if (d.token_id) {
    const { data: t } = await db.from('dr_receipt_tokens').select('receipt_no').eq('id', d.token_id).single();
    if (t?.receipt_no) {
      receiptLabel = String(t.receipt_no);
    } else {
      const { data: splits } = await db.from('dr_token_splits').select('receipt_no').eq('token_id', d.token_id).not('receipt_no', 'is', null);
      if (splits && splits.length) receiptLabel = splits.map(s => s.receipt_no).join(', ');
    }
  }

  const name = d.receipt_name || d.donor_name;
  const dt = new Date(d.created_at);
  const dateStr = dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const headName = h?.name || '';
  const orgName = org?.name || '';
  const total = d.pass_qty;

  const slipBlock = i => `
    <div class="slip">
      <div class="slip-org">${orgName}</div>
      <div class="slip-title">${headName}</div>
      <div class="slip-pass-no">Pass ${i} of ${total}</div>
      <div class="slip-row"><span>Name</span><span>${name}</span></div>
      ${d.family_no ? `<div class="slip-row"><span>Family No.</span><span>${d.family_no}</span></div>` : ''}
      <div class="slip-row"><span>Receipt No.</span><span>${receiptLabel}</span></div>
      <div class="slip-row"><span>Date</span><span>${dateStr}</span></div>
    </div>
  `;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<title>${headName} — ${total} passes</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:Arial,sans-serif;}
  body{background:#eee;padding:16px;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  .btns{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px;}
  .btn{padding:10px 18px;border:none;border-radius:8px;font-size:13px;cursor:pointer;font-weight:600;font-family:inherit;}
  .btn-print{background:#333;color:#fff;}
  .btn-close{background:#e8e8e8;color:#333;}
  .grid{display:flex;flex-wrap:wrap;gap:0;}
  .slip{width:3.3in;padding:12px 14px;border:1.5px dashed #999;margin:-0.75px;background:#fff;}
  .slip-org{font-size:10px;color:#888;text-align:center;margin-bottom:2px;}
  .slip-title{font-size:13px;font-weight:800;color:#7B1E3B;text-align:center;letter-spacing:0.3px;margin-bottom:2px;}
  .slip-pass-no{font-size:15px;font-weight:800;text-align:center;color:#1565C0;margin-bottom:8px;}
  .slip-row{display:flex;justify-content:space-between;font-size:11.5px;padding:3px 0;border-bottom:1px solid #eee;}
  .slip-row span:first-child{color:#555;}
  .slip-row span:last-child{font-weight:700;text-align:right;}
  @media print{
    @page{size:A4;margin:8mm;}
    body{background:#fff;padding:0;}
    .btns{display:none;}
    .slip{page-break-inside:avoid;}
  }
</style>
</head>
<body>
<div class="btns">
  <button class="btn btn-print" onclick="window.print()">🖨 Print all ${total} passes</button>
  <button class="btn btn-close" onclick="window.close()">Close</button>
</div>
<div class="grid">
  ${Array.from({ length: total }, (_, i) => slipBlock(i + 1)).join('')}
</div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=760,height=800,scrollbars=yes');
  if (!win) { showToast('Allow pop-ups to view passes', 'error'); return; }
  win.document.write(html);
  win.document.close();
}

function numToGujaratiWords(n) {
  if (!n || n === 0) return 'શૂન્ય';
  const ones = ['', 'એક', 'બે', 'ત્રણ', 'ચાર', 'પાંચ', 'છ', 'સાત', 'આઠ', 'નવ',
    'દસ', 'અગિયાર', 'બાર', 'તેર', 'ચૌદ', 'પંદર', 'સોળ', 'સત્તર', 'અઢાર', 'ઓગણીસ'];
  const tens = ['', '', 'વીસ', 'ત્રીસ', 'ચાળીસ', 'પચાસ', 'સાઈઠ', 'સિત્તેર', 'એંસી', 'નેવું'];
  function conv(x) {
    if (x === 0) return '';
    if (x < 20) return ones[x];
    if (x < 100) return tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
    if (x < 1000) return ones[Math.floor(x / 100)] + ' સો' + (x % 100 ? ' ' + conv(x % 100) : '');
    if (x < 100000) return conv(Math.floor(x / 1000)) + ' હજાર' + (x % 1000 ? ' ' + conv(x % 1000) : '');
    return conv(Math.floor(x / 100000)) + ' લાખ' + (x % 100000 ? ' ' + conv(x % 100000) : '');
  }
  return conv(Math.floor(n));
}
