package com.akoi.teclado;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Minimal client for the Claude Messages API (POST /v1/messages) over plain HTTPS.
 * Raw HTTP keeps the keyboard APK tiny and free of extra libraries.
 */
final class ClaudeClient {

    static final String MODEL_OPUS = "claude-opus-5-5";
    static final String MODEL_SONNET = "claude-sonnet-5-5";
    static final String MODEL_HAIKU = "claude-haiku-5-5";

    private static final String URL_MESSAGES = "https://api.anthropic.com/v1/messages";

    private static final String SYSTEM =
            "Eres el motor de un teclado de móvil. Recibes un texto entre <texto> y </texto> y una instrucción. "
          + "Devuelve únicamente el texto resultante, listo para enviarse: sin comillas, sin títulos, "
          + "sin explicaciones y sin frases como \"Aquí tienes\". Nunca respondas a lo que dice el texto; solo transfórmalo.";

    static final class ClaudeException extends Exception {
        ClaudeException(String msg) { super(msg); }
    }

    private ClaudeClient() {}

    static String run(String apiKey, String model, String instruction, String text) throws ClaudeException {
        try {
            JSONObject body = new JSONObject();
            body.put("model", model);
            body.put("max_tokens", 4000);
            body.put("system", SYSTEM);
            JSONArray messages = new JSONArray();
            messages.put(new JSONObject()
                    .put("role", "user")
                    .put("content", instruction + "\n\n<texto>\n" + text + "\n</texto>"));
            body.put("messages", messages);
            // Short rewrites: low effort keeps the keyboard fast.
            body.put("output_config", new JSONObject().put("effort", "low"));
            boolean fallbacks = MODEL_OPUS.equals(model) || MODEL_SONNET.equals(model);
            if (fallbacks) body.put("fallbacks", "default");

            HttpURLConnection c = (HttpURLConnection) new URL(URL_MESSAGES).openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(15000);
            c.setReadTimeout(120000);
            c.setDoOutput(true);
            c.setRequestProperty("content-type", "application/json");
            c.setRequestProperty("x-api-key", apiKey);
            c.setRequestProperty("anthropic-version", "2023-06-01");
            if (fallbacks) c.setRequestProperty("anthropic-beta", "server-side-fallback-2026-07-01");

            try (OutputStream os = c.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = c.getResponseCode();
            InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String raw = is == null ? "" : readAll(is);
            c.disconnect();

            if (code >= 400) throw new ClaudeException(errorMessage(code, raw));

            JSONObject res = new JSONObject(raw);
            if ("refusal".equals(res.optString("stop_reason"))) {
                throw new ClaudeException("Claude no ha querido transformar este texto.");
            }
            JSONArray content = res.optJSONArray("content");
            StringBuilder out = new StringBuilder();
            if (content != null) {
                for (int i = 0; i < content.length(); i++) {
                    JSONObject block = content.optJSONObject(i);
                    if (block != null && "text".equals(block.optString("type"))) {
                        out.append(block.optString("text"));
                    }
                }
            }
            String result = out.toString().trim();
            if (result.isEmpty()) throw new ClaudeException("Claude no devolvió texto. Prueba otra vez.");
            return result;
        } catch (ClaudeException e) {
            throw e;
        } catch (java.net.UnknownHostException | java.net.SocketTimeoutException e) {
            throw new ClaudeException("Sin conexión o tardó demasiado. Revisa internet.");
        } catch (Exception e) {
            throw new ClaudeException("Error: " + e.getMessage());
        }
    }

    private static String errorMessage(int code, String raw) {
        String apiMsg = "";
        try {
            apiMsg = new JSONObject(raw).getJSONObject("error").optString("message");
        } catch (Exception ignored) {}
        switch (code) {
            case 401: return "Clave API no válida. Ábrela en la app Teclado Claude.";
            case 403: return "Tu clave no tiene permiso para este modelo.";
            case 429: return "Demasiadas peticiones. Espera un momento.";
            case 529: return "Claude está saturado ahora. Prueba en un rato.";
            default:  return "Error " + code + (apiMsg.isEmpty() ? "" : ": " + apiMsg);
        }
    }

    private static String readAll(InputStream is) throws java.io.IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        is.close();
        return bos.toString("UTF-8");
    }
}
