package com.baniak88.deejayb88;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.content.IntentCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.WebViewListener;
import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    private static final int MAX_PLAYLIST_BYTES = 5 * 1024 * 1024;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        installCrashLogger();
        registerPlugin(PlaylistIntentPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        protectWebView();
        reportPreviousCrash();
        // Aplikacja DJ: ekran nie gaśnie, a cała wysokość jest dla decków.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();
        handlePlaylistIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handlePlaylistIntent(intent);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private File crashFile() {
        return new File(getFilesDir(), "last-crash.txt");
    }

    private void writeCrash(String text) {
        try (FileOutputStream out = new FileOutputStream(crashFile())) {
            String header = "deejayB88 " + BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")\n"
                + "Android " + android.os.Build.VERSION.RELEASE + " / " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n\n";
            out.write((header + text).getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // nie da się zapisać – trudno
        }
    }

    /** Zapisuje stos wywołań nieobsłużonego wyjątku, aby pokazać go przy następnym uruchomieniu. */
    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            StringWriter sw = new StringWriter();
            error.printStackTrace(new PrintWriter(sw));
            writeCrash("Thread: " + thread.getName() + "\n" + sw);
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    private void reportPreviousCrash() {
        File f = crashFile();
        if (!f.exists()) return;
        try {
            String report = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            PlaylistIntentPlugin.deliverCrash(report);
        } catch (Exception ignored) {
            // brak raportu
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /**
     * Gdy aplikacja jest w tle (np. otwarty wybierak plików), Android może zabić proces WebView
     * z braku pamięci. Bez obsługi kończy to całą aplikację – podnosimy priorytet renderera
     * i w razie utraty odtwarzamy aktywność zamiast się zamykać.
     */
    private void protectWebView() {
        if (getBridge() == null) return;
        WebView wv = getBridge().getWebView();
        wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                writeCrash("WebView renderer gone (didCrash=" + detail.didCrash() + ", priority=" + detail.rendererPriorityAtExit() + ")\n"
                    + "Najczęściej: brak pamięci, gdy aplikacja była w tle.");
                recreate();
                return true;
            }
        });
    }

    /** Tryb immersyjny: paski systemowe pojawiają się tylko po przesunięciu palcem od krawędzi. */
    private void hideSystemBars() {
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }

    /** Plik playlisty otwarty z menedżera plików („Otwórz za pomocą” / „Udostępnij”). */
    private void handlePlaylistIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
        }
        if (uri == null) return;
        String scheme = uri.getScheme();
        // Powrót z logowania Spotify (com.baniak88.deejayb88://callback) obsługuje plugin App.
        if (!"content".equals(scheme) && !"file".equals(scheme)) return;
        JSObject data = new JSObject();
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IllegalStateException("no stream");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_PLAYLIST_BYTES) throw new IllegalStateException("file too large");
            }
            data.put("name", displayName(uri));
            data.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } catch (Exception e) {
            data.put("error", String.valueOf(e.getMessage()));
        }
        PlaylistIntentPlugin.deliver(data);
        // Nie przetwarzaj tego samego pliku ponownie (np. po obrocie ekranu).
        intent.setAction(Intent.ACTION_MAIN);
        intent.setData(null);
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String name = c.getString(0);
                if (name != null) return name;
            }
        } catch (Exception ignored) {
            // brak nazwy – użyj ostatniego segmentu
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "playlist.m3u";
    }
}
