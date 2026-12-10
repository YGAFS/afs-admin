-- Add a display title and hoverable notes to recorded purchases.
-- Safe to run more than once.
alter table public.purchases
  add column if not exists title text,
  add column if not exists notes text;
