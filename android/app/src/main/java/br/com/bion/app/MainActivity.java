package br.com.bion.app;

import android.content.Intent;
import android.net.Uri;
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
    /** Volta do login com Google: br.com.bion.app://auth/callback?code=... */
    private static final String ESQUEMA_RETORNO = "br.com.bion.app";
    /** O site só mostra "Continuar com Google" no app que tem esta marca no user agent. */
    private static final String MARCA_OAUTH = "BionApp/oauth1";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin local: permissões (câmera, microfone, notificações) e notificação do toque.
        registerPlugin(BionPermissoesPlugin.class);
        super.onCreate(savedInstanceState);
        marcarUserAgent();
        abrirUrlDaNotificacao(getIntent());
        abrirRetornoDoLogin(getIntent());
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
        abrirRetornoDoLogin(intent);
    }

    private void marcarUserAgent() {
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView == null) return;
        String ua = webView.getSettings().getUserAgentString();
        if (ua != null && !ua.contains(MARCA_OAUTH)) webView.getSettings().setUserAgentString(ua + " " + MARCA_OAUTH);
    }

    /**
     * Login com Google: o navegador devolve br.com.bion.app://auth/callback?code=...
     * e o app abre /auth/callback no WebView, onde está o cookie do PKCE
     * (code_verifier). Só repassa a query; o caminho é fixo.
     */
    private void abrirRetornoDoLogin(Intent intent) {
        if (intent == null) return;
        Uri dados = intent.getData();
        if (dados == null || !ESQUEMA_RETORNO.equals(dados.getScheme()) || !"auth".equals(dados.getHost())) return;
        if (!"/callback".equals(dados.getPath())) return;
        String query = dados.getEncodedQuery();
        intent.setData(null);
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView == null) return;
        String destino = ORIGEM_APP + "/auth/callback" + (query != null ? "?" + query : "");
        webView.post(() -> webView.loadUrl(destino));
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
