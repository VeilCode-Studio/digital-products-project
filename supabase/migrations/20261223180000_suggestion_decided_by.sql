-- Which assistant approved or declined a suggested change (lib/change-suggestions.ts). Null: the merchant
-- did it in the admin. The name is kept as it was, so the record outlives the connection.
-- Apply to the PREVIEW project first, verify, then production.
alter table public.product_change_suggestions
  add column decided_by text check (char_length(decided_by) between 1 and 120);
