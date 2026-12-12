package com.nbahoops.app;

import android.app.Activity;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Toast;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

/** Reproductor a pantalla completa para canales de las listas M3U del usuario. */
public class PlayerActivity extends Activity {
    private ExoPlayer player;
    private PlayerView view;
    private String url, ua;
    private int attempt = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setControllerShowTimeoutMs(3000);
        setContentView(view);
        hideBars();
        url = getIntent().getStringExtra("url");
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

    private void start() {
        if (player != null) { player.release(); player = null; }
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent(ua)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(20000);
        DefaultMediaSourceFactory msf = new DefaultMediaSourceFactory(this).setDataSourceFactory(http);
        player = new ExoPlayer.Builder(this).setMediaSourceFactory(msf).build();
        view.setPlayer(player);
        MediaItem.Builder b = new MediaItem.Builder().setUri(url);
        String low = url == null ? "" : url.toLowerCase();
        // 1er intento: deja que ExoPlayer detecte; si falla, forzamos HLS
        if (low.contains(".m3u8") || attempt == 1) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        player.setMediaItem(b.build());
        player.addListener(new Player.Listener() {
            @Override
            public void onPlayerError(PlaybackException error) {
                if (attempt == 0) { attempt = 1; start(); return; }
                Toast.makeText(PlayerActivity.this, "No se pudo reproducir este canal: " + error.getErrorCodeName(), Toast.LENGTH_LONG).show();
            }
        });
        player.prepare();
        player.setPlayWhenReady(true);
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
    protected void onResume() { super.onResume(); hideBars(); if (player != null) player.setPlayWhenReady(true); }

    @Override
    protected void onPause() { super.onPause(); if (player != null) player.setPlayWhenReady(false); }

    @Override
    protected void onDestroy() {
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }
}
