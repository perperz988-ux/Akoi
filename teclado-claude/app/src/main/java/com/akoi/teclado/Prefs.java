package com.akoi.teclado;

import android.content.Context;
import android.content.SharedPreferences;

/** Settings shared by the app screen and the keyboard. Stored privately on the phone. */
final class Prefs {
    static final String[] LANGS = {
            "Inglés", "Español", "Francés", "Alemán", "Italiano", "Portugués",
            "Catalán", "Euskera", "Gallego", "Neerlandés", "Ruso", "Chino",
            "Japonés", "Coreano", "Árabe", "Hindi", "Turco", "Polaco", "Sueco", "Griego"
    };

    static final String[] TONES = {"Asistente", "Formal", "Experto", "Robot"};
    static final String[] TONE_PROMPTS = {
            "como un asistente de IA amable y servicial: ordenado, educado y claro, con alguna frase típica de IA (\"¡Claro!\", \"Espero que te ayude\")",
            "como una IA muy formal y profesional, con vocabulario elevado y estructura impecable",
            "como una IA experta que explica con precisión técnica y conectores lógicos",
            "como un robot de ciencia ficción: frases mecánicas, \"PROCESANDO…\", tono exagerado y divertido"
    };

    private final SharedPreferences sp;

    Prefs(Context c) { sp = c.getSharedPreferences("teclado", Context.MODE_PRIVATE); }

    static final String CLAUDE = "claude";
    static final String GEMINI = "gemini";

    /** Which AI the keyboard uses: CLAUDE or GEMINI. */
    String provider() { return GEMINI.equals(sp.getString("provider", CLAUDE)) ? GEMINI : CLAUDE; }
    void setProvider(String p) { sp.edit().putString("provider", p).apply(); }
    String providerName() { return GEMINI.equals(provider()) ? "Gemini" : "Claude"; }

    /** Key of the AI in use. */
    String activeKey() { return GEMINI.equals(provider()) ? geminiKey() : apiKey(); }

    String geminiKey() { return sp.getString("gemini_key", "").trim(); }
    void setGeminiKey(String k) { sp.edit().putString("gemini_key", k.trim()).apply(); }

    String geminiModel() {
        String m = sp.getString("gemini_model", "").trim();
        return m.isEmpty() ? GeminiClient.DEFAULT_MODEL : m;
    }
    void setGeminiModel(String m) { sp.edit().putString("gemini_model", m.trim()).apply(); }

    String apiKey() { return sp.getString("api_key", "").trim(); }
    void setApiKey(String k) { sp.edit().putString("api_key", k.trim()).apply(); }

    String model() { return sp.getString("model", ClaudeClient.MODEL_OPUS); }
    void setModel(String m) { sp.edit().putString("model", m).apply(); }

    int tone() { int t = sp.getInt("tone", 0); return t >= 0 && t < TONES.length ? t : 0; }
    void setTone(int t) { sp.edit().putInt("tone", t).apply(); }

    String targetLang() { return sp.getString("target", "Inglés"); }
    void setTargetLang(String l) { sp.edit().putString("target", l).apply(); }

    boolean autocorrect() { return sp.getBoolean("autocorrect", true); }
    void setAutocorrect(boolean v) { sp.edit().putBoolean("autocorrect", v).apply(); }

    boolean vibrate() { return sp.getBoolean("vibrate", true); }
    void setVibrate(boolean v) { sp.edit().putBoolean("vibrate", v).apply(); }
}
