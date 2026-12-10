-- Persist the expected delivery date captured with a completed purchase.
-- Safe to run repeatedly.
alter table purchases
  add column if not exists expected_delivery_date date;
