package com.akoi.teclado;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Minimal client for Google's Gemini API (generateContent) over plain HTTPS. */
final class GeminiClient {

    static final String DEFAULT_MODEL = "gemini-3.8-flash";
    private static final String BASE = "https://generativelanguage.googleapis.com/v1beta/";
    /** Vertex AI express mode: some "AQ." keys only work here. */
    private static final String VERTEX = "https://aiplatform.googleapis.com/v1/publishers/google/";

    /** Keys that turned out to work only on Vertex AI express mode (kept while the keyboard runs). */
    private static final java.util.Set<String> VERTEX_KEYS = java.util.concurrent.ConcurrentHashMap.newKeySet();

    private GeminiClient() {}

    /** Receives the answer so far while Gemini is still writing it. */
    interface Partial {
        void onText(String soFar);
    }

    /**
     * Thinking settings tried in order. Gemini 3 thinks at "high" by default, which is slow
     * for a keyboard, so ask for as little thinking as the model accepts.
     */
    private static JSONObject thinking(int attempt) throws org.json.JSONException {
        switch (attempt) {
            case 0: return new JSONObject().put("thinkingLevel", "minimal");
            case 1: return new JSONObject().put("thinkingLevel", "low");
            case 2: return new JSONObject().put("thinkingBudget", 0);
            default: return null;
        }
    }

    /** Per model, the first thinking setting it accepted, so later calls skip the rejected ones. */
    private static final java.util.Map<String, Integer> WORKING_ATTEMPT = new java.util.concurrent.ConcurrentHashMap<>();

    /** The model is overloaded (503/500/504: worth retrying) or out of quota (429: try another model). */
    private static final class Overloaded extends Exception {
        final boolean retry;
        final String why;
        Overloaded(String msg, boolean retry, String why) { super(msg); this.retry = retry; this.why = why; }
    }

    /** Short notices for the keyboard's status bar, such as a switch to another model. */
    interface Notice {
        void info(String msg);
    }

    /** A model that replaced an overloaded one, and until when to keep using it. */
    private static volatile String subFor, subModel;
    private static volatile long subUntil;
    /** Model names this key can use, loaded once when a fallback is needed. */
    private static volatile List<String> knownModels;

    static String run(String apiKey, String model, Prompt prompt,
                      Partial partial, Notice notice) throws AiException {
        String m = model.startsWith("models/") ? model.substring(7) : model;
        List<String> tried = new ArrayList<>();
        String current = m;
        if (m.equals(subFor) && subModel != null && System.currentTimeMillis() < subUntil) {
            tried.add(m);
            current = subModel;
        }
        for (int round = 0; ; round++) {
            tried.add(current);
            try {
                String r = runWithRetries(apiKey, current, prompt, partial, notice);
                if (!current.equals(m)) {
                    subFor = m;
                    subModel = current;
                    subUntil = System.currentTimeMillis() + 10 * 60 * 1000L;
                }
                return r;
            } catch (Overloaded e) {
                String next = round < 3 ? alternative(apiKey, tried) : null;
                if (next == null) throw new AiException(e.getMessage());
                if (notice != null) notice.info(current + " " + e.why + ". Probando con " + next + "…");
                current = next;
            }
        }
    }

    private static String runWithRetries(String apiKey, String m, Prompt prompt,
                                         Partial partial, Notice notice) throws AiException, Overloaded {
        long[] waits = {1500, 3000};
        for (int attempt = 0; ; attempt++) {
            try {
                return runOnce(apiKey, m, prompt, partial);
            } catch (Overloaded e) {
                if (!e.retry || attempt >= waits.length) throw e;
                if (notice != null) notice.info(m + " está saturado. Reintentando…");
                try {
                    Thread.sleep(waits[attempt]);
                } catch (InterruptedException ie) {
                    throw new AiException("Cancelado.");
                }
            }
        }
    }

    /** Next model to try: fast ones first, stable before preview, skipping special-purpose models. */
    private static String alternative(String apiKey, List<String> tried) {
        List<String> all = knownModels;
        if (all == null) {
            try {
                all = listModels(apiKey);
            } catch (AiException e) {
                all = new ArrayList<>();
            }
            knownModels = all;
        }
        String best = null;
        int bestScore = Integer.MAX_VALUE;
        for (String name : all) {
            if (tried.contains(name)) continue;
            String n = name.toLowerCase();
            if (n.contains("tts") || n.contains("image") || n.contains("embedding") || n.contains("live")
                    || n.contains("audio") || n.contains("robotics") || n.contains("computer-use")
                    || n.contains("deep-research") || n.contains("gemma")) continue;
            int score = speedRank(n) * 10 + (n.contains("preview") || n.contains("exp") ? 5 : 0);
            if (score < bestScore) {
                bestScore = score;
                best = name;
            }
        }
        return best;
    }

