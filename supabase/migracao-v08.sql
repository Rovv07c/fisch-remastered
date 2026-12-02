-- Fisch Remastered v0.8 | Migração idempotente em uma transação.
begin;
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
-- Gerado a partir das tabelas privadas. Campos de equipe, licenças e missões
-- pertencentes a outros jogadores ficam fora da projeção individual.
create or replace function public.fisch_v08_adventure_view(c jsonb, viewer text) returns jsonb
language sql stable set search_path='' as $$
 with world as (
  select c#>>'{world,day}' as day,(c#>>'{world,round}')::integer as round,
     (c#>>'{world,day}')::date-'1970-01-01'::date as days
 ), clock as (
  select days*48+round-1 as now_tick, day||'/'||((round-1)/8) as period_key,
    (array['Madrugada','Manhã','Meio-dia','Tarde','Noitinha','Noite'])[(round-1)/8+1] as period
  from world
 ), place as (
  select c#>array['expedition','locations',viewer] as loc,
         coalesce(c#>'{expedition,sites}','{}'::jsonb) as sites
 ), regions as (
  select r, place.sites->('['||(r->'island')::text||','||(r->'name')::text||']') as cfg,
         c#>array['worldSystems','islands',r->>'island'] as weather
  from place,jsonb_array_elements(coalesce(c#>'{catalog,regions}','[]'::jsonb)) r
 ), active_events as (
  select e from clock,jsonb_array_elements(coalesce(c#>'{worldSystems,events}','[]'::jsonb)) e
  where ((e#>>'{start,day}')::date-'1970-01-01'::date)*48+(e#>>'{start,round}')::integer-1<=clock.now_tick
    and ((e#>>'{end,day}')::date-'1970-01-01'::date)*48+(e#>>'{end,round}')::integer-1>=clock.now_tick
 ), nets as (
  select n-'item'-'owner'||jsonb_build_object('population',
   case when clock.now_tick<(n->>'placed')::int+(n->>'interval')::int
      or clock.now_tick>=(n->>'expires')::int+2*(n->>'interval')::int
      or weather->>'period' is distinct from clock.period_key
      or exists(select from active_events a where a.e->>'type'='Fechamento'
           and coalesce(a.e->>'island','') in ('',n->>'island')
           and coalesce(a.e->>'region','') in ('',n->>'name'))
     then 0 else (select count(*) from jsonb_array_elements(c->'species') sp
      cross join lateral (select c#>array['catalog','fish-rules',sp->>'id'] as f) fish
      where sp->>'rarity' in ('Comum','Incomum','Inusitado') and f is not null
      and coalesce(f->>'island','') in ('',n->>'island')
      and coalesce(f->>'region','') in ('',n->>'name')
      and coalesce(f->>'period','') in ('',clock.period)
      and coalesce(nullif(f->>'weather','Limpo'),case when f->>'weather'='Limpo' then 'Ensolarado' else '' end) in ('',weather->>'weather')
      and coalesce(f->>'bait','')='') end) as row
  from clock,jsonb_array_elements(coalesce(c#>'{expedition,nets}','[]'::jsonb)) n
  cross join lateral (select c#>array['worldSystems','islands',n->>'island'] as weather) as w
  where n->>'owner'=viewer
 )
 select jsonb_build_object(
  'location',place.loc,
  'regions',coalesce((select jsonb_agg(jsonb_build_object(
    'island',r->'island','name',r->'name','depth',r->'depth',
    'port',cfg->'port','nets',cfg->'nets','bank',cfg->'bank','license',cfg->'license',
    'dive',cfg->'dive','tier',cfg->'tier','licensePrice',cfg->'licensePrice',
    'housePrice',cfg->'housePrice','mealPrice',cfg->'mealPrice','fare',cfg->'fare',
    'weather',jsonb_build_object('weather',weather->'weather','pending',weather->>'period' is distinct from clock.period_key)
  )) from regions),'[]'::jsonb),
  'journey',(select c#>array['expedition','journeys',viewer]),
  'training',(select c#>array['expedition','training',viewer]),
  'nets',coalesce((select jsonb_agg(row) from nets),'[]'::jsonb),
  'licenses',coalesce((select jsonb_agg(l-'owner') from jsonb_array_elements(coalesce(c#>'{expedition,licenses}','[]'::jsonb)) l
     where l->>'owner'=viewer and (l->>'until')::int>=clock.now_tick),'[]'::jsonb),
  'properties',coalesce((select jsonb_agg(h-'owner') from jsonb_array_elements(coalesce(c#>'{expedition,properties}','[]'::jsonb)) h where h->>'owner'=viewer),'[]'::jsonb),
  'quests',coalesce(c#>'{expedition,quests}','[]'::jsonb),
  'log',coalesce((select jsonb_agg(q-'owner') from jsonb_array_elements(coalesce(c#>'{expedition,log}','[]'::jsonb)) q where q->>'owner'=viewer),'[]'::jsonb),
  'honor',(select coalesce(p#>array['islandHonor',place.loc->>'island'],p->'honra') from jsonb_array_elements(c->'players') p where p->>'id'=viewer),
  'events',coalesce((select jsonb_agg(e-'species') from jsonb_array_elements(coalesce(c#>'{worldSystems,events}','[]'::jsonb)) e
    where e->'public'='true'::jsonb and ((e#>>'{end,day}')::date-'1970-01-01'::date)*48+(e#>>'{end,round}')::integer-1>=clock.now_tick),'[]'::jsonb)
 ) from place,clock
$$;
revoke all on function public.fisch_v08_adventure_view(jsonb,text) from public,anon,authenticated;
create or replace function public.fisch_v08_player_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare viewer text := auth.uid()::text; result jsonb;
begin
  if viewer is null or public.fisch_v08_role_for(auth.uid()) is distinct from 'player' then
    raise exception 'Acesso negado' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'campaignId', st.owner, 'revision', st.revision, 'updatedAt',st.updated_at,
    'player', (select jsonb_object_agg(k,v) from jsonb_each(p.value) as field(k,v) where k in ('id','name','money','level','xp','points','vida','energia','saciedade','forca','honra','velocidade','resistencia','sorte','carisma','capacity','fish_capacity','bankBalance')),
    'world',jsonb_build_object('day',c.value#>'{world,day}','round',c.value#>'{world,round}','turn',c.value#>'{world,turn}','yourTurn',p.ordinality=coalesce((c.value#>>'{world,turn}')::int,1)),
    'items',(select coalesce(jsonb_agg((select jsonb_object_agg(k,v) from jsonb_each(i) as f(k,v) where k in ('id','kind','name','quantity','weight','size','durability','mutation','perfect','equipped','dirty','overflow','held','captured_day','captured_round','editionId','species_id','catalog_id','ground','origin'))),'[]'::jsonb) from jsonb_array_elements(c.value->'items') i where i->>'owner'=viewer),
    'species',(select coalesce(jsonb_agg((select jsonb_object_agg(k,v) from jsonb_each(s) as f(k,v) where k in ('id','name','rarity','xp','details','price','image','region','min_weight','max_weight'))),'[]'::jsonb) from jsonb_array_elements(c.value->'species') s where exists(select 1 from jsonb_array_elements(c.value->'discoveries') d where d->>'owner'=viewer and d->>'species_id'=s->>'id')),
    'notices',(select coalesce(jsonb_agg(jsonb_build_object('text',n->'text','kind',n->'kind','day',n->'day','round',n->'round')),'[]'::jsonb) from jsonb_array_elements(coalesce(c.value#>'{commerce,notices}','[]'::jsonb)) n where n->>'owner'=viewer),
    'adventure',public.fisch_v08_adventure_view(c.value,viewer),
    'bestiaryTotal',jsonb_array_length(c.value->'species'),
    'npcs',(select coalesce(jsonb_agg(jsonb_build_object(
       'name',n->'name','job',n->'job','island',n->'island','region',n->'region','location',n->'location',
       'relationship',(select r->'status' from jsonb_array_elements(coalesce(c.value->'npc_relations','[]'::jsonb)) r
          where r->>'npc_id'=n->>'id' and r->>'player_id'=viewer limit 1)
    )),'[]'::jsonb) from jsonb_array_elements(coalesce(c.value->'npcs','[]'::jsonb)) n),
    'manual',(select coalesce(jsonb_agg(jsonb_build_object('title',m->'title','body',m->'body') order by case when (m->>'position') ~ '^[0-9]{1,9}$' then (m->>'position')::integer else 2147483647 end),'[]'::jsonb) from jsonb_array_elements(c.value->'manual') m),
    'newspapers',(select coalesce(jsonb_agg(jsonb_build_object('number',e->'number','day',e->'day','headline',e->'headline','name',e#>'{identity,name}','pages',(select coalesce(jsonb_agg(jsonb_build_object('title',pg->'title','body',pg->'body','image',pg->'image')),'[]'::jsonb) from jsonb_array_elements(e->'pages') pg))),'[]'::jsonb) from jsonb_array_elements(coalesce(c.value#>'{newspapers,editions}','[]'::jsonb)) e where e->>'status'='published' and exists(select 1 from jsonb_array_elements(c.value->'items') i where i->>'owner'=viewer and i->>'kind'='item' and i->>'editionId'=e->>'id' and (i->>'quantity')::numeric>0)),
    'fishing',case when c.value#>array['fishing',viewer] is not null then jsonb_build_object('phase',c.value#>array['fishing',viewer,'phase'],'remaining',c.value#>array['fishing',viewer,'remaining'],'scoreMode',c.value#>array['fishing',viewer,'scoreMode'],'pulls',c.value#>array['fishing',viewer,'maxPulls'],'resilience',c.value#>array['fishing',viewer,'maxRes'],'playerWins',c.value#>array['fishing',viewer,'playerWins'],'fishWins',c.value#>array['fishing',viewer,'fishWins'],'name',c.value#>array['fishing',viewer,'name'],'weight',c.value#>array['fishing',viewer,'weight']) else null end
  )), '[]'::jsonb) into result
  from public.fisch_v08_staging st
  
  cross join lateral (select st.payload->'campaign' as value) c
  cross join lateral jsonb_array_elements(c.value->'players') with ordinality p(value,ordinality)
  where p.value->>'id'=viewer and public.fisch_v08_role_for(st.owner)='master';
  return result;
end; $$;
revoke all on function public.fisch_v08_player_read() from public, anon, authenticated;
grant execute on function public.fisch_v08_player_read() to authenticated;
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

-- Lightweight Realtime signal: clients receive only a campaign id and counters,
-- never the staged campaign JSON. RLS limits each row to its master and linked players.
create table if not exists public.fisch_v08_revision_events (
  owner uuid primary key references public.fisch_v08_staging(owner) on delete cascade,
  revision bigint not null,
  event_seq bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.fisch_v08_revision_events enable row level security;
revoke all on public.fisch_v08_revision_events from public,anon,authenticated;
grant select on public.fisch_v08_revision_events to authenticated;

create or replace function public.fisch_v08_can_watch(target uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then return false; end if;
  if target=viewer and public.fisch_v08_role_for(viewer)='master' then return true; end if;
  return exists(
    select 1 from public.fisch_v08_staging st
    cross join lateral jsonb_array_elements(st.payload#>'{campaign,players}') p
    where st.owner=target and public.fisch_v08_role_for(st.owner)='master' and p->>'id'=viewer::text
  );
end; $$;
revoke all on function public.fisch_v08_can_watch(uuid) from public,anon,authenticated;
grant execute on function public.fisch_v08_can_watch(uuid) to authenticated;
drop policy if exists fisch_v08_revision_events_watch on public.fisch_v08_revision_events;
create policy fisch_v08_revision_events_watch on public.fisch_v08_revision_events
  for select to authenticated using (public.fisch_v08_can_watch(owner));

create or replace function public.fisch_v08_signal_stage_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.fisch_v08_revision_events(owner,revision,event_seq,updated_at)
  values(new.owner,new.revision,1,new.updated_at)
  on conflict(owner) do update set revision=excluded.revision,
    event_seq=public.fisch_v08_revision_events.event_seq+1,updated_at=excluded.updated_at;
  return new;
end; $$;
drop trigger if exists fisch_v08_stage_realtime_signal on public.fisch_v08_staging;
create trigger fisch_v08_stage_realtime_signal after insert or update on public.fisch_v08_staging
  for each row execute function public.fisch_v08_signal_stage_change();

create or replace function public.fisch_v08_signal_action_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare campaign_owner uuid; current_revision bigint;
begin
  campaign_owner:=coalesce(new.campaign_id,old.campaign_id);
  select revision into current_revision from public.fisch_v08_staging where owner=campaign_owner;
  if current_revision is not null then
    insert into public.fisch_v08_revision_events(owner,revision,event_seq,updated_at)
    values(campaign_owner,current_revision,1,now())
    on conflict(owner) do update set revision=excluded.revision,
      event_seq=public.fisch_v08_revision_events.event_seq+1,updated_at=excluded.updated_at;
  end if;
  return new;
end; $$;
drop trigger if exists fisch_v08_action_realtime_signal on public.fisch_v08_actions;
create trigger fisch_v08_action_realtime_signal after insert or update on public.fisch_v08_actions
  for each row execute function public.fisch_v08_signal_action_change();

-- Supabase creates this publication automatically. The guard keeps local SQL tests
-- and non-Supabase PostgreSQL installations rerunnable.
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fisch_v08_revision_events') then
    execute 'alter publication supabase_realtime add table public.fisch_v08_revision_events';
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
