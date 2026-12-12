package com.nbahoops.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

/**
 * Reproductor de canales en vivo (listas M3U del usuario) pensado para IPTV:
 *  - buffer grande para aguantar baches de la red
 *  - reconexión automática e ilimitada si el servidor corta o el stream "termina"
 *  - vigilante: si se queda cargando demasiado, recarga el canal
 *  - mantiene el Wi-Fi despierto mientras reproduce
 *  - alterna entre .ts y .m3u8 en enlaces tipo Xtream si uno falla varias veces
 */
public class PlayerActivity extends Activity {
    private static final long STALL_MS = 15000;      // cargando más de 15 s => recargar
    private static final long MAX_BACKOFF_MS = 8000;

    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private final Handler h = new Handler(Looper.getMainLooper());
    private String originalUrl, url, ua;
    private int fails = 0;
    private boolean forceHls = false;
    private boolean resumed = false;
    private boolean wasPaused = false;

    private final Runnable stallWatch = () -> {
        if (player != null && player.getPlaybackState() == Player.STATE_BUFFERING) {
            showStatus("Señal lenta… recargando el canal");
            reconnect(false);
        }
    };
    private final Runnable hideStatus = () -> { if (status != null) status.setVisibility(View.GONE); };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setControllerShowTimeoutMs(3000);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS);
        root.addView(view, new FrameLayout.LayoutParams(-1, -1));
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(15);
        status.setBackgroundColor(0xCC14213D);
        status.setPadding(28, 14, 28, 14);
        status.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        lp.topMargin = 40;
        root.addView(status, lp);
        setContentView(root);
        hideBars();

        originalUrl = getIntent().getStringExtra("url");
        url = originalUrl;
        ua = getIntent().getStringExtra("ua");
        String title = getIntent().getStringExtra("title");
        if (ua == null || ua.isEmpty()) ua = "VLC/3.0.20 LibVLC/3.0.20";
        if (title != null) Toast.makeText(this, title, Toast.LENGTH_SHORT).show();
        start();
    }

    private void hideBars() {
        view.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private void showStatus(String msg) {
        status.setText(msg);
        status.setVisibility(View.VISIBLE);
        h.removeCallbacks(hideStatus);
        h.postDelayed(hideStatus, 4000);
    }

    private void start() {
        h.removeCallbacks(stallWatch);
        if (player != null) { player.release(); player = null; }

        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent(ua)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(10000)
                .setReadTimeoutMs(15000);
        DefaultMediaSourceFactory msf = new DefaultMediaSourceFactory(this).setDataSourceFactory(http);

        // Buffer más grande que el de fábrica: arranca rápido (2.5 s) pero acumula hasta 60 s
        DefaultLoadControl load = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(20000, 60000, 2500, 6000)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();
        // Si el decodificador de hardware falla (pasa en algunos TV box), usa otro
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this).setEnableDecoderFallback(true);

        player = new ExoPlayer.Builder(this, renderers)
                .setMediaSourceFactory(msf)
                .setLoadControl(load)
                .build();
        player.setWakeMode(C.WAKE_MODE_NETWORK); // no deja que el Wi-Fi se duerma
        view.setPlayer(player);

        MediaItem.Builder b = new MediaItem.Builder().setUri(url);
        String low = url == null ? "" : url.toLowerCase();
        if (low.contains(".m3u8") || forceHls) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        player.setMediaItem(b.build());

        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    if (fails > 0) showStatus("✅ Conectado");
                    fails = 0;
                    h.removeCallbacks(stallWatch);
                } else if (state == Player.STATE_BUFFERING) {
                    h.removeCallbacks(stallWatch);
                    h.postDelayed(stallWatch, STALL_MS);
                } else if (state == Player.STATE_ENDED) {
                    // En vivo no debería "terminar": el servidor cerró la conexión
                    showStatus("Reconectando…");
                    reconnect(false);
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW && player != null) {
                    // Nos quedamos atrás del directo: saltar al momento actual
                    player.seekToDefaultPosition();
                    player.prepare();
                    return;
                }
                reconnect(true);
            }
        });
        player.prepare();
        player.setPlayWhenReady(true);
    }

    private void reconnect(boolean wasError) {
        if (!resumed || isFinishing()) return; // en segundo plano no reconecta; onResume lo hará
        fails++;
        // Cada 3 fallos seguidos, prueba el otro formato (Xtream: .ts <-> .m3u8) o forzar HLS
        if (wasError && fails % 3 == 0) switchVariant();
        long delay = Math.min(MAX_BACKOFF_MS, 700L * (1L << Math.min(fails - 1, 4)));
        showStatus(wasError ? "Se perdió la señal. Reconectando (" + fails + ")…" : "Reconectando…");
        h.removeCallbacksAndMessages(null);
        h.postDelayed(() -> { if (!isFinishing()) start(); }, delay);
    }

    private void switchVariant() {
        String low = url.toLowerCase();
        if (low.matches(".*/live/[^/]+/[^/]+/\\d+\\.ts(\\?.*)?$")) {
            url = url.replaceFirst("(?i)\\.ts(\\?|$)", ".m3u8$1");
            forceHls = true;
        } else if (low.matches(".*/live/[^/]+/[^/]+/\\d+\\.m3u8(\\?.*)?$") && !originalUrl.equals(url)) {
            url = originalUrl; forceHls = false;
        } else if (low.matches(".*/live/[^/]+/[^/]+/\\d+\\.m3u8(\\?.*)?$")) {
            url = url.replaceFirst("(?i)\\.m3u8(\\?|$)", ".ts$1");
            forceHls = false;
        } else {
            forceHls = !forceHls; // enlaces sin extensión: alterna detección automática / HLS
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK && view != null) {
            view.showController();
            if (view.dispatchKeyEvent(event)) return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        hideBars();
        if (player == null) start();
        else {
            int st = player.getPlaybackState();
            if (st == Player.STATE_IDLE || st == Player.STATE_ENDED) start();
            else { if (wasPaused) player.seekToDefaultPosition(); player.setPlayWhenReady(true); }
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        resumed = false;
        wasPaused = true;
        h.removeCallbacksAndMessages(null);
        if (player != null) player.setPlayWhenReady(false);
    }

    @Override
    protected void onStop() {
        super.onStop();
        // libera la conexión: muchos IPTV solo permiten 1 conexión a la vez
        h.removeCallbacksAndMessages(null);
        if (player != null) { player.release(); player = null; }
    }

    @Override
    protected void onDestroy() {
        h.removeCallbacksAndMessages(null);
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }
}
