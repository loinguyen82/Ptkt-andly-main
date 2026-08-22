-- Store each authenticated user's VietAPI key in Supabase Vault. The browser
-- never receives a persisted key after its initial save.
create extension if not exists supabase_vault with schema vault;

create table if not exists public.sidekick_provider_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret_id uuid not null unique,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.sidekick_provider_credentials enable row level security;
revoke all on table public.sidekick_provider_credentials from public, anon, authenticated;

create or replace function public.sidekick_save_provider_key(p_user_id uuid, p_provider_key text)
returns table(configured boolean)
language plpgsql security definer set search_path = public, vault
as $$
declare existing_secret uuid;
begin
  if p_user_id is null
    or char_length(p_provider_key) not between 11 and 503
    or p_provider_key !~ '^sk-[A-Za-z0-9._-]+$' then
    raise exception 'INVALID_PROVIDER_KEY' using errcode = '22023';
  end if;
  select secret_id into existing_secret from public.sidekick_provider_credentials where user_id = p_user_id for update;
  if existing_secret is null then
    existing_secret := vault.create_secret(p_provider_key, 'sidekick-user-' || p_user_id::text, 'Encrypted VietAPI key for Sidekick');
    insert into public.sidekick_provider_credentials(user_id, secret_id) values (p_user_id, existing_secret);
  else
    perform vault.update_secret(existing_secret, p_provider_key);
    update public.sidekick_provider_credentials set updated_at = timezone('utc', now()) where user_id = p_user_id;
  end if;
  return query select true;
end;
$$;

create or replace function public.sidekick_get_provider_key(p_user_id uuid)
returns table(provider_key text)
language sql security definer set search_path = public, vault
as $$
  select decrypted_secret
  from vault.decrypted_secrets secret
  join public.sidekick_provider_credentials credential on credential.secret_id = secret.id
  where credential.user_id = p_user_id
  limit 1;
$$;

create or replace function public.sidekick_provider_key_status(p_user_id uuid)
returns table(configured boolean)
language sql security definer set search_path = public
as $$
  select exists(select 1 from public.sidekick_provider_credentials where user_id = p_user_id);
$$;

create or replace function public.sidekick_delete_provider_key(p_user_id uuid)
returns table(configured boolean)
language plpgsql security definer set search_path = public, vault
as $$
declare old_secret uuid;
begin
  delete from public.sidekick_provider_credentials where user_id = p_user_id returning secret_id into old_secret;
  if old_secret is not null then delete from vault.secrets where id = old_secret; end if;
  return query select false;
end;
$$;

revoke all on function public.sidekick_save_provider_key(uuid, text) from public, anon, authenticated;
revoke all on function public.sidekick_get_provider_key(uuid) from public, anon, authenticated;
revoke all on function public.sidekick_provider_key_status(uuid) from public, anon, authenticated;
revoke all on function public.sidekick_delete_provider_key(uuid) from public, anon, authenticated;
grant execute on function public.sidekick_save_provider_key(uuid, text) to service_role;
grant execute on function public.sidekick_get_provider_key(uuid) to service_role;
grant execute on function public.sidekick_provider_key_status(uuid) to service_role;
grant execute on function public.sidekick_delete_provider_key(uuid) to service_role;
