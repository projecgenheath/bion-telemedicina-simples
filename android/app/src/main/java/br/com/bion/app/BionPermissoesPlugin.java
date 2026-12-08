package br.com.bion.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

/**
 * Permissões do aparelho para a página remota (src/lib/permissoes-app.ts):
 * câmera, microfone e notificações (Android 13+ exige POST_NOTIFICATIONS em
 * tempo de execução). A WebView não tem Web Push nem a API Notification, então
 * o toque da consulta com o app em segundo plano vira notificação local daqui.
 *
 * Métodos: estado(), pedir({ permissions: ["camera","microphone","notifications"] }),
 * abrirAjustes(), notificar({ id, titulo, corpo, url }).
 * Respostas: "granted" | "denied" | "prompt" | "prompt-with-rationale".
 */
@CapacitorPlugin(
    name = "BionPermissoes",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO, Manifest.permission.MODIFY_AUDIO_SETTINGS }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class BionPermissoesPlugin extends Plugin {
    static final String CANAL_CONSULTA = "bion_consulta";
    static final String EXTRA_URL = "bion_url";

    @PluginMethod
    public void estado(PluginCall call) {
        call.resolve(montarEstado());
    }

    @PluginMethod
    public void pedir(PluginCall call) {
        JSArray pedidas = call.getArray("permissions", new JSArray());
        List<String> aliases = new ArrayList<>();
        try {
            for (Object o : pedidas.toList()) {
                String a = String.valueOf(o);
                if (!a.equals("camera") && !a.equals("microphone") && !a.equals("notifications")) continue;
                // Antes do Android 13 a notificação não é permissão de tempo de execução.
                if (a.equals("notifications") && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) continue;
                if (getPermissionState(a) != PermissionState.GRANTED) aliases.add(a);
            }
        } catch (Exception e) {
            call.reject("Lista de permissões inválida.");
            return;
        }
        if (aliases.isEmpty()) {
            call.resolve(montarEstado());
            return;
        }
        requestPermissionForAliases(aliases.toArray(new String[0]), call, "aposPedir");
    }

    @PermissionCallback
    private void aposPedir(PluginCall call) {
        call.resolve(montarEstado());
    }

    @PluginMethod
    public void abrirAjustes(PluginCall call) {
        Context ctx = getContext();
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void notificar(PluginCall call) {
        Context ctx = getContext();
        if (!notificacoesLiberadas()) {
            call.reject("Notificações não liberadas.");
            return;
        }
        criarCanal(ctx);
        String titulo = call.getString("titulo", "BION");
        String corpo = call.getString("corpo", "");
        String url = call.getString("url", "");
        int id = call.getInt("id", 1);

        Intent abrir = new Intent(ctx, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        // Só caminho relativo do próprio app (sem abrir site de fora pela notificação).
        if (url != null && url.startsWith("/") && !url.startsWith("//")) abrir.putExtra(EXTRA_URL, url);
        PendingIntent pi = PendingIntent.getActivity(ctx, id, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CANAL_CONSULTA)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(titulo)
            .setContentText(corpo)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(ctx).notify(id, b.build());
            call.resolve();
        } catch (SecurityException e) {
            call.reject("Sem permissão de notificação.");
        }
    }

    private boolean notificacoesLiberadas() {
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) return false;
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") == PermissionState.GRANTED;
    }

    private JSObject montarEstado() {
        JSObject r = new JSObject();
        r.put("camera", texto(getPermissionState("camera")));
        r.put("microphone", texto(getPermissionState("microphone")));
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            r.put("notifications", NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied");
        } else {
            PermissionState s = getPermissionState("notifications");
            // Permissão dada mas notificações desligadas nos ajustes = bloqueado.
            if (s == PermissionState.GRANTED && !NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
                r.put("notifications", "denied");
            } else {
                r.put("notifications", texto(s));
            }
        }
        return r;
    }

    private static String texto(PermissionState s) {
        if (s == null) return "prompt";
        return s.toString();
    }

    static void criarCanal(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CANAL_CONSULTA) != null) return;
        NotificationChannel canal = new NotificationChannel(CANAL_CONSULTA, "Consultas", NotificationManager.IMPORTANCE_HIGH);
        canal.setDescription("Aviso de que a consulta vai começar.");
        nm.createNotificationChannel(canal);
    }
}
