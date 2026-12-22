-- Histórico de entregas
create table public.entregas (
  id bigint generated always as identity primary key,
  clave uuid not null,
  usuario_id uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  empresa_id bigint not null references public.empresas (id),
  direccion text not null check (char_length(direccion) between 1 and 300),
  nota text not null default '' check (char_length(nota) <= 500),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  entregada_en timestamptz not null default now(),
  unique (usuario_id, clave)
);
create index on public.entregas (empresa_id, entregada_en desc);

alter table public.entregas enable row level security;
revoke all on public.entregas from anon, authenticated;
grant select, delete on public.entregas to authenticated;
grant insert (clave, empresa_id, direccion, nota, lat, lng, entregada_en) on public.entregas to authenticated;
grant all on public.entregas to service_role;

create policy ver_entregas on public.entregas for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero')
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

-- La hora puede venir atrasada (sin señal), pero no del futuro ni de hace más de una semana.
create policy registrar_entrega on public.entregas for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa())
    and entregada_en between now() - interval '7 days' and now() + interval '5 minutes');

-- "Deshacer" solo sirve el mismo día: el histórico no se puede borrar después.
create policy deshacer_entrega on public.entregas for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and entregada_en > now() - interval '24 hours');

alter publication supabase_realtime add table public.entregas;
