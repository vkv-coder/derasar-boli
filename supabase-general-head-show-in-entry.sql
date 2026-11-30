-- Lets a general head be hidden from the Donation Entry screen while
-- staying fully manageable in Heads Setup (toggle back on any time) -
-- e.g. Subhanpura Sangh's 13 heads matching their paper receipt book
-- should be the only ones a cashier sees day-to-day, while the carried-
-- over extras (Ashtamangal items, permanent funds, membership) stay
-- available without cluttering entry. Defaults true so every existing
-- head, on every org, is completely unaffected.
alter table dr_general_heads add column if not exists show_in_entry boolean not null default true;
