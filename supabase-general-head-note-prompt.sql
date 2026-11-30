-- Lets a specific general head ask for one extra free-text detail alongside
-- its amount (e.g. Subhanpura Sangh's paper book has "તારીખ:-" next to
-- Vyakhyan Prabhavna and "તપ:-" next to Tap Prabhavna - a date or a vrat
-- name, not an amount). NULL (the default, every existing head) means no
-- extra field shows at all - purely additive, no behavior change for any
-- head that doesn't opt in.
alter table dr_general_heads add column if not exists note_prompt text;
