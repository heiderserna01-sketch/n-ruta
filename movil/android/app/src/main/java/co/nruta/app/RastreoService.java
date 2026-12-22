package co.nruta.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Envía la posición del mensajero durante su turno, aunque la pantalla esté apagada, haya otra
 * app al frente o se cierre N-ruta. No usa su sesión: solo la llave de rastreo. El servidor
 * responde "false" cuando ya no hay turno y entonces el servicio se apaga solo.
 */
public class RastreoService extends Service implements LocationListener {

    static volatile boolean activo;

    private static final int AVISO = 1;
    private static final String CANAL = "turno";
    private static final long CADA_MS = 10_000;

    private final ExecutorService envios = Executors.newSingleThreadExecutor();
    private final AtomicBoolean enviando = new AtomicBoolean();
    private long ultimoIntento;
    private LocationManager gps;
    private PowerManager.WakeLock despierto;

    static SharedPreferences ajustes(Context contexto) {
        return contexto.getSharedPreferences("rastreo", MODE_PRIVATE);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        gps = getSystemService(LocationManager.class);
        despierto = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nruta:envio");
        despierto.setReferenceCounted(false);
        NotificationChannel canal = new NotificationChannel(CANAL, "Turno activo", NotificationManager.IMPORTANCE_LOW);
        getSystemService(NotificationManager.class).createNotificationChannel(canal);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            // Android exige mostrar el aviso antes de cualquier otra cosa.
            ServiceCompat.startForeground(this, AVISO, aviso(),
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
            if (ajustes(this).getString("llave", null) == null) {
                stopSelf();
                return START_NOT_STICKY;
            }
            pedirUbicacion();
        } catch (SecurityException | IllegalStateException e) {
            // Sin permiso, o Android no deja arrancar en segundo plano: se reintenta al abrir la app.
            stopSelf();
            return START_NOT_STICKY;
        }
        activo = true;
        return START_STICKY;
    }

    private Notification aviso() {
        PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.ic_aviso)
            .setContentTitle("N-ruta · turno activo")
            .setContentText("Tu empresa ve tu ubicación hasta que termine el turno.")
            .setContentIntent(abrir)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    private void pedirUbicacion() {
        gps.removeUpdates(this);
        if (Build.VERSION.SDK_INT >= 31 && gps.hasProvider(LocationManager.FUSED_PROVIDER)) {
            LocationRequest pedido = new LocationRequest.Builder(CADA_MS)
                .setQuality(LocationRequest.QUALITY_HIGH_ACCURACY)
                .build();
            gps.requestLocationUpdates(LocationManager.FUSED_PROVIDER, pedido, getMainExecutor(), this);
            return;
        }
        for (String fuente : new String[] { LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER }) {
            if (gps.getAllProviders().contains(fuente)) gps.requestLocationUpdates(fuente, CADA_MS, 0f, this);
        }
    }

    @Override
    public void onLocationChanged(Location lugar) {
        long ahora = SystemClock.elapsedRealtime();
        if (ahora - ultimoIntento < CADA_MS - 2000 || !enviando.compareAndSet(false, true)) return;
        ultimoIntento = ahora;
        despierto.acquire(30_000); // que el celular no se duerma a mitad del envío
        envios.execute(() -> {
            try {
                enviar(lugar.getLatitude(), lugar.getLongitude());
            } finally {
                enviando.set(false);
                if (despierto.isHeld()) despierto.release();
            }
        });
    }

    // Android 8 a 10 exigen estos tres métodos.
    @Override
    public void onProviderEnabled(String fuente) {}

    @Override
    public void onProviderDisabled(String fuente) {}

    @Override
    public void onStatusChanged(String fuente, int estado, Bundle extras) {}

    private void enviar(double lat, double lng) {
        SharedPreferences datos = ajustes(this);
        String llave = datos.getString("llave", null);
        if (llave == null) return;
        HttpURLConnection conexion = null;
        try {
            JSONObject cuerpo = new JSONObject()
                .put("llave", llave)
                .put("lat", lat)
                .put("lng", lng)
                .put("total", datos.getInt("total", 0))
                .put("entregadas", datos.getInt("entregadas", 0));
            conexion = (HttpURLConnection) new URL(datos.getString("url", "") + "/rest/v1/rpc/reportar_posicion").openConnection();
            conexion.setConnectTimeout(10_000);
            conexion.setReadTimeout(10_000);
            conexion.setRequestMethod("POST");
            conexion.setRequestProperty("apikey", datos.getString("apikey", ""));
            conexion.setRequestProperty("Content-Type", "application/json");
            conexion.setDoOutput(true);
            try (OutputStream salida = conexion.getOutputStream()) {
                salida.write(cuerpo.toString().getBytes(StandardCharsets.UTF_8));
            }
            int codigo = conexion.getResponseCode();
            if (codigo != 200) {
                datos.edit().putString("error", "No se pudo enviar la ubicación (error " + codigo + ").").apply();
                return;
            }
            String respuesta;
            try (BufferedReader lector = new BufferedReader(new InputStreamReader(conexion.getInputStream(), StandardCharsets.UTF_8))) {
                respuesta = String.valueOf(lector.readLine()).trim();
            }
            if (respuesta.equals("false")) {
                // Ya no hay turno (o la llave dejó de valer).
                if (llave.equals(datos.getString("llave", null))) {
                    datos.edit().remove("llave").apply();
                    stopSelf();
                }
            } else {
                datos.edit().putLong("ultimoEnvio", System.currentTimeMillis()).remove("error").apply();
            }
        } catch (IOException | JSONException e) {
            Log.w("Rastreo", "No se pudo enviar", e);
            datos.edit().putString("error", "Sin conexión: la ubicación se envía al volver la señal.").apply();
        } finally {
            if (conexion != null) conexion.disconnect();
        }
    }

    @Override
    public void onDestroy() {
        activo = false;
        gps.removeUpdates(this);
        envios.shutdown();
        super.onDestroy();
    }
}
