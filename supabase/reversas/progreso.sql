-- Deshace 20261222190000_progreso_independiente.sql. BORRA las rutas guardadas y las entregas de independientes.
drop table public.rutas;
delete from public.entregas where empresa_id is null;
drop policy ver_entregas on public.entregas;
drop policy registrar_entrega on public.entregas;
drop policy deshacer_entrega on public.entregas;
drop index public.entregas_usuario_id_entregada_en_idx;
alter table public.entregas drop column ruta_clave;
alter table public.entregas alter column empresa_id set not null;
create policy ver_entregas on public.entregas for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero')
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));
create policy registrar_entrega on public.entregas for insert to authenticated
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa())
    and entregada_en between now() - interval '7 days' and now() + interval '5 minutes');
create policy deshacer_entrega on public.entregas for delete to authenticated
  using (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and entregada_en > now() - interval '24 hours');
