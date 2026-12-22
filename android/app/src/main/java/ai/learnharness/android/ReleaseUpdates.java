package ai.learnharness.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/** Check public artifact metadata only. Never execute a downloaded file or trust a returned URL. */
final class ReleaseUpdates {
    private static final String REPO = "ndrewA/learnharness-android";
    private static final String PREFIX = "LearnHarness-signed-";
    private static final long DAY = 86400000L;

    static void check(Activity activity) {
        if (!activity.getPackageName().endsWith(".personal")) return;
        SharedPreferences prefs = activity.getSharedPreferences("release-checks", 0);
        long now = System.currentTimeMillis();
        long elapsed = now - prefs.getLong("last", 0);
        if (elapsed >= 0 && elapsed < DAY) return;
        prefs.edit().putLong("last", now).apply();
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                long installed = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).getLongVersionCode();
                connection = (HttpURLConnection) new URL("https://api.github.com/repos/" + REPO
                        + "/actions/artifacts?per_page=30").openConnection();
                connection.setConnectTimeout(6000);
                connection.setReadTimeout(8000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("User-Agent", "LearnHarness-Personal-Updates");
                if (connection.getResponseCode() != 200) return;
                byte[] body;
                try (InputStream in = connection.getInputStream()) { body = in.readNBytes(262145); }
                if (body.length > 262144) return;
                JSONArray items = new JSONObject(new String(body, StandardCharsets.UTF_8)).getJSONArray("artifacts");
                long latest = installed, runId = 0, artifactId = 0;
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.getJSONObject(i);
                    JSONObject run = item.optJSONObject("workflow_run");
                    String name = item.optString("name");
                    if (run == null || item.optBoolean("expired", true) || !name.startsWith(PREFIX)
                            || !"main".equals(run.optString("head_branch"))
                            || run.optLong("repository_id") != run.optLong("head_repository_id", -1)) continue;
                    String suffix = name.substring(PREFIX.length());
                    if (!suffix.matches("[0-9]{1,10}")) continue;
                    long version = Long.parseLong(suffix);
                    if (version <= latest || item.optLong("id") <= 0 || run.optLong("id") <= 0) continue;
                    latest = version;
                    artifactId = item.getLong("id");
                    runId = run.getLong("id");
                }
                if (latest <= installed) return;
                String url = "https://github.com/" + REPO + "/actions/runs/" + runId + "/artifacts/" + artifactId;
                String message = "Build " + latest + " is available. Sign in to GitHub, extract the ZIP and open LearnHarness.apk. If Android refuses an update, keep the installed app and back up your data.";
                activity.runOnUiThread(() -> {
                    if (activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
                        prefs.edit().remove("last").apply();
                        return;
                    }
                    new AlertDialog.Builder(activity).setTitle("LearnHarness Personal update")
                            .setMessage(message).setNegativeButton("Later", null)
                            .setPositiveButton("Open GitHub", (dialog, which) -> {
                                try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                                catch (android.content.ActivityNotFoundException ignored) { }
                            }).show();
                });
            } catch (Exception ignored) {
                prefs.edit().putLong("last", now - DAY + 3600000L).apply();
            } finally { if (connection != null) connection.disconnect(); }
        }, "release-check").start();
    }
}
