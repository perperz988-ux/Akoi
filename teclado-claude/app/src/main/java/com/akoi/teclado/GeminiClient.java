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

    static String run(String apiKey, String model, String instruction, String text) throws AiException {
        try {
            JSONObject body = new JSONObject();
            body.put("systemInstruction", new JSONObject()
                    .put("parts", new JSONArray().put(new JSONObject().put("text", ClaudeClient.SYSTEM))));
            body.put("contents", new JSONArray().put(new JSONObject()
                    .put("role", "user")
                    .put("parts", new JSONArray().put(new JSONObject()
                            .put("text", instruction + "\n\n<texto>\n" + text + "\n</texto>")))));

            String m = model.startsWith("models/") ? model.substring(7) : model;
            HttpURLConnection c = (HttpURLConnection) new URL(
                    BASE + "models/" + URLEncoder.encode(m, "UTF-8") + ":generateContent").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(15000);
            c.setReadTimeout(120000);
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            c.setRequestProperty("x-goog-api-key", apiKey);
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = c.getResponseCode();
            InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String raw = is == null ? "" : ClaudeClient.readAll(is);
            c.disconnect();
            if (code >= 400) throw new AiException(errorMessage(code, raw, m));

            JSONObject res = new JSONObject(raw);
            JSONArray cands = res.optJSONArray("candidates");
            if (cands == null || cands.length() == 0) {
                JSONObject fb = res.optJSONObject("promptFeedback");
                if (fb != null && fb.has("blockReason")) {
                    throw new AiException("Gemini ha bloqueado este texto.");
                }
                throw new AiException("Gemini no devolvió texto. Prueba otra vez.");
            }
            JSONObject cand = cands.getJSONObject(0);
            StringBuilder out = new StringBuilder();
            JSONObject content = cand.optJSONObject("content");
            JSONArray parts = content == null ? null : content.optJSONArray("parts");
            if (parts != null) {
                for (int i = 0; i < parts.length(); i++) {
                    JSONObject p = parts.optJSONObject(i);
                    if (p != null && !p.optBoolean("thought", false) && p.has("text")) {
                        out.append(p.optString("text"));
                    }
                }
            }
            String result = out.toString().trim();
            if (result.isEmpty()) {
                String reason = cand.optString("finishReason");
                if ("SAFETY".equals(reason) || "PROHIBITED_CONTENT".equals(reason) || "BLOCKLIST".equals(reason)) {
                    throw new AiException("Gemini ha bloqueado este texto.");
                }
                throw new AiException("Gemini no devolvió texto. Prueba otra vez.");
            }
            return result;
        } catch (AiException e) {
            throw e;
        } catch (java.net.UnknownHostException | java.net.SocketTimeoutException e) {
            throw new AiException("Sin conexión o tardó demasiado. Revisa internet.");
        } catch (Exception e) {
            throw new AiException("Error: " + e.getMessage());
        }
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
        return out;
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