    private static String runOnce(String apiKey, String m, Prompt prompt,
                                  Partial partial) throws AiException, Overloaded {
        try {
            boolean vertex = VERTEX_KEYS.contains(apiKey);
            try {
                return runOn(vertex, apiKey, m, prompt, partial);
            } catch (AuthFailed e) {
                // AI Studio now also issues "AQ." keys; some of them only work on Vertex AI express mode.
                if (!vertex && apiKey.startsWith("AQ.")) {
                    try {
                        String r = runOn(true, apiKey, m, prompt, partial);
                        VERTEX_KEYS.add(apiKey);
                        return r;
                    } catch (AuthFailed e2) {
                        throw new AiException(e.getMessage());
                    }
                }
                throw new AiException(e.getMessage());
            }
        } catch (AiException | Overloaded e) {
            throw e;
        } catch (java.net.UnknownHostException | java.net.SocketTimeoutException e) {
            throw new AiException("Sin conexión o tardó demasiado. Revisa internet.");
        } catch (Exception e) {
            throw new AiException("Error: " + e.getMessage());
        }
    }

    private static String runOn(boolean vertex, String apiKey, String m, Prompt prompt,
                                Partial partial) throws Exception {
        String cacheKey = (vertex ? "vertex:" : "") + m;
        Integer known = WORKING_ATTEMPT.get(cacheKey);
        for (int attempt = known == null ? 0 : known; ; attempt++) {
            JSONObject think = thinking(attempt);
            try {
                String result = stream(vertex, apiKey, m, prompt, think, partial);
                WORKING_ATTEMPT.put(cacheKey, attempt);
                return result;
            } catch (ThinkingRejected e) {
                if (think == null) throw new AiException(e.getMessage());
                // This model does not accept that thinking setting: try the next one.
            }
        }
    }

    private static final class ThinkingRejected extends Exception {
        ThinkingRejected(String msg) { super(msg); }
    }

    /** The key was refused by this server (401/403). */
    private static final class AuthFailed extends Exception {
        AuthFailed(String msg) { super(msg); }
    }

    private static String stream(boolean vertex, String apiKey, String m, Prompt prompt,
                                 JSONObject think, Partial partial) throws Exception {
        JSONObject body = new JSONObject();
        body.put("systemInstruction", new JSONObject()
                .put("parts", new JSONArray().put(new JSONObject().put("text", Prompt.SYSTEM))));
        JSONArray contents = new JSONArray();
        for (String[] shot : prompt.shots) {
            contents.put(turn("user", shot[0]));
            contents.put(turn("model", shot[1]));
        }
        contents.put(turn("user", prompt.user));
        body.put("contents", contents);
        if (think != null) body.put("generationConfig", new JSONObject().put("thinkingConfig", think));

        HttpURLConnection c = (HttpURLConnection) new URL(
                (vertex ? VERTEX : BASE) + "models/" + URLEncoder.encode(m, "UTF-8") + ":streamGenerateContent?alt=sse").openConnection();
        c.setRequestMethod("POST");
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setDoOutput(true);
        c.setRequestProperty("content-type", "application/json");
        c.setRequestProperty("x-goog-api-key", apiKey);
        try (OutputStream os = c.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }

        int code = c.getResponseCode();
        if (code >= 400) {
            InputStream es = c.getErrorStream();
            String raw = es == null ? "" : ClaudeClient.readAll(es);
            c.disconnect();
            String msg = errorMessage(code, raw, m);
            if (code == 400 && think != null && raw.toLowerCase().contains("thinking")) {
                throw new ThinkingRejected(msg);
            }
            if (code == 401 || code == 403 || msg.startsWith("Clave API de Gemini no válida")) {
                throw new AuthFailed(msg);
            }
            if (code == 500 || code == 503 || code == 504) throw new Overloaded(msg, true, "está saturado");
            if (code == 429) throw new Overloaded(msg, false, "está sin cuota");
            if (code == 404) throw new Overloaded(msg, false, "no está disponible");
            throw new AiException(msg);
        }

        StringBuilder out = new StringBuilder();
        boolean blocked = false;
        try (java.io.BufferedReader r = new java.io.BufferedReader(
                new java.io.InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (!line.startsWith("data:")) continue;
                String json = line.substring(5).trim();
                if (json.isEmpty()) continue;
                JSONObject chunk = new JSONObject(json);
                JSONObject fb = chunk.optJSONObject("promptFeedback");
                if (fb != null && fb.has("blockReason")) blocked = true;
                JSONArray cands = chunk.optJSONArray("candidates");
                if (cands == null || cands.length() == 0) continue;
                JSONObject cand = cands.getJSONObject(0);
                String reason = cand.optString("finishReason");
                if ("SAFETY".equals(reason) || "PROHIBITED_CONTENT".equals(reason) || "BLOCKLIST".equals(reason)) {
                    blocked = true;
                }
                JSONObject content = cand.optJSONObject("content");
                JSONArray parts = content == null ? null : content.optJSONArray("parts");
                if (parts == null) continue;
                boolean grew = false;
                for (int i = 0; i < parts.length(); i++) {
                    JSONObject p = parts.optJSONObject(i);
                    if (p != null && !p.optBoolean("thought", false) && p.has("text")) {
                        out.append(p.optString("text"));
                        grew = true;
                    }
                }
                if (grew && partial != null) partial.onText(out.toString());
            }
        } finally {
            c.disconnect();
        }

        String result = out.toString().trim();
        if (result.isEmpty()) {
            throw new AiException(blocked ? "Gemini ha bloqueado este texto." : "Gemini no devolvió texto. Prueba otra vez.");
        }
        return result;
    }

