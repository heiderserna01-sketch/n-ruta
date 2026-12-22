-- N-ruta: tablas, reglas de acceso (RLS) y tiempo real.
create schema if not exists privado;

create table public.empresas (
  id bigint generated always as identity primary key,
  nombre text not null check (char_length(nombre) between 1 and 100),
  tipo text not null check (tipo in ('mensajeria', 'tienda')),
  ciudad text not null check (char_length(ciudad) between 1 and 100)
);

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 100),
  correo text not null,
  telefono text not null check (char_length(telefono) between 1 and 30),
  ciudad text not null check (char_length(ciudad) between 1 and 100),
  vehiculo text not null default '' check (vehiculo in ('', 'Moto', 'Carro', 'Bicicleta')),
  rol text not null check (rol in ('admin', 'mensajero', 'independiente')),
  empresa_id bigint references public.empresas (id),
  zona text not null default '' check (zona in ('', 'Norte', 'Sur', 'Oriente', 'Occidente')),
  activo boolean not null default true,
  check ((rol = 'independiente') = (empresa_id is null))
);
create index on public.perfiles (empresa_id);

-- Solo la última posición de cada mensajero: no se guarda historial de recorridos.
create table public.posiciones (
  usuario_id uuid primary key references public.perfiles (id) on delete cascade,
  empresa_id bigint not null references public.empresas (id),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  total int not null default 0 check (total between 0 and 500),
  entregadas int not null default 0 check (entregadas between 0 and 500),
  actualizado timestamptz not null default now()
);
create index on public.posiciones (empresa_id);

create table public.ofertas (
  id bigint generated always as identity primary key,
  empresa_id bigint not null references public.empresas (id),
  titulo text not null check (char_length(titulo) between 1 and 100),
  descripcion text not null check (char_length(descripcion) between 1 and 1000),
  zona text not null default '' check (zona in ('', 'Norte', 'Sur', 'Oriente', 'Occidente')),
  fecha date not null,
  pago text not null check (char_length(pago) between 1 and 100),
  cupos int not null check (cupos between 1 and 100),
  estado text not null default 'abierta' check (estado in ('abierta', 'completa', 'cerrada'))
);
create index on public.ofertas (empresa_id);

create table public.postulaciones (
  id bigint generated always as identity primary key,
  oferta_id bigint not null references public.ofertas (id),
  usuario_id uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  mensaje text not null default '' check (char_length(mensaje) <= 500),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aceptada', 'rechazada', 'retirada')),
  unique (oferta_id, usuario_id)
);
create index on public.postulaciones (usuario_id);

-- Funciones de apoyo (fuera del esquema expuesto). Un usuario desactivado no tiene rol.
create function privado.mi_rol() returns text language sql stable security definer set search_path = '' as
$$ select rol from public.perfiles where id = (select auth.uid()) and activo $$;

create function privado.mi_empresa() returns bigint language sql stable security definer set search_path = '' as
$$ select empresa_id from public.perfiles where id = (select auth.uid()) and activo $$;

alter table public.empresas enable row level security;
alter table public.perfiles enable row level security;
alter table public.posiciones enable row level security;
alter table public.ofertas enable row level security;
alter table public.postulaciones enable row level security;

revoke all on public.empresas, public.perfiles, public.posiciones, public.ofertas, public.postulaciones from anon, authenticated;
grant select on public.empresas, public.perfiles, public.posiciones, public.ofertas, public.postulaciones to authenticated;
grant insert, update, delete on public.posiciones to authenticated;
grant insert (empresa_id, titulo, descripcion, zona, fecha, pago, cupos) on public.ofertas to authenticated;
grant update (estado) on public.ofertas to authenticated;
grant insert (oferta_id, mensaje) on public.postulaciones to authenticated;
grant update (estado) on public.postulaciones to authenticated;
grant all on public.empresas, public.perfiles, public.posiciones, public.ofertas, public.postulaciones to service_role;

create policy ver_mi_empresa on public.empresas for select to authenticated
  using (id = (select privado.mi_empresa()));

create policy ver_perfiles on public.perfiles for select to authenticated
  using (id = (select auth.uid())
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

create policy ver_posiciones on public.posiciones for select to authenticated
  using (usuario_id = (select auth.uid())
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));
create policy crear_mi_posicion on public.posiciones for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
create policy mover_mi_posicion on public.posiciones for update to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
create policy borrar_mi_posicion on public.posiciones for delete to authenticated
  using (usuario_id = (select auth.uid()));

