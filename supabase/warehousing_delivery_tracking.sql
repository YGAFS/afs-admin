-- Track receipt of a purchase without requiring carrier integration.
alter table purchases
  add column if not exists delivery_completed_at timestamptz,
  add column if not exists delivery_completed_by_user_id uuid references auth.users(id) on delete set null;

create index if not exists purchases_delivery_tracking_idx
  on purchases (expected_delivery_date, delivery_completed_at)
  where cancelled_at is null;
