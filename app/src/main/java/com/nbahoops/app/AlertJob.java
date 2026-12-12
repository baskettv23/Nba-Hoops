package com.nbahoops.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

/** Revisa cada ~15 min los juegos de hoy y avisa según los favoritos. */
public class AlertJob extends JobService {
    static final int JOB_ID = 2301;
    static final String PREFS = "hoops_alerts";
    static final String CHANNEL = "hoops_alertas";
    private static final String SITE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";

    public static void schedule(Context ctx, boolean on) {
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        if (!on) { js.cancel(JOB_ID); return; }
        JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(ctx, AlertJob.class))
                .setPeriodic(15 * 60 * 1000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build();
        js.schedule(job);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(() -> {
            try { check(getApplicationContext()); } catch (Exception ignored) {}
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return true; }

    static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) NBAHoops");
        InputStream in = c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) out.write(b, 0, n);
        in.close(); c.disconnect();
        return out.toString("UTF-8");
    }

    static void check(Context ctx) throws Exception {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, MODE_PRIVATE);
        JSONObject cfg = new JSONObject(p.getString("cfg", "{}"));
        boolean start = cfg.optBoolean("start"), fin = cfg.optBoolean("final"), big = cfg.optBoolean("big");
        if (!start && !fin && !big) return;
        Set<String> favTeams = new HashSet<>();
        JSONArray ft = cfg.optJSONArray("teams");
        if (ft != null) for (int i = 0; i < ft.length(); i++) favTeams.add(ft.getJSONObject(i).optString("abbr").toUpperCase(Locale.US));
        JSONArray fp = cfg.optJSONArray("players");
        Set<String> playerTeams = new HashSet<>();
        Set<String> playerIds = new HashSet<>();
        if (fp != null) for (int i = 0; i < fp.length(); i++) {
            JSONObject o = fp.getJSONObject(i);
            playerIds.add(o.optString("id"));
            playerTeams.add(o.optString("team").toUpperCase(Locale.US));
        }
        Set<String> sent = new HashSet<>(p.getStringSet("sent", new HashSet<>()));

        JSONObject sb = new JSONObject(get(SITE + "/scoreboard"));
        JSONArray evs = sb.optJSONArray("events");
        if (evs == null) return;
        long now = System.currentTimeMillis();
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        SimpleDateFormat hm = new SimpleDateFormat("h:mm a", Locale.US);

        for (int i = 0; i < evs.length(); i++) {
            JSONObject ev = evs.getJSONObject(i);
            String id = ev.optString("id");
            String state = ev.optJSONObject("status").optJSONObject("type").optString("state");
            JSONObject comp = ev.getJSONArray("competitions").getJSONObject(0);
            JSONArray cs = comp.getJSONArray("competitors");
            String a1 = "", a2 = "", s1 = "", s2 = "";
            for (int k = 0; k < cs.length(); k++) {
                JSONObject c = cs.getJSONObject(k);
                String ab = c.getJSONObject("team").optString("abbreviation").toUpperCase(Locale.US);
                if ("away".equals(c.optString("homeAway"))) { a1 = ab; s1 = c.optString("score"); }
                else { a2 = ab; s2 = c.optString("score"); }
            }
            boolean teamFav = favTeams.contains(a1) || favTeams.contains(a2);
            boolean playerGame = playerTeams.contains(a1) || playerTeams.contains(a2);

            if (start && teamFav && "pre".equals(state) && !sent.contains("s" + id)) {
                try {
                    Date d = iso.parse(ev.optString("date"));
                    long diff = d.getTime() - now;
                    if (diff > -5 * 60000 && diff < 40 * 60000) {
                        notify(ctx, id.hashCode(), "🏀 Empieza pronto: " + a1 + " @ " + a2, "Salto inicial a las " + hm.format(d), id);
                        sent.add("s" + id);
                    }
                } catch (Exception ignored) {}
            }
            if ("post".equals(state)) {
                if (fin && teamFav && !sent.contains("f" + id)) {
                    notify(ctx, id.hashCode() + 1, "Final: " + a1 + " " + s1 + " - " + s2 + " " + a2, "Toca para ver el box score", id);
                    sent.add("f" + id);
                }
                if (big && playerGame && !sent.contains("b" + id)) {
                    try { bigGames(ctx, id, playerIds); } catch (Exception ignored) {}
                    sent.add("b" + id);
                }
            }
        }
        if (sent.size() > 300) sent.clear();
        p.edit().putStringSet("sent", sent).apply();
    }

    static void bigGames(Context ctx, String gameId, Set<String> ids) throws Exception {
        JSONObject sum = new JSONObject(get(SITE + "/summary?event=" + gameId));
        JSONArray teams = sum.getJSONObject("boxscore").optJSONArray("players");
        if (teams == null) return;
        for (int t = 0; t < teams.length(); t++) {
            JSONObject st = teams.getJSONObject(t).getJSONArray("statistics").getJSONObject(0);
            JSONArray labels = st.getJSONArray("labels");
            int iP = -1, iR = -1, iA = -1, iS = -1, iB = -1;
            for (int l = 0; l < labels.length(); l++) {
                String s = labels.getString(l);
                if (s.equals("PTS")) iP = l; else if (s.equals("REB")) iR = l; else if (s.equals("AST")) iA = l;
                else if (s.equals("STL")) iS = l; else if (s.equals("BLK")) iB = l;
            }
            JSONArray ath = st.getJSONArray("athletes");
            for (int a = 0; a < ath.length(); a++) {
                JSONObject o = ath.getJSONObject(a);
                JSONObject at = o.getJSONObject("athlete");
                if (!ids.contains(at.optString("id"))) continue;
                JSONArray s = o.optJSONArray("stats");
                if (s == null || s.length() == 0) continue;
                int pts = n(s, iP), reb = n(s, iR), ast = n(s, iA), stl = n(s, iS), blk = n(s, iB);
                int dbl = (pts >= 10 ? 1 : 0) + (reb >= 10 ? 1 : 0) + (ast >= 10 ? 1 : 0) + (stl >= 10 ? 1 : 0) + (blk >= 10 ? 1 : 0);
                String why = null;
                if (dbl >= 3) why = "¡Triple-doble!";
                else if (pts >= 40) why = "¡Juego de " + pts + " puntos!";
                else if (pts >= 30) why = "Gran juego";
                else if (reb >= 15 || ast >= 12 || blk >= 5 || stl >= 5) why = "Gran juego";
                if (why != null) {
                    notify(ctx, (gameId + at.optString("id")).hashCode(), "🔥 " + at.optString("displayName") + ": " + why,
                            pts + " PTS · " + reb + " REB · " + ast + " AST · " + stl + " STL · " + blk + " BLK", gameId);
                }
            }
        }
    }

    static int n(JSONArray s, int i) {
        if (i < 0 || i >= s.length()) return 0;
        try { return (int) Double.parseDouble(s.getString(i)); } catch (Exception e) { return 0; }
    }

    static void notify(Context ctx, int nid, String title, String text, String gameId) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Alertas NBA Hoops", NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(ctx, CHANNEL);
        } else {
            b = new Notification.Builder(ctx);
        }
        Intent i = new Intent(ctx, MainActivity.class);
        if (gameId != null) i.putExtra("route", "/juego/" + gameId);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, nid, i, flags);
        b.setSmallIcon(R.drawable.ic_notif).setContentTitle(title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setColor(0xFFF2711C).setAutoCancel(true).setContentIntent(pi);
        try { nm.notify(nid, b.build()); } catch (SecurityException ignored) {}
    }
}
