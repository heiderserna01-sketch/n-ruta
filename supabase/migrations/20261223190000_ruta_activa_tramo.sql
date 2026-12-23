-- Ruta activa: además de la ruta completa, el tramo que el mensajero sigue ahora hacia su siguiente entrega
-- (la mejor o la alterna que eligió), para que su administrador lo vea en el mapa. Solo agrega una columna.
alter table public.ruta_activa
  add column tramo jsonb check (tramo is null or (case when jsonb_typeof(tramo) = 'array' then pg_column_size(tramo) <= 60000 else false end));
grant insert (tramo), update (tramo) on public.ruta_activa to authenticated;
