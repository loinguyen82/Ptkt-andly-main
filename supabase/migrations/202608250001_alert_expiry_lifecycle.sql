-- Persistent alert lifecycle: alerts may trigger repeatedly until their
-- calendar-time expiration. Execution/evaluation remains outside this migration.

alter table public.alerts
  add column if not exists expires_at timestamptz;

-- Existing rows predate explicit expiration. Give them the same bounded default
-- used by the API so no legacy alert becomes immortal after this migration.
update public.alerts
   set expires_at = created_at + interval '30 days'
 where expires_at is null;

alter table public.alerts
  alter column expires_at set not null;

alter table public.alerts
  drop constraint if exists alerts_status_check;

alter table public.alerts
  add constraint alerts_status_check
  check (status in ('ACTIVE', 'PAUSED', 'EXPIRED', 'DELETED'));

alter table public.alerts
  drop constraint if exists alerts_expires_after_created_check;

alter table public.alerts
  add constraint alerts_expires_after_created_check
  check (expires_at > created_at);

-- GET/evaluator paths scope by owner and sweep only non-terminal rows whose
-- expiry has elapsed. The partial index avoids scanning historical events.
create index if not exists alerts_owner_expiry_open_idx
  on public.alerts (owner_id, expires_at)
  where status in ('ACTIVE', 'PAUSED');

-- Keep the existing server-only Data API model explicit. This table already
-- has RLS enabled; client roles must not gain direct access through this change.
revoke all on table public.alerts from anon, authenticated;
