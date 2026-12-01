package com.baniak88.deejayb88;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Przekazuje do aplikacji webowej pliki playlist (M3U/JSON) otwarte w deejayB88
 * z menedżera plików („Otwórz za pomocą” / „Udostępnij”).
 */
@CapacitorPlugin(name = "PlaylistIntent")
public class PlaylistIntentPlugin extends Plugin {
    private static PlaylistIntentPlugin instance;
    private static JSObject pending;

    @Override
    public void load() {
        instance = this;
        if (pending != null) {
            notifyListeners("file", pending, true);
            pending = null;
        }
    }

    static void deliver(JSObject data) {
        if (instance != null) {
            instance.notifyListeners("file", data, true);
        } else {
            pending = data;
        }
    }
}
