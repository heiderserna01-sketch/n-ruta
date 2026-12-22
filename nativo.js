'use strict';
// Puente con la app (Android e iPhone). En el navegador Nativo.app es false y no hace nada.
const Nativo = (() => {
  const cap = window.Capacitor;
  const app = Boolean(cap?.isNativePlatform?.());
  const { Rastreo, TextToSpeech, SystemBars } = (app && cap.Plugins) || {};
  const sinError = (promesa) => promesa?.catch(() => {});

  return {
    app,
    ios: app && cap.getPlatform() === 'ios',
    rastreo: Rastreo,
    // La vista web de Android no trae voz ni mantiene la pantalla encendida.
    hablar: (texto) => sinError(TextToSpeech?.speak({ text: texto, lang: 'es-US', category: 'playback' })),
    callar: () => sinError(TextToSpeech?.stop()),
    pantalla: (encendida) => sinError(Rastreo?.pantalla({ encendida })),
    // Iconos claros u oscuros en la barra de estado, según el tema.
    barras: (oscuro) => sinError(SystemBars?.setStyle({ style: oscuro ? 'DARK' : 'LIGHT' })),
  };
})();
