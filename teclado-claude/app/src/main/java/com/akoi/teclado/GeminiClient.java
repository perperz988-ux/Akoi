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

    static String run(String apiKey, String model, String instruction, String text, Partial partial) throws AiException {
        try {
            String m = model.startsWith("models/") ? model.substring(7) : model;
            Integer known = WORKING_ATTEMPT.get(m);
            for (int attempt = known == null ? 0 : known; ; attempt++) {
                JSONObject think = thinking(attempt);
                try {
                    String result = stream(apiKey, m, instruction, text, think, partial);
                    WORKING_ATTEMPT.put(m, attempt);
                    return result;
                } catch (ThinkingRejected e) {
                    if (think == null) throw new AiException(e.getMessage());
                    // This model does not accept that thinking setting: try the next one.
                }
            }
        } catch (AiException e) {
            throw e;
        } catch (java.net.UnknownHostException | java.net.SocketTimeoutException e) {
            throw new AiException("Sin conexión o tardó demasiado. Revisa internet.");
        } catch (Exception e) {
            throw new AiException("Error: " + e.getMessage());
        }
    }

    private static final class ThinkingRejected extends Exception {
        ThinkingRejected(String msg) { super(msg); }
    }

    private static String stream(String apiKey, String m, String instruction, String text,
                                 JSONObject think, Partial partial) throws Exception {
        JSONObject body = new JSONObject();
        body.put("systemInstruction", new JSONObject()
                .put("parts", new JSONArray().put(new JSONObject().put("text", ClaudeClient.SYSTEM))));
        body.put("contents", new JSONArray().put(new JSONObject()
                .put("role", "user")
                .put("parts", new JSONArray().put(new JSONObject()
                        .put("text", instruction + "\n\n<texto>\n" + text + "\n</texto>")))));
        if (think != null) body.put("generationConfig", new JSONObject().put("thinkingConfig", think));

        HttpURLConnection c = (HttpURLConnection) new URL(
                BASE + "models/" + URLEncoder.encode(m, "UTF-8") + ":streamGenerateContent?alt=sse").openConnection();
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
            case 403: return "Tu clave de Gemini no tiene permiso. Revísala en Google AI Studio.";
            case 404: return "El modelo \"" + model + "\" no existe. Elige otro en la app (Cargar modelos).";
            case 429: return "Demasiadas peticiones a Gemini. Espera un momento.";
            case 503: return "Gemini está saturado ahora. Prueba en un rato.";
            default:  return "Error de Gemini " + code + (apiMsg.isEmpty() ? "" : ": " + apiMsg);
        }
    }
}
