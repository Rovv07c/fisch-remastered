-- Optional future staging infrastructure. Does not modify v0.7 data.
-- Requires the existing public.fisch_v08_is_master() authorization function.
begin;
create table if not exists public.fisch_v08_staging (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload->>'format' = 'fisch-remastered-campaign' and payload->>'version' = '1' and octet_length(payload::text) <= 10000000),
  updated_at timestamptz not null default now()
);
alter table public.fisch_v08_staging enable row level security;
revoke all on public.fisch_v08_staging from public, anon, authenticated;
-- No direct client table access. RPCs explicitly check master and owner.
create or replace function public.fisch_v08_stage_read() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(public.fisch_v08_is_master(),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
  select jsonb_build_object('revision', revision, 'payload', payload, 'updated_at', updated_at) into result from public.fisch_v08_staging where owner=auth.uid();
  return result;
end; $$;
create or replace function public.fisch_v08_stage_write(expected_revision bigint, backup jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare result bigint;
begin
  if auth.uid() is null or not coalesce(public.fisch_v08_is_master(),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
  if expected_revision is null or expected_revision < 0 or backup is null or jsonb_typeof(backup) is distinct from 'object' or backup->>'format' is distinct from 'fisch-remastered-campaign' or backup->>'version' is distinct from '1' or jsonb_typeof(backup->'campaign') is distinct from 'object' or octet_length(backup::text)>10000000 then raise exception 'Backup inválido'; end if;
  -- Reject malformed snapshots at the RPC boundary, not only in JavaScript.
  if exists (select 1 from unnest(array['players','items','species','discoveries','manual']) k
    where jsonb_typeof(backup->'campaign'->k) is distinct from 'array')
    or jsonb_typeof(backup#>'{campaign,world}') is distinct from 'object'
    or coalesce(backup#>>'{campaign,world,round}','') !~ '^([1-9]|[1-3][0-9]|4[0-8])$'
    or coalesce(backup#>>'{campaign,world,turn}','1') !~ '^[1-9][0-9]{0,5}$'
    or coalesce(backup#>>'{campaign,world,day}','') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Estrutura da campanha inválida';
  end if;
  if exists (select 1 from jsonb_array_elements(backup#>'{campaign,players}') p
    where jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'id') is distinct from 'string' or p->>'id'='')
    or exists (select 1 from jsonb_array_elements(backup#>'{campaign,players}') p group by p->>'id' having count(*)>1) then
    raise exception 'Identificadores de jogador inválidos';
  end if;
  perform (backup#>>'{campaign,world,day}')::date;
  if expected_revision=0 then
    insert into public.fisch_v08_staging(owner,payload) values(auth.uid(),backup) on conflict(owner) do nothing returning revision into result;
  else
    update public.fisch_v08_staging set payload=backup, revision=revision+1, updated_at=now() where owner=auth.uid() and revision=expected_revision returning revision into result;
  end if;
  if result is null then raise exception 'Conflito de revisão: consulte a versão atual antes de salvar' using errcode='40001'; end if;
  return result;
end; $$;
revoke all on function public.fisch_v08_stage_read() from public, anon, authenticated;
revoke all on function public.fisch_v08_stage_write(bigint,jsonb) from public, anon, authenticated;
grant execute on function public.fisch_v08_stage_read() to authenticated;
grant execute on function public.fisch_v08_stage_write(bigint,jsonb) to authenticated;
commit;
