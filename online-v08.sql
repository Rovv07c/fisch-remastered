-- Beta 12: isolated snapshot access. Run staging-v08.sql first, only in a test database.
-- Existing v0.7 tables are read only; no publication of the private staging table.
begin;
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
    'species',(select coalesce(jsonb_agg((select jsonb_object_agg(k,v) from jsonb_each(s) as f(k,v) where k in ('id','name','rarity','details','price','image','region','min_weight','max_weight'))),'[]'::jsonb) from jsonb_array_elements(c.value->'species') s where exists(select 1 from jsonb_array_elements(c.value->'discoveries') d where d->>'owner'=viewer and d->>'species_id'=s->>'id')),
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
    'fishing',case when c.value#>array['fishing',viewer,'phase']='"fight"'::jsonb then jsonb_build_object('phase','fight','pulls',c.value#>array['fishing',viewer,'pulls'],'resilience',c.value#>array['fishing',viewer,'resilience'],'playerDie',c.value#>array['fishing',viewer,'playerDie']) when c.value#>array['fishing',viewer] is not null then jsonb_build_object('phase','active') else null end
  )), '[]'::jsonb) into result
  from public.fisch_v08_staging st
  
  cross join lateral (select st.payload->'campaign' as value) c
  cross join lateral jsonb_array_elements(c.value->'players') with ordinality p(value,ordinality)
  where p.value->>'id'=viewer and public.fisch_v08_role_for(st.owner)='master';
  return result;
end; $$;
revoke all on function public.fisch_v08_player_read() from public, anon, authenticated;
grant execute on function public.fisch_v08_player_read() to authenticated;
commit;
