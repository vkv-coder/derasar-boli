-- Fixes a real collision found live 2026-11-30: generateManualReceiptFromCart()
-- lets a cashier type a specific receipt_no for an old/manual paper receipt,
-- with a duplicate-check at THAT moment — but never advanced the counter
-- past it, so the app's own normal auto-assign sequence could (and did)
-- later land on that same number again naturally. This RPC lets the
-- manual-entry flow push the counter past whatever number it just used,
-- closing the gap. No client write policy exists on dr_receipt_counters at
-- all (SELECT-only) by design, so this has to go through a RPC.
create or replace function dr_bump_receipt_counter(p_org_id uuid, p_used_no integer)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Same permission level as the manual back-entry insert itself (any
  -- approved org member, operator included — "Own org can add tokens"
  -- has no role restriction), not admin-only, so this never silently
  -- fails to run for an operator using the same feature.
  if dr_current_org_id() is distinct from p_org_id then
    raise exception 'Not a member of this organization.';
  end if;
  update dr_receipt_counters
    set next_no = greatest(next_no, p_used_no + 1)
    where org_id = p_org_id;
  if not found then
    insert into dr_receipt_counters (org_id, next_no) values (p_org_id, p_used_no + 1);
  end if;
end;
$$;

revoke all on function dr_bump_receipt_counter(uuid, integer) from public;
grant execute on function dr_bump_receipt_counter(uuid, integer) to authenticated;
