-- Ruta activa del mensajero: su punto de partida, sus paradas y el trazado, para que el administrador
-- de su empresa la vea en el mapa en tiempo real. Una sola fila por mensajero; se borra al terminar.
-- Solo agrega una tabla: no toca ninguna cuenta ni dato existente.

create table public.ruta_activa (
  usuario_id uuid primary key default auth.uid() references public.perfiles (id) on delete cascade,
  empresa_id bigint not null references public.empresas (id),
  inicio jsonb not null,                                            -- { lat, lng, texto }
  paradas jsonb not null check (case when jsonb_typeof(paradas) = 'array' then jsonb_array_length(paradas) <= 60 else false end),
  geometria jsonb check (geometria is null or (case when jsonb_typeof(geometria) = 'array' then pg_column_size(geometria) <= 60000 else false end)),
  actualizada timestamptz not null default now()
);
create index on public.ruta_activa (empresa_id);

alter table public.ruta_activa enable row level security;
revoke all on public.ruta_activa from anon, authenticated;
grant select, delete on public.ruta_activa to authenticated;
grant insert (empresa_id, inicio, paradas, geometria, actualizada) on public.ruta_activa to authenticated;
grant update (empresa_id, inicio, paradas, geometria, actualizada) on public.ruta_activa to authenticated;
grant all on public.ruta_activa to service_role;

-- El mensajero ve la suya; el administrador, las de su empresa.
create policy ver_ruta_activa on public.ruta_activa for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero')
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

-- Solo el mensajero publica la suya, con la empresa de su perfil.
create policy publicar_ruta_activa on public.ruta_activa for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
create policy actualizar_ruta_activa on public.ruta_activa for update to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero')
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
create policy cerrar_ruta_activa on public.ruta_activa for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero');

alter publication supabase_realtime add table public.ruta_activa;