create policy ver_mis_ofertas on public.ofertas for select to authenticated
  using ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa()));
create policy publicar_oferta on public.ofertas for insert to authenticated
  with check ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa()));
create policy cerrar_oferta on public.ofertas for update to authenticated
  using ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa()))
  with check (estado = 'cerrada' and empresa_id = (select privado.mi_empresa()));

create function privado.oferta_es_mia(o bigint) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.ofertas where id = o and empresa_id = privado.mi_empresa() and privado.mi_rol() = 'admin') $$;

create function privado.oferta_abierta(o bigint) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.ofertas where id = o and estado = 'abierta') $$;

create policy ver_postulaciones on public.postulaciones for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'independiente')
    or privado.oferta_es_mia(oferta_id));
create policy postularme on public.postulaciones for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'independiente'
    and privado.oferta_abierta(oferta_id));
create policy responder on public.postulaciones for update to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'independiente')
    or privado.oferta_es_mia(oferta_id))
  with check ((usuario_id = (select auth.uid()) and estado = 'retirada')
    or (privado.oferta_es_mia(oferta_id) and estado in ('aceptada', 'rechazada')));

-- Solo se responden postulaciones pendientes, sin pasar los cupos.
create function privado.validar_respuesta() returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.ofertas;
begin
  if old.estado <> 'pendiente' then
    raise exception 'Esta postulación ya fue respondida.';
  end if;
  if new.estado = 'aceptada' then
    select * into o from public.ofertas where id = new.oferta_id for update;
    if o.estado <> 'abierta' then
      raise exception 'La oferta ya no está abierta.';
    end if;
    if (select count(*) from public.postulaciones where oferta_id = o.id and estado = 'aceptada') + 1 >= o.cupos then
      update public.ofertas set estado = 'completa' where id = o.id;
    end if;
  end if;
  return new;
end $$;
create trigger validar_respuesta before update on public.postulaciones
  for each row execute function privado.validar_respuesta();

-- Contratos con los datos de contacto visibles solo cuando hay acuerdo.
create function privado.contratos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rol text := privado.mi_rol();
begin
  if rol = 'admin' then
    return coalesce((
      select jsonb_agg(to_jsonb(o) || jsonb_build_object('postulaciones', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'mensaje', p.mensaje, 'estado', p.estado,
          'nombre', u.nombre, 'ciudad', u.ciudad, 'vehiculo', u.vehiculo,
          'telefono', case when p.estado = 'aceptada' then u.telefono end,
          'correo', case when p.estado = 'aceptada' then u.correo end) order by p.id)
        from public.postulaciones p join public.perfiles u on u.id = p.usuario_id
        where p.oferta_id = o.id and p.estado <> 'retirada'), '[]'::jsonb)) order by o.id desc)
      from public.ofertas o where o.empresa_id = privado.mi_empresa()), '[]'::jsonb);
  elsif rol = 'independiente' then
    return coalesce((
      select jsonb_agg(to_jsonb(o) || jsonb_build_object(
        'empresa', e.nombre, 'tipo_empresa', e.tipo, 'ciudad', e.ciudad,
        'postulacion_id', p.id, 'mi_estado', p.estado,
        'contacto', case when p.estado = 'aceptada' then a.nombre end,
        'telefono', case when p.estado = 'aceptada' then a.telefono end,
        'correo', case when p.estado = 'aceptada' then a.correo end) order by o.id desc)
      from public.ofertas o
      join public.empresas e on e.id = o.empresa_id
      join public.perfiles a on a.empresa_id = e.id and a.rol = 'admin'
      left join public.postulaciones p on p.oferta_id = o.id and p.usuario_id = (select auth.uid())
      where o.estado = 'abierta' or p.id is not null), '[]'::jsonb);
  end if;
  raise exception 'No tienes permiso.';
end $$;

create function public.contratos() returns jsonb language sql stable security invoker set search_path = '' as
$$ select privado.contratos() $$;

revoke all on all functions in schema privado from public;
revoke all on function public.contratos() from public, anon;
grant usage on schema privado to authenticated;
grant execute on function privado.mi_rol(), privado.mi_empresa(), privado.oferta_es_mia(bigint),
  privado.oferta_abierta(bigint), privado.contratos(), public.contratos() to authenticated;

alter publication supabase_realtime add table public.posiciones;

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
