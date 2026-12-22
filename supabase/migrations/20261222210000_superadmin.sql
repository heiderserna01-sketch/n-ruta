-- Super admin: ve (sin modificar) todas las cuentas de la plataforma: empresas con su equipo e independientes.
-- El permiso es una fila en public.superadmins y solo se otorga desde la base (ver docs/DESPLIEGUE.md): ninguna
-- cuenta puede darselo. No cambia el rol de la cuenta: sigue siendo admin, mensajero o independiente.
-- Solo agrega: no modifica tablas ni filas existentes.

create table public.superadmins (
  usuario_id uuid primary key references public.perfiles (id) on delete cascade
);
alter table public.superadmins enable row level security;
revoke all on public.superadmins from anon, authenticated;
grant select on public.superadmins to authenticated; -- para saber si uno mismo lo es
grant all on public.superadmins to service_role;
create policy ver_mi_permiso on public.superadmins for select to authenticated
  using (usuario_id = (select auth.uid()));

create function privado.es_superadmin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.superadmins s join public.perfiles p on p.id = s.usuario_id
  where s.usuario_id = (select auth.uid()) and p.activo) $$;

-- Solo cifras de actividad: no devuelve ubicaciones ni direcciones de entrega.
create function privado.todas_las_cuentas() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not privado.es_superadmin() then
    raise exception 'No tienes permiso.';
  end if;
  with act as (
    select usuario_id, count(*) as total, count(*) filter (where entregada_en > now() - interval '7 days') as semana,
      max(entregada_en) as ultima
    from public.entregas group by usuario_id
  ), p as (
    select pf.empresa_id, pf.rol, pf.nombre, jsonb_build_object(
      'id', pf.id, 'nombre', pf.nombre, 'correo', pf.correo, 'telefono', pf.telefono, 'ciudad', pf.ciudad,
      'rol', pf.rol, 'zona', pf.zona, 'vehiculo', pf.vehiculo, 'activo', pf.activo,
      'entregas', coalesce(a.total, 0), 'semana', coalesce(a.semana, 0), 'ultima', a.ultima,
      'superadmin', exists (select 1 from public.superadmins s where s.usuario_id = pf.id)) as j
    from public.perfiles pf left join act a on a.usuario_id = pf.id
  )
  select jsonb_build_object(
    'empresas', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('equipo', coalesce(
        (select jsonb_agg(p.j order by (p.rol = 'admin') desc, p.nombre) from p where p.empresa_id = e.id), '[]'::jsonb))
        order by e.nombre) from public.empresas e), '[]'::jsonb),
    'independientes', coalesce((select jsonb_agg(p.j order by p.nombre) from p where p.rol = 'independiente'), '[]'::jsonb),
    'generado', now()
  ) into r;
  return r;
end $$;

create function public.todas_las_cuentas() returns jsonb language sql stable security invoker set search_path = '' as
$$ select privado.todas_las_cuentas() $$;

revoke all on function privado.es_superadmin(), privado.todas_las_cuentas(), public.todas_las_cuentas() from public, anon;
grant execute on function privado.es_superadmin(), privado.todas_las_cuentas(), public.todas_las_cuentas() to authenticated;
