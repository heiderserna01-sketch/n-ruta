// Ruta con tráfico para usuarios con sesión. La clave de TomTom es un secreto de la función.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { normalizar, urlRuta, validar } from './tomtom.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const responder = (cuerpo: unknown, status = 200) =>
    Response.json(cuerpo, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return responder({ error: 'No encontrado.' }, 404);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const { data } = await admin.auth.getUser(token);
  if (!data.user) return responder({ error: 'Inicia sesión.' }, 401);
  const { data: yo } = await admin.from('perfiles').select('activo').eq('id', data.user.id).maybeSingle();
  if (!yo?.activo) return responder({ error: 'Tu cuenta no está activa.' }, 403);

  const clave = Deno.env.get('TOMTOM_API_KEY');
  if (!clave) return responder({ pendiente: true });

  const pedido = validar(await req.json().catch(() => null));
  if (!pedido) return responder({ error: 'Datos no válidos.' }, 400);

  try {
    const r = await fetch(urlRuta(pedido, clave), { signal: AbortSignal.timeout(10000) });
    if (!r.ok) {
      console.error('TomTom respondió', r.status);
      return responder({ error: r.status === 429 ? 'Se agotó el cupo de tráfico.' : 'El proveedor de tráfico no respondió.' }, 502);
    }
    return responder(normalizar(await r.json()));
  } catch (e) {
    // Solo el tipo de error: el mensaje puede traer la URL con la clave.
    console.error('Fallo al consultar tráfico:', (e as Error).name);
    return responder({ error: 'El proveedor de tráfico no respondió.' }, 502);
  }
});