    private static JSONObject turn(String role, String text) throws org.json.JSONException {
        return new JSONObject().put("role", role)
                .put("parts", new JSONArray().put(new JSONObject().put("text", text)));
    }

    /** Names of the Gemini models this key can use with generateContent. */
    static List<String> listModels(String apiKey) throws AiException {
        List<String> out = new ArrayList<>();
        try {
            String page = "";
            for (int guard = 0; guard < 10; guard++) {
                String url = BASE + "models?pageSize=1000" + (page.isEmpty() ? "" : "&pageToken=" + URLEncoder.encode(page, "UTF-8"));
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setRequestProperty("x-goog-api-key", apiKey);
                int code = c.getResponseCode();
                InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                String raw = is == null ? "" : ClaudeClient.readAll(is);
                c.disconnect();
                if (code >= 400) throw new AiException(errorMessage(code, raw, ""));
                JSONObject res = new JSONObject(raw);
                JSONArray models = res.optJSONArray("models");
                if (models != null) {
                    for (int i = 0; i < models.length(); i++) {
                        JSONObject mo = models.getJSONObject(i);
                        String name = mo.optString("name");
                        JSONArray methods = mo.optJSONArray("supportedGenerationMethods");
                        boolean gen = methods != null && methods.toString().contains("\"generateContent\"");
                        if (gen && name.contains("gemini")) {
                            out.add(name.startsWith("models/") ? name.substring(7) : name);
                        }
                    }
                }
                page = res.optString("nextPageToken", "");
                if (page.isEmpty()) break;
            }
        } catch (AiException e) {
            throw e;
        } catch (java.net.UnknownHostException | java.net.SocketTimeoutException e) {
            throw new AiException("Sin conexión. Revisa internet.");
        } catch (Exception e) {
            throw new AiException("Error: " + e.getMessage());
        }
        // Fastest models first: flash-lite, then flash, then the rest.
        out.sort((a, b) -> Integer.compare(speedRank(a), speedRank(b)));
        return out;
    }

    private static String shortDetail(String apiMsg) {
        if (apiMsg.isEmpty()) return "";
        return " (" + (apiMsg.length() > 120 ? apiMsg.substring(0, 120) + "…" : apiMsg) + ")";
    }

    private static int speedRank(String name) {
        if (name.contains("flash-lite")) return 0;
        if (name.contains("flash")) return 1;
        return 2;
    }

    private static String errorMessage(int code, String raw, String model) {
        String apiMsg = "";
        try {
            apiMsg = new JSONObject(raw).getJSONObject("error").optString("message");
        } catch (Exception ignored) {}
        if (apiMsg.contains("API key not valid") || apiMsg.contains("API_KEY_INVALID")) {
            return "Clave API de Gemini no válida. Cámbiala en la app Teclado Claude.";
        }
        switch (code) {
            case 401:
            case 403: return "Google ha rechazado tu clave de Gemini (" + code + "). Revisa que esté bien copiada"
                    + " y que tenga activada la API de Gemini." + (apiMsg.isEmpty() ? "" : " (" + apiMsg + ")");
            case 404: return "El modelo \"" + model + "\" no existe. Elige otro en la app (Cargar modelos).";
            case 429: return "Has gastado la cuota de " + model + " por ahora (429). Prueba en un rato o elige otro modelo."
                    + shortDetail(apiMsg);
            case 500:
            case 504:
            case 503: return "Google tiene " + model + " saturado (" + code + "). Prueba en un rato o elige otro modelo."
                    + shortDetail(apiMsg);
            default:  return "Error de Gemini " + code + (apiMsg.isEmpty() ? "" : ": " + apiMsg);
        }
    }
}
