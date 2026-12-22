-- Progreso del independiente: sus entregas y rutas quedan guardadas para su dashboard (solo las ve él).
-- Solo agrega y relaja una restricción: las filas existentes no cambian.

alter table public.entregas alter column empresa_id drop not null; -- el independiente no tiene empresa
alter table public.entregas add column ruta_clave uuid;            -- ruta a la que pertenece (efectividad)
grant insert (ruta_clave) on public.entregas to authenticated;
create index on public.entregas (usuario_id, entregada_en desc);

-- Un mensajero siempre guarda la empresa de su perfil; un independiente, ninguna.
drop policy ver_entregas on public.entregas;
create policy ver_entregas on public.entregas for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente'))
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

drop policy registrar_entrega on public.entregas;
create policy registrar_entrega on public.entregas for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente')
    and empresa_id is not distinct from (select privado.mi_empresa())
    and entregada_en between now() - interval '7 days' and now() + interval '5 minutes');

drop policy deshacer_entrega on public.entregas;
create policy deshacer_entrega on public.entregas for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) in ('mensajero', 'independiente')
    and entregada_en > now() - interval '24 hours');

-- Cada ruta que arma el independiente: sirve para medir cuántas paradas planeadas se cumplieron.
create table public.rutas (
  id bigint generated always as identity primary key,
  clave uuid not null,
  usuario_id uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  creada_en timestamptz not null default now(),
  paradas int not null check (paradas between 1 and 500),
  metros int not null default 0 check (metros between 0 and 5000000),
  segundos int check (segundos between 0 and 864000),
  unique (usuario_id, clave)
);
create index on public.rutas (usuario_id, creada_en desc);

alter table public.rutas enable row level security;
revoke all on public.rutas from anon, authenticated;
grant select on public.rutas to authenticated;
grant insert (clave, creada_en, paradas, metros, segundos) on public.rutas to authenticated;
grant all on public.rutas to service_role;

create policy ver_rutas on public.rutas for select to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'independiente');

create policy registrar_ruta on public.rutas for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'independiente'
    and creada_en between now() - interval '7 days' and now() + interval '5 minutes');
