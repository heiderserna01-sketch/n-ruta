package co.nruta.app;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.WindowManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Lo que la web puede pedirle a Android: enviar la ubicación del turno y mantener la pantalla encendida. */
@CapacitorPlugin(
    name = "Rastreo",
    permissions = {
        @Permission(alias = "ubicacion", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "avisos", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class RastreoPlugin extends Plugin {

    @PluginMethod
    public void iniciar(PluginCall call) {
        if (getPermissionState("ubicacion") == PermissionState.GRANTED) {
            arrancar(call);
        } else {
            requestPermissionForAliases(new String[] { "ubicacion", "avisos" }, call, "conPermisos");
        }
    }

    @PermissionCallback
    private void conPermisos(PluginCall call) {
        if (getPermissionState("ubicacion") == PermissionState.GRANTED) {
            arrancar(call);
        } else {
            call.reject("Permiso de ubicación denegado.");
        }
    }

    private void arrancar(PluginCall call) {
        String url = call.getString("url");
        String apikey = call.getString("apikey");
        String llave = call.getString("llave");
        if (url == null || apikey == null || llave == null) {
            call.reject("Faltan datos.");
            return;
        }
        ajustes().edit()
            .putString("url", url)
            .putString("apikey", apikey)
            .putString("llave", llave)
            .putInt("total", call.getInt("total", 0))
            .putInt("entregadas", call.getInt("entregadas", 0))
            .remove("ultimoEnvio")
            .remove("error")
            .apply();
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), RastreoService.class));
            call.resolve();
        } catch (IllegalStateException | SecurityException e) {
            call.reject("No se pudo iniciar el envío de ubicación.");
        }
    }

    @PluginMethod
    public void actualizar(PluginCall call) {
        ajustes().edit()
            .putInt("total", call.getInt("total", 0))
            .putInt("entregadas", call.getInt("entregadas", 0))
            .apply();
        call.resolve();
    }

    @PluginMethod
    public void detener(PluginCall call) {
        ajustes().edit().clear().apply();
        getContext().stopService(new Intent(getContext(), RastreoService.class));
        call.resolve();
    }

    @PluginMethod
    public void estado(PluginCall call) {
        JSObject estado = new JSObject();
        estado.put("activo", RastreoService.activo);
        estado.put("ultimoEnvio", ajustes().getLong("ultimoEnvio", 0));
        estado.put("error", ajustes().getString("error", null));
        call.resolve(estado);
    }

    @PluginMethod
    public void pantalla(PluginCall call) {
        boolean encendida = Boolean.TRUE.equals(call.getBoolean("encendida", false));
        getActivity().runOnUiThread(() -> {
            if (encendida) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    private SharedPreferences ajustes() {
        return RastreoService.ajustes(getContext());
    }
}
