-- Deshace 20261222210000_superadmin.sql. Borra los permisos de super admin (no toca ninguna cuenta).
drop function public.todas_las_cuentas();
drop function privado.todas_las_cuentas();
drop function privado.es_superadmin();
drop table public.superadmins;
