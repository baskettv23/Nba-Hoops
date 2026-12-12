package com.nbahoops.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.database.Cursor;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import java.io.File;
import java.io.FileOutputStream;
import android.util.Base64;
import android.content.SharedPreferences;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(6);
    private final Handler main = new Handler(Looper.getMainLooper());

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#F6F3EC"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        web.addJavascriptInterface(new Bridge(), "HoopsNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
                return true;
            }
        });
        String route = getIntent() != null ? getIntent().getStringExtra("route") : null;
        web.loadUrl("file:///android_asset/index.html" + (route != null ? "#" + route : ""));
        web.requestFocus(View.FOCUS_DOWN);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String route = intent != null ? intent.getStringExtra("route") : null;
        if (route != null && web != null) web.evaluateJavascript("location.hash=" + JSONObject.quote("#" + route) + ";", null);
    }

    private void deliverRaw(final String id, final boolean ok, final String body) {
        final String js = "window.__hoopsResolveRaw(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(body) + ");";
        main.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    private void askNotifPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 42);
        }
    }

    private long dlId = -1;
    private String pendingInstallUrl = null;

    private void dlState(String state, int pct) {
        final String js = "window.__hoopsDl && window.__hoopsDl(" + JSONObject.quote(state) + "," + pct + ");";
        if (web != null) web.evaluateJavascript(js, null);
    }

    private void startUpdate(String url) {
        // Android 8+: permiso para instalar apps desconocidas
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            pendingInstallUrl = url;
            dlState("permiso", 0);
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                try { startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS)); } catch (Exception ignored) {}
            }
            return;
        }
        try {
            File f = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "NBA-Hoops-update.apk");
            if (f.exists()) f.delete();
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle("NBA Hoops");
            r.setDescription("Descargando actualización…");
            r.setMimeType("application/vnd.android.package-archive");
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
            r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "NBA-Hoops-update.apk");
            dlId = dm.enqueue(r);
            dlState("descargando", 0);
            main.postDelayed(this::pollDownload, 500);
        } catch (Exception e) {
            dlState("error:" + e.getMessage(), 0);
        }
    }

    private void pollDownload() {
        if (dlId < 0) return;
        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor c = dm.query(new DownloadManager.Query().setFilterById(dlId));
        if (c == null || !c.moveToFirst()) { if (c != null) c.close(); dlState("error:descarga cancelada", 0); dlId = -1; return; }
        int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
        long done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
        long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
        c.close();
        if (status == DownloadManager.STATUS_SUCCESSFUL) {
            dlState("instalando", 100);
            Uri uri = dm.getUriForDownloadedFile(dlId);
            dlId = -1;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                dlState("error:" + e.getMessage(), 0);
            }
        } else if (status == DownloadManager.STATUS_FAILED) {
            dlId = -1;
            dlState("error:no se pudo descargar", 0);
        } else {
            dlState("descargando", total > 0 ? (int) (done * 100 / total) : 0);
            main.postDelayed(this::pollDownload, 500);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pendingInstallUrl != null && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) {
            String u = pendingInstallUrl;
            pendingInstallUrl = null;
            startUpdate(u);
        }
    }

    private void deliver(final String id, final boolean ok, final String body) {
        final String js = "window.__hoopsResolve(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(body) + ");";
        main.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    private class Bridge {
        @JavascriptInterface
        public void fetch(final String id, final String url) {
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(20000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36");
                    c.setRequestProperty("Accept", "application/json");
                    int code = c.getResponseCode();
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    if (in != null) {
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        in.close();
                    }
                    String body = out.toString("UTF-8");
                    deliver(id, code < 400, code < 400 ? body : ("HTTP " + code));
                } catch (Exception e) {
                    deliver(id, false, String.valueOf(e.getMessage()));
                } finally {
                    if (c != null) c.disconnect();
                }
            });
        }

        @JavascriptInterface
        public void play(final String url, final String title, final String ua) {
            main.post(() -> {
                Intent i = new Intent(MainActivity.this, PlayerActivity.class);
                i.putExtra("url", url); i.putExtra("title", title); i.putExtra("ua", ua);
                startActivity(i);
            });
        }

        /** Descarga una lista M3U y devuelve solo los canales que cumplen el filtro (para no pasar listas gigantes a la web). */
        @JavascriptInterface
        public void fetchM3U(final String id, final String url, final String regex, final String ua, final String excludeGroup) {
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    java.util.regex.Pattern pat = java.util.regex.Pattern.compile(regex, java.util.regex.Pattern.CASE_INSENSITIVE);
                    java.util.regex.Pattern exG = java.util.regex.Pattern.compile(excludeGroup == null || excludeGroup.isEmpty() ? "$^" : excludeGroup, java.util.regex.Pattern.CASE_INSENSITIVE);
                    java.util.regex.Pattern exName = java.util.regex.Pattern.compile("\\bS\\d{1,2}\\s?E\\d{1,3}\\b", java.util.regex.Pattern.CASE_INSENSITIVE);
                    java.util.regex.Pattern exUrl = java.util.regex.Pattern.compile("/(movie|movies|series|vod)/|\\.(mp4|mkv|avi|mov)(\\?|$)", java.util.regex.Pattern.CASE_INSENSITIVE);
                    java.util.regex.Pattern attr = java.util.regex.Pattern.compile("([a-zA-Z-]+)=\"([^\"]*)\"");
                    String cur = url; int redirects = 0;
                    while (true) {
                        c = (HttpURLConnection) new URL(cur).openConnection();
                        c.setInstanceFollowRedirects(true);
                        c.setConnectTimeout(20000); c.setReadTimeout(60000);
                        c.setRequestProperty("User-Agent", ua == null || ua.isEmpty() ? "VLC/3.0.20 LibVLC/3.0.20" : ua);
                        int code = c.getResponseCode();
                        if ((code == 301 || code == 302 || code == 303 || code == 307 || code == 308) && redirects++ < 5) {
                            cur = new URL(new URL(cur), c.getHeaderField("Location")).toString(); c.disconnect(); continue;
                        }
                        if (code >= 400) throw new Exception("HTTP " + code);
                        break;
                    }
                    java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(c.getInputStream(), "UTF-8"));
                    org.json.JSONArray out = new org.json.JSONArray();
                    String line, inf = null; int total = 0;
                    while ((line = br.readLine()) != null) {
                        line = line.trim();
                        if (line.startsWith("#EXTINF")) { inf = line; continue; }
                        if (line.isEmpty() || line.startsWith("#")) continue;
                        if (inf == null) continue;
                        total++;
                        int comma = inf.lastIndexOf(',');
                        String name = comma >= 0 ? inf.substring(comma + 1).trim() : "";
                        String group = "", logo = "";
                        java.util.regex.Matcher m = attr.matcher(comma >= 0 ? inf.substring(0, comma) : inf);
                        while (m.find()) {
                            if (m.group(1).equalsIgnoreCase("group-title")) group = m.group(2);
                            else if (m.group(1).equalsIgnoreCase("tvg-logo")) logo = m.group(2);
                        }
                        boolean vod = exG.matcher(group).find() || exName.matcher(name).find() || exUrl.matcher(line).find();
                        if (!vod && pat.matcher(name + " | " + group).find() && out.length() < 4000) {
                            JSONObject o = new JSONObject();
                            o.put("n", name); o.put("g", group); o.put("l", logo); o.put("u", line);
                            out.put(o);
                        }
                        inf = null;
                    }
                    br.close();
                    JSONObject res = new JSONObject();
                    res.put("total", total); res.put("items", out);
                    deliver(id, true, res.toString());
                } catch (Exception e) {
                    deliver(id, false, String.valueOf(e.getMessage()));
                } finally { if (c != null) c.disconnect(); }
            });
        }

        /** GET con cabeceras extra (NBA.com exige Referer/Origin de nba.com). */
        @JavascriptInterface
        public void fetchH(final String id, final String url, final String headersJson) {
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(25000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36");
                    c.setRequestProperty("Accept", "application/json, text/plain, */*");
                    c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
                    try {
                        JSONObject h = new JSONObject(headersJson == null ? "{}" : headersJson);
                        java.util.Iterator<String> it = h.keys();
                        while (it.hasNext()) { String k = it.next(); c.setRequestProperty(k, h.getString(k)); }
                    } catch (Exception ignored) {}
                    int code = c.getResponseCode();
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    if (in != null) {
                        byte[] buf = new byte[16384]; int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        in.close();
                    }
                    deliver(id, code < 400, code < 400 ? out.toString("UTF-8") : ("HTTP " + code));
                } catch (Exception e) {
                    deliver(id, false, String.valueOf(e.getMessage()));
                } finally { if (c != null) c.disconnect(); }
            });
        }

        @JavascriptInterface
        public void fetchB64(final String id, final String url) {
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000); c.setReadTimeout(20000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) NBAHoops");
                    InputStream in = c.getInputStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    in.close();
                    String type = c.getContentType() != null ? c.getContentType() : "image/png";
                    deliverRaw(id, true, "data:" + type + ";base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                } catch (Exception e) {
                    deliverRaw(id, false, String.valueOf(e.getMessage()));
                } finally { if (c != null) c.disconnect(); }
            });
        }

        @JavascriptInterface
        public void shareImage(final String dataUrl, final String text) {
            main.post(() -> {
                try {
                    String b64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
                    byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                    File dir = new File(getCacheDir(), "share");
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, "nba-hoops.png");
                    FileOutputStream fo = new FileOutputStream(f);
                    fo.write(bytes); fo.close();
                    Uri uri = Uri.parse("content://" + ShareProvider.AUTH + "/nba-hoops.png");
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("image/png");
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent ch = Intent.createChooser(i, "Compartir");
                    ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(ch);
                } catch (Exception e) {
                    dlState("error:" + e.getMessage(), 0);
                }
            });
        }

        @JavascriptInterface
        public void setAlerts(final String json) {
            try {
                JSONObject o = new JSONObject(json);
                getSharedPreferences(AlertJob.PREFS, MODE_PRIVATE).edit().putString("cfg", json).apply();
                boolean on = o.optBoolean("start") || o.optBoolean("final") || o.optBoolean("big");
                AlertJob.schedule(getApplicationContext(), on);
                if (on) main.post(MainActivity.this::askNotifPermission);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void testNotif() {
            main.post(MainActivity.this::askNotifPermission);
            AlertJob.notify(getApplicationContext(), 777, "🏀 NBA Hoops", "¡Las alertas funcionan! Te avisaremos de tus favoritos.", null);
        }

        @JavascriptInterface
        public boolean notifAllowed() {
            if (Build.VERSION.SDK_INT >= 33) return checkSelfPermission("android.permission.POST_NOTIFICATIONS") == android.content.pm.PackageManager.PERMISSION_GRANTED;
            return true;
        }

        @JavascriptInterface
        public int versionCode() {
            try {
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
            } catch (Exception e) { return 0; }
        }

        @JavascriptInterface
        public void downloadUpdate(final String url) {
            main.post(() -> startUpdate(url));
        }

        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (Exception e) { return "1.0"; }
        }
    }
}
