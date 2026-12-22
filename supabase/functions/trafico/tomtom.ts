// Traducción entre N-ruta y TomTom Routing API. Sin red ni secretos, para poder probarla en Node.
// TomTom no permite usar estos datos para guiado giro a giro: solo para la vista previa.

const MODOS: Record<string, string> = { 'two-wheeler': 'motorcycle', driving: 'car' };

type Punto = { lat: number; lng: number };

const valido = (p: Punto) =>
  Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

export function validar(d: { puntos?: Punto[]; vehiculo?: string } | null) {
  const modo = MODOS[d?.vehiculo ?? ''];
  const puntos = d?.puntos;
  // 80 paradas más la salida y el regreso.
  if (!modo || !Array.isArray(puntos) || puntos.length < 2 || puntos.length > 82 || !puntos.every(valido)) return null;
  return { puntos, modo };
}

export function urlRuta({ puntos, modo }: { puntos: Punto[]; modo: string }, clave: string) {
  const recorrido = puntos.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(':');
  const q = new URLSearchParams({ key: clave, traffic: 'true', sectionType: 'traffic', travelMode: modo });
  return `https://api.tomtom.com/routing/1/calculateRoute/${recorrido}/json?${q}`;
}

// deno-lint-ignore no-explicit-any
export function normalizar(d: any) {
  const r = d.routes[0];
  return {
    metros: r.summary.lengthInMeters,
    segundos: r.summary.travelTimeInSeconds,
    demora: r.summary.trafficDelayInSeconds,
    // Los índices de los tramos cuentan sobre los puntos de todos los trayectos, en orden.
    linea: r.legs.flatMap((l: any) => l.points.map((p: any) => [p.latitude, p.longitude])),
    tramos: (r.sections ?? [])
      .filter((s: any) => s.sectionType === 'TRAFFIC')
      .map((s: any) => ({ desde: s.startPointIndex, hasta: s.endPointIndex, magnitud: s.magnitudeOfDelay ?? 0 })),
  };
}
