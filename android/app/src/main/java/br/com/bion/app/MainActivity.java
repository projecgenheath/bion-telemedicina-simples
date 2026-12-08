package br.com.bion.app;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final long JANELA_SAIR_MS = 2000;
    private long ultimoVoltar = 0;
    /** Mesmo domínio de server.url em capacitor.config.ts. */
    private static final String ORIGEM_APP = "https://bion-telemedicina-simples.vercel.app";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin local: permissões (câmera, microfone, notificações) e notificação do toque.
        registerPlugin(BionPermissoesPlugin.class);
        super.onCreate(savedInstanceState);
        abrirUrlDaNotificacao(getIntent());
        CookieManager.getInstance().setAcceptCookie(true);

        // Voltar do Android: volta uma tela; na tela inicial pede toque duplo para sair.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge != null ? bridge.getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                long agora = System.currentTimeMillis();
                if (agora - ultimoVoltar < JANELA_SAIR_MS) {
                    salvarCookies();
                    // Vai para o fundo em vez de destruir a atividade: a sessão continua.
                    moveTaskToBack(true);
                } else {
                    ultimoVoltar = agora;
                    Toast.makeText(MainActivity.this, "Toque de novo para sair", Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        abrirUrlDaNotificacao(intent);
    }

    /** Toque na notificação da consulta: abre a sala (só caminho relativo do próprio app). */
    private void abrirUrlDaNotificacao(Intent intent) {
        if (intent == null) return;
        String caminho = intent.getStringExtra(BionPermissoesPlugin.EXTRA_URL);
        if (caminho == null || !caminho.startsWith("/") || caminho.startsWith("//")) return;
        intent.removeExtra(BionPermissoesPlugin.EXTRA_URL);
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null) webView.post(() -> webView.loadUrl(ORIGEM_APP + caminho));
    }

    @Override
    public void onPause() {
        salvarCookies();
        super.onPause();
    }

    @Override
    public void onStop() {
        salvarCookies();
        super.onStop();
    }

    /** O WebView guarda cookies em memória e só grava no disco de tempos em tempos. */
    private void salvarCookies() {
        CookieManager.getInstance().flush();
    }
}
