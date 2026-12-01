-- Autorização v0.8 separada. A lista de mestres é mantida pelo administrador do banco.
create table if not exists public.fisch_v08_masters (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.fisch_v08_masters enable row level security;
revoke all on public.fisch_v08_masters from public, anon, authenticated;

create or replace function public.fisch_v08_role_for(viewer uuid) returns text
language plpgsql stable security definer set search_path='' as $$
begin
  if viewer is null or not exists(select from auth.users where id=viewer and email_confirmed_at is not null) then return null; end if;
  if exists(select from public.fisch_v08_masters where user_id=viewer) then return 'master'; end if;
  return 'player';
end;
$$;
revoke all on function public.fisch_v08_role_for(uuid) from public,anon,authenticated;

create or replace function public.fisch_v08_is_master() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(public.fisch_v08_role_for(auth.uid())='master',false)
$$;
revoke all on function public.fisch_v08_is_master() from public,anon,authenticated;
grant execute on function public.fisch_v08_is_master() to authenticated;

create or replace function public.fisch_v08_roster() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.fisch_v08_is_master() then raise exception 'Acesso negado' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(u) order by u.name,u.id)
    from (select id,left(coalesce(nullif(trim(raw_user_meta_data->>'name'),''),'Jogador '||left(id::text,8)),60) as name
          from auth.users where public.fisch_v08_role_for(id)='player' and email_confirmed_at is not null
          order by name,id limit 500) u),'[]'::jsonb);
end;
$$;
revoke all on function public.fisch_v08_roster() from public,anon,authenticated;
grant execute on function public.fisch_v08_roster() to authenticated;
