package com.baniak88.deejayb88;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import androidx.core.content.IntentCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    private static final int MAX_PLAYLIST_BYTES = 5 * 1024 * 1024;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlaylistIntentPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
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
