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
    private static JSObject pendingCrash;

    @Override
    public void load() {
        instance = this;
        if (pending != null) {
            notifyListeners("file", pending, true);
            pending = null;
        }
        if (pendingCrash != null) {
            notifyListeners("crash", pendingCrash, true);
            pendingCrash = null;
        }
    }

    /** Raport z poprzedniej awarii (pokazywany w aplikacji, aby można go było przesłać). */
    static void deliverCrash(String report) {
        JSObject data = new JSObject();
        data.put("report", report);
        if (instance != null) {
            instance.notifyListeners("crash", data, true);
        } else {
            pendingCrash = data;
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
