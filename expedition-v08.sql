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
