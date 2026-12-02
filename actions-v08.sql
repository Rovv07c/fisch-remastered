-- Beta 13: run only on a TEST project, after staging-v08.sql and online-v08.sql.
begin;
create table if not exists public.fisch_v08_actions (
 id uuid primary key, campaign_id uuid not null references public.fisch_v08_staging(owner) on delete cascade,
 actor uuid not null references auth.users(id) on delete cascade,
 type text not null check(type in ('buy','sell','equip','cancel','craft','use','bucket','travel','continue','recover','train','training','bank','permit','deploy','watch','retrieve','strike','pickup','overflow','overload','accept','claim','dive','property','meal','point','fish-roll','pass')),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=16000),
 day text not null, round integer not null, turn integer not null,
 status text not null default 'pending' check(status in ('pending','applied','rejected')),
 created_at timestamptz not null default now(), resolved_at timestamptz
);
alter table public.fisch_v08_actions drop constraint if exists fisch_v08_actions_type_check;
alter table public.fisch_v08_actions add constraint fisch_v08_actions_type_check check(type in ('buy','sell','equip','cancel','craft','use','bucket','travel','continue','recover','train','training','bank','permit','deploy','watch','retrieve','strike','pickup','overflow','overload','accept','claim','dive','property','meal','point','fish-roll','pass'));
alter table public.fisch_v08_actions add column if not exists reason text;
alter table public.fisch_v08_actions enable row level security;
revoke all on public.fisch_v08_actions from public,anon,authenticated;
create index if not exists fisch_v08_action_campaign_queue on public.fisch_v08_actions(campaign_id,created_at,id) where status='pending';
create index if not exists fisch_v08_action_player_history on public.fisch_v08_actions(campaign_id,actor,created_at desc);
create unique index if not exists fisch_v08_action_pending_type on public.fisch_v08_actions(campaign_id,actor,type) where status='pending';
create or replace function public.fisch_v08_action_submit(target uuid, action_id uuid, action_type text, body jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); c jsonb;
begin
 if viewer is null or public.fisch_v08_role_for(viewer) is distinct from 'player' then raise exception 'Acesso negado' using errcode='42501'; end if;
 select st.payload->'campaign' into c from public.fisch_v08_staging st where st.owner=target and public.fisch_v08_role_for(st.owner)='master' for update of st;
 if c is null or not exists(select 1 from jsonb_array_elements(c->'players') p where p->>'id'=viewer::text) then raise exception 'Acesso negado' using errcode='42501'; end if;
 if action_id is null or action_type is null or action_type not in ('buy','sell','equip','cancel','craft','use','bucket','travel','continue','recover','train','training','bank','permit','deploy','watch','retrieve','strike','pickup','overflow','overload','accept','claim','dive','property','meal','point','fish-roll','fish-start','fish-wait','fish-recast','fish-cancel','fish-score','pass') or jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>16000 then raise exception 'Ação inválida'; end if;
 if exists(select 1 from public.fisch_v08_actions a where a.id=action_id and a.actor=viewer and a.campaign_id=target and a.type=action_type and a.payload=body) then return action_id; end if;
 if action_type<>'equip' and not exists(select 1 from jsonb_array_elements(c->'players') with ordinality p(value,position) where p.value->>'id'=viewer::text and p.position=coalesce((c#>>'{world,turn}')::bigint,1)) then raise exception 'Ainda não é o turno deste jogador.' using errcode='42501'; end if;
 if action_type in ('buy','sell') and c#>array['fishing',viewer::text] is not null then raise exception 'Encerre a pescaria antes de negociar.' using errcode='22023'; end if;
 if (select count(*) from public.fisch_v08_actions where actor=viewer and campaign_id=target and created_at>now()-interval '1 minute')>=12 then raise exception 'Aguarde antes de enviar outra ação'; end if;
 insert into public.fisch_v08_actions(id,campaign_id,actor,type,payload,day,round,turn) values(action_id,target,viewer,action_type,body,c#>>'{world,day}',(c#>>'{world,round}')::int,coalesce((c#>>'{world,turn}')::int,1));
 return action_id;
end; $$;
create or replace function public.fisch_v08_action_list() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.fisch_v08_is_master(),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at,q.id) from (select id,actor,type,payload,day,round,turn,created_at from public.fisch_v08_actions where campaign_id=auth.uid() and status='pending' order by created_at,id limit 100) q),'[]'::jsonb);
end; $$;
create or replace function public.fisch_v08_action_finish(action_id uuid, expected_revision bigint, backup jsonb, accepted boolean) returns bigint
language plpgsql security definer set search_path='' as $$
declare rev bigint;
begin
 if auth.uid() is null or not coalesce(public.fisch_v08_is_master(),false) then raise exception 'Acesso negado' using errcode='42501'; end if;
 -- Lock the campaign before the action; submission uses the same lock order.
 select revision into rev from public.fisch_v08_staging where owner=auth.uid() for update;
 if rev is null or rev is distinct from expected_revision then raise exception 'Conflito de revisão' using errcode='40001'; end if;
 if not exists(select 1 from public.fisch_v08_actions where id=action_id and campaign_id=auth.uid() and status='pending' for update) then raise exception 'Ação indisponível'; end if;
 if accepted is null then raise exception 'Resultado inválido'; end if;
 if accepted then rev:=public.fisch_v08_stage_write(expected_revision,backup); end if;
 update public.fisch_v08_actions set status=case when accepted then 'applied' else 'rejected' end,resolved_at=now() where id=action_id and campaign_id=auth.uid();
 return rev;
end; $$;
create or replace function public.fisch_v08_player_actions(target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); c jsonb;
begin
 if viewer is null or public.fisch_v08_role_for(viewer) is distinct from 'player' then raise exception 'Acesso negado' using errcode='42501'; end if;
 select st.payload->'campaign' into c from public.fisch_v08_staging st where st.owner=target and public.fisch_v08_role_for(st.owner)='master';
 if c is null or not exists(select 1 from jsonb_array_elements(c->'players') p where p->>'id'=viewer::text) then raise exception 'Acesso negado' using errcode='42501'; end if;
 return jsonb_build_object(
 'rodNames',coalesce((select jsonb_agg(distinct i->'name') from jsonb_array_elements(c->'items') i where i->>'owner'=viewer::text and i->>'kind'='item' and (case when jsonb_typeof(c#>'{catalog,rods}')='array' then exists(select 1 from jsonb_array_elements(c#>'{catalog,rods}') rod where rod->>'name'=i->>'name') else i->>'name' in ('Stick','Inicial','Sorte','Firme','Mista') end)),'[]'::jsonb),
 'bucketNames',coalesce((select jsonb_agg(distinct i->'name') from jsonb_array_elements(c->'items') i where i->>'owner'=viewer::text and i->>'kind'='item' and (case when jsonb_typeof(c#>'{catalog,buckets}')='array' then exists(select 1 from jsonb_array_elements(c#>'{catalog,buckets}') b where b->>'name'=i->>'name') else i->>'name' in ('Balde Velho','Balde Novo','Balde Big','Caixa') end)),'[]'::jsonb),
 'itemDefinitions',coalesce((select jsonb_agg(jsonb_build_object('id',d->'id','name',d->'name','recipe',d->'recipe','vida',d->'vida','energia',d->'energia','saciedade',d->'saciedade')) from jsonb_array_elements(coalesce(c#>'{catalog,custom-items}','[]'::jsonb)) d),'[]'::jsonb),
 'actions',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (select id,type,status,reason,created_at from public.fisch_v08_actions where campaign_id=target and actor=viewer order by created_at desc limit 30) a),'[]'::jsonb),
 'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r->'id','type',r->'type','status',r->'status','label',r->'label','quoted',r->'quoted')) from jsonb_array_elements(coalesce(c#>'{commerce,requests}','[]'::jsonb)) r where r->>'owner'=viewer::text),'[]'::jsonb),
 'shops',coalesce((select jsonb_agg(jsonb_build_object('id',s->'id','name',s->'name','location',s->'location','island',s->'island','region',s->'region','start',s->'start','end',s->'end','closed',s->'closed')) from jsonb_array_elements(coalesce(c#>'{commerce,shops}','[]'::jsonb)) s),'[]'::jsonb),
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',o->'id','shopId',o->'shopId','name',o->'name','price',o->'price','stock',o->'stock')) from jsonb_array_elements(coalesce(c#>'{commerce,offers}','[]'::jsonb)) o),'[]'::jsonb));
end; $$;
revoke all on function public.fisch_v08_action_submit(uuid,uuid,text,jsonb), public.fisch_v08_action_list(), public.fisch_v08_action_finish(uuid,bigint,jsonb,boolean), public.fisch_v08_player_actions(uuid) from public,anon,authenticated;
grant execute on function public.fisch_v08_action_submit(uuid,uuid,text,jsonb), public.fisch_v08_action_list(), public.fisch_v08_action_finish(uuid,bigint,jsonb,boolean), public.fisch_v08_player_actions(uuid) to authenticated;
-- The optional guard protects a player acting from an outdated screen.
create or replace function public.fisch_v08_submit_checked(target uuid, action_id uuid, action_type text, body jsonb, seen_revision bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare actual bigint; viewer uuid:=auth.uid();
begin
 if public.fisch_v08_role_for(viewer) is distinct from 'player' then raise exception 'Acesso negado' using errcode='42501'; end if;
 select revision into actual from public.fisch_v08_staging
   where owner=target and public.fisch_v08_role_for(owner)='master'
   and exists(select from jsonb_array_elements(payload#>'{campaign,players}') p where p->>'id'=viewer::text) for update;
 if actual is null then raise exception 'Acesso negado' using errcode='42501'; end if;
 if exists(select from public.fisch_v08_actions a where a.id=action_id and a.actor=viewer and a.campaign_id=target and a.type=action_type and a.payload=body)
   then return action_id; end if;
 if seen_revision is distinct from actual then raise exception 'A campanha foi atualizada. Atualize a ficha antes de enviar.' using errcode='40001'; end if;
 return public.fisch_v08_action_submit(target,action_id,action_type,body);
end; $$;

create or replace function public.fisch_v08_reject_action(action_id uuid, expected_revision bigint, detail text)
returns bigint language plpgsql security definer set search_path='' as $$
declare rev bigint;
begin
 rev:=public.fisch_v08_action_finish(action_id,expected_revision,null,false);
 update public.fisch_v08_actions set reason=left(detail,240) where id=action_id and campaign_id=auth.uid();
 return rev;
end; $$;

revoke all on function public.fisch_v08_submit_checked(uuid,uuid,text,jsonb,bigint), public.fisch_v08_reject_action(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.fisch_v08_submit_checked(uuid,uuid,text,jsonb,bigint), public.fisch_v08_reject_action(uuid,bigint,text) to authenticated;
commit;
