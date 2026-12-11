-- Track when a recorded purchase and its payment were cancelled.
-- Keep this separate from the bookkeeping email status so reporting history
-- remains intact after a cancellation is recorded.
alter table purchases
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by_user_id uuid references auth.users(id) on delete set null;

create index if not exists purchases_cancelled_idx
  on purchases (cancelled_at desc)
  where cancelled_at is not null;
