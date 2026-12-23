-- Entregas pendientes: pedidos que el mensajero no pudo entregar y deja como "Pendiente" con su motivo.
-- Tabla aparte de "entregas" para no alterar ninguna cuenta ni dashboard existente. Solo agrega.
-- El mensajero (y el independiente) ve las suyas; el administrador ve las de su empresa.

create table public.pendientes (
  id bigint generated always as identity primary key,
  clave uuid not null,
  usuario_id uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  empresa_id bigint references public.empresas (id), -- null en el independiente
  direccion text not null check (char_length(direccion) between 1 and 300),
  nota text not null default '' check (char_length(nota) <= 500),
  motivo text not null check (char_length(motivo) between 1 and 300),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  creada_en timestamptz not null default now(),
  ruta_clave uuid,
  unique (usuario_id, clave)
);
create index on public.pendientes (empresa_id, creada_en desc);
create index on public.pendientes (usuario_id, creada_en desc);

alter table public.pendientes enable row level security;
revoke all on public.pendientes from anon, authenticated;
grant select, delete on public.pendientes to authenticated;
grant insert (clave, empresa_id, direccion, nota, motivo, lat, lng, creada_en, ruta_clave) on public.pendientes to authenticated;
grant all on public.pendientes to service_role;

create policy ver_pendientes on public.pendientes for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente'))
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

-- La hora puede venir atrasada (sin señal), pero no del futuro ni de hace más de una semana.
create policy registrar_pendiente on public.pendientes for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente')
    and empresa_id is not distinct from (select privado.mi_empresa())
    and creada_en between now() - interval '7 days' and now() + interval '5 minutes');

-- "Deshacer" solo sirve el mismo día: el histórico no se puede borrar después.
create policy deshacer_pendiente on public.pendientes for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente')
    and creada_en > now() - interval '24 hours');

alter publication supabase_realtime add table public.pendientes;
