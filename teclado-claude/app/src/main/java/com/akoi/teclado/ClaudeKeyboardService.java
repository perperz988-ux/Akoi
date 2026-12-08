package com.akoi.teclado;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.inputmethodservice.InputMethodService;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.ExtractedText;
import android.view.inputmethod.ExtractedTextRequest;
import android.view.inputmethod.InputConnection;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import android.view.textservice.SentenceSuggestionsInfo;
import android.view.textservice.SpellCheckerSession;
import android.view.textservice.SuggestionsInfo;
import android.view.textservice.TextInfo;
import android.view.textservice.TextServicesManager;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The system keyboard: letters plus an AI strip (Claude or Gemini) ("Estilo IA" and translator) that works in any app. */
public class ClaudeKeyboardService extends InputMethodService {

    private static final int C_CASE = Color.parseColor("#1F2023");
    private static final int C_KEY = Color.parseColor("#43464D");
    private static final int C_FKEY = Color.parseColor("#2D2F35");
    private static final int C_ACC = Color.parseColor("#C8562F");
    private static final int C_INK = Color.parseColor("#F2F3F5");
    private static final int C_MUTE = Color.parseColor("#A3A9B3");

    private static final String[][] LETTERS = {
            {"q", "w", "e", "r", "t", "y", "u", "i", "o", "p"},
            {"a", "s", "d", "f", "g", "h", "j", "k", "l", "ñ"},
    };
    private static final String[] LETTERS3 = {"z", "x", "c", "v", "b", "n", "m"};
    private static final String[][] NUMS = {
            {"1", "2", "3", "4", "5", "6", "7", "8", "9", "0"},
            {"@", "#", "€", "&", "-", "(", ")", "¿", "?", "!"},
    };
    private static final String[] NUMS3 = {"¡", "á", "é", "í", "ó", "ú", "\""};

    private Prefs prefs;
    private Handler main;
    private ExecutorService exec;

    private LinearLayout keysArea;
    private TextView status, toneBtn, langBtn, undoBtn, aiBtn, trBtn, provBtn, fixBtn;

    private static final int MODE_STYLE = 0, MODE_TRANSLATE = 1, MODE_FIX = 2;

    private boolean shift, caps, nums, busy;
    private long lastShiftTap;
    private int reqId;
    private String undoText;

    private final Handler repeat = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = new Prefs(this);
        main = new Handler(Looper.getMainLooper());
        exec = Executors.newSingleThreadExecutor();
    }

    @Override
    public void onDestroy() {
        if (spell != null) spell.close();
        exec.shutdownNow();
        super.onDestroy();
    }

    // ---------- layout ----------

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private GradientDrawable round(int color, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    @Override
    public View onCreateInputView() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(C_CASE);
        root.setPadding(dp(4), dp(6), dp(4), dp(8));

        // Claude strip
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout strip = new LinearLayout(this);
        strip.setOrientation(LinearLayout.HORIZONTAL);
        strip.setPadding(dp(2), 0, dp(2), dp(6));
        hs.addView(strip);

        aiBtn = chip("✨ Estilo IA", C_ACC, v -> runClaude(MODE_STYLE));
        fixBtn = chip("✓ Corregir", C_ACC, v -> runClaude(MODE_FIX));
        toneBtn = chip("", C_FKEY, v -> {
            prefs.setTone((prefs.tone() + 1) % Prefs.TONES.length);
            refreshLabels();
        });
        trBtn = chip("🌐 Traducir", C_ACC, v -> runClaude(MODE_TRANSLATE));
        langBtn = chip("", C_FKEY, v -> showLanguages());
        undoBtn = chip("↶ Deshacer", C_FKEY, v -> undo());
        undoBtn.setVisibility(View.GONE);
        provBtn = chip("", C_FKEY, v -> {
            if (busy) return;
            prefs.setProvider(Prefs.GEMINI.equals(prefs.provider()) ? Prefs.CLAUDE : Prefs.GEMINI);
            refreshLabels();
            if (prefs.activeKey().isEmpty()) showStatus(missingKeyMsg(), true);
            else showStatus("Ahora usas " + prefs.providerName() + ".", false);
        });
        strip.addView(provBtn);
        strip.addView(aiBtn);
        strip.addView(fixBtn);
        strip.addView(toneBtn);
        strip.addView(trBtn);
        strip.addView(langBtn);
        strip.addView(undoBtn);
        root.addView(hs);

        status = new TextView(this);
        status.setTextColor(C_INK);
        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        status.setPadding(dp(12), dp(8), dp(12), dp(8));
        status.setBackground(round(C_FKEY, 10));
        status.setVisibility(View.GONE);
        status.setOnClickListener(v -> onStatusTap());
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.setMargins(dp(2), 0, dp(2), dp(6));
        root.addView(status, slp);

        sugBar = new LinearLayout(this);
        sugBar.setOrientation(LinearLayout.HORIZONTAL);
        for (int i = 0; i < sugViews.length; i++) {
            TextView t = new TextView(this);
            t.setTextColor(C_INK);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            t.setGravity(Gravity.CENTER);
            t.setSingleLine(true);
            t.setEllipsize(TextUtils.TruncateAt.END);
            final int idx = i;
            t.setOnClickListener(v -> {
                if (idx < sugList.length) { haptic(v); applySuggestion(sugList[idx]); }
            });
            sugViews[i] = t;
            sugBar.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        }
        root.addView(sugBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(36)));

        keysArea = new LinearLayout(this);
        keysArea.setOrientation(LinearLayout.VERTICAL);
        root.addView(keysArea, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(4 * 54)));

        refreshLabels();
        buildKeys();
        return root;
    }

    private TextView chip(String label, int bg, View.OnClickListener l) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(C_INK);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(14), 0, dp(14), 0);
        t.setMinHeight(dp(40));
        t.setBackground(round(bg, 20));
        t.setOnClickListener(v -> { haptic(v); l.onClick(v); });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
        lp.setMargins(dp(3), 0, dp(3), 0);
        t.setLayoutParams(lp);
        return t;
    }

    private void refreshLabels() {
        if (toneBtn == null) return;
        toneBtn.setText("Estilo: " + Prefs.TONES[prefs.tone()]);
        provBtn.setText("IA: " + prefs.providerName());
        langBtn.setText("→ " + prefs.targetLang());
    }

    private LinearLayout row() {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        keysArea.addView(r, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        return r;
    }

    private void addKey(LinearLayout row, String label, float weight, int bg, Runnable action, boolean repeats) {
        TextView k = new TextView(this);
        k.setText(label);
        k.setTextColor(C_INK);
        k.setGravity(Gravity.CENTER);
        k.setTextSize(TypedValue.COMPLEX_UNIT_SP, label.length() > 2 ? 14 : 20);
        k.setBackground(round(bg, 7));
        k.setOnTouchListener((v, e) -> {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    v.setAlpha(0.6f);
                    haptic(v);
                    action.run();
                    if (repeats) {
                        repeat.postDelayed(new Runnable() {
                            @Override public void run() {
                                action.run();
                                repeat.postDelayed(this, 60);
                            }
                        }, 400);
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    v.setAlpha(1f);
                    repeat.removeCallbacksAndMessages(null);
                    return true;
                default:
                    return true;
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, weight);
        lp.setMargins(dp(2.5f), dp(3.5f), dp(2.5f), dp(3.5f));
        row.addView(k, lp);
    }

    private void buildKeys() {
        if (keysArea == null) return;
        repeat.removeCallbacksAndMessages(null);
        keysArea.removeAllViews();
        String[][] top = nums ? NUMS : LETTERS;
        for (String[] r : top) {
            LinearLayout row = row();
            for (String s : r) {
                String shown = upper() ? s.toUpperCase() : s;
                addKey(row, shown, 1f, C_KEY, () -> type(shown), false);
            }
        }
        LinearLayout r3 = row();
        if (nums) {
            addKey(r3, ":", 1.5f, C_FKEY, () -> type(":"), false);
            for (String s : NUMS3) addKey(r3, s, 1f, C_KEY, () -> type(s), false);
        } else {
            addKey(r3, caps ? "⇪" : "⇧", 1.5f, upper() ? C_ACC : C_FKEY, this::onShift, false);
            for (String s : LETTERS3) {
                String shown = upper() ? s.toUpperCase() : s;
                addKey(r3, shown, 1f, C_KEY, () -> type(shown), false);
            }
        }
        addKey(r3, "⌫", 1.5f, C_FKEY, this::onBackspace, true);

        LinearLayout r4 = row();
        addKey(r4, nums ? "ABC" : "123", 1.5f, C_FKEY, () -> { nums = !nums; buildKeys(); }, false);
        addKey(r4, "🌐", 1f, C_FKEY, this::nextKeyboard, false);
        addKey(r4, ",", 1f, C_KEY, () -> separator(","), false);
        addKey(r4, "espacio", 4f, C_KEY, () -> separator(" "), false);
        addKey(r4, ".", 1f, C_KEY, () -> separator("."), false);
        addKey(r4, "↵", 1.5f, C_ACC, this::enter, false);
    }

    private void showLanguages() {
        if (keysArea == null) return;
        keysArea.removeAllViews();
        ScrollView sv = new ScrollView(this);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        sv.addView(list);
        TextView title = new TextView(this);
        title.setText("Traducir a…");
        title.setTextColor(C_MUTE);
        title.setPadding(dp(8), dp(2), dp(8), dp(6));
        list.addView(title);
        LinearLayout row = null;
        for (int i = 0; i < Prefs.LANGS.length; i++) {
            if (i % 4 == 0) {
                row = new LinearLayout(this);
                list.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));
            }
            String lang = Prefs.LANGS[i];
            boolean sel = lang.equals(prefs.targetLang());
            TextView t = new TextView(this);
            t.setText(lang);
            t.setTextColor(C_INK);
            t.setGravity(Gravity.CENTER);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            t.setSingleLine(true);
            t.setEllipsize(TextUtils.TruncateAt.END);
            t.setBackground(round(sel ? C_ACC : C_KEY, 8));
            t.setOnClickListener(v -> {
                haptic(v);
                prefs.setTargetLang(lang);
                refreshLabels();
                buildKeys();
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
            lp.setMargins(dp(3), dp(3), dp(3), dp(3));
            row.addView(t, lp);
        }
        TextView back = new TextView(this);
        back.setText("Volver al teclado");
        back.setTextColor(C_INK);
        back.setGravity(Gravity.CENTER);
        back.setBackground(round(C_FKEY, 8));
        back.setOnClickListener(v -> buildKeys());
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        blp.setMargins(dp(3), dp(6), dp(3), dp(3));
        list.addView(back, blp);
        keysArea.addView(sv, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    // ---------- lifecycle ----------

    @Override
    public void onStartInputView(EditorInfo info, boolean restarting) {
        super.onStartInputView(info, restarting);
        if (!restarting) {
            undoText = null;
            if (undoBtn != null) undoBtn.setVisibility(View.GONE);
            nums = false;
            caps = false;
        }
        corrFrom = null;
        clearSugs();
        refreshLabels();
        if (prefs.activeKey().isEmpty()) {
            showStatus(missingKeyMsg(), true);
        } else if (!busy) {
            hideStatus();
        }
        autoShift();
        buildKeys();
    }

    // ---------- typing ----------

    private boolean upper() { return shift || caps; }

    private void haptic(View v) {
        if (prefs.vibrate()) v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
    }

    /** A key that is part of a word: types it and refreshes the suggestions. */
    private void type(String s) {
        corrFrom = null;
        typeRaw(s);
        requestSuggestions();
    }

    /** Space, comma or full stop: autocorrect the word just finished, then type the separator. */
    private void separator(String s) {
        corrFrom = null;
        maybeAutocorrect(s);
        typeRaw(s);
        clearSugs();
        if (" ".equals(s)) autoShift();
    }

    private void typeRaw(String s) {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return;
        ic.commitText(s, 1);
        if (shift && !caps) {
            shift = false;
            buildKeys();
        }
    }

    private void onShift() {
        long now = System.currentTimeMillis();
        if (caps) {
            caps = false;
            shift = false;
        } else if (shift && now - lastShiftTap < 350) {
            caps = true;
        } else {
            shift = !shift;
        }
        lastShiftTap = now;
        buildKeys();
    }

    private void autoShift() {
        if (caps || nums) return;
        InputConnection ic = getCurrentInputConnection();
        EditorInfo ei = getCurrentInputEditorInfo();
        if (ic == null || ei == null) return;
        int cls = ei.inputType & EditorInfo.TYPE_MASK_CLASS;
        int variation = ei.inputType & EditorInfo.TYPE_MASK_VARIATION;
        if (!plainTextField()) return;
        CharSequence before = ic.getTextBeforeCursor(3, 0);
        String b = before == null ? "" : before.toString();
        boolean want = b.isEmpty() || b.endsWith(". ") || b.endsWith("? ") || b.endsWith("! ") || b.endsWith("\n");
        if (want != shift) {
            shift = want;
            buildKeys();
        }
    }

    private boolean plainTextField() {
        EditorInfo ei = getCurrentInputEditorInfo();
        if (ei == null) return false;
        int cls = ei.inputType & EditorInfo.TYPE_MASK_CLASS;
        int variation = ei.inputType & EditorInfo.TYPE_MASK_VARIATION;
        return cls == EditorInfo.TYPE_CLASS_TEXT
                && variation != EditorInfo.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
                && variation != EditorInfo.TYPE_TEXT_VARIATION_URI
                && variation != EditorInfo.TYPE_TEXT_VARIATION_PASSWORD
                && variation != EditorInfo.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                && variation != EditorInfo.TYPE_TEXT_VARIATION_WEB_PASSWORD;
    }

    private void onBackspace() {
        if (undoAutocorrect()) return;
        backspace();
        requestSuggestions();
    }

    private void backspace() {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return;
        CharSequence sel = ic.getSelectedText(0);
        if (sel != null && sel.length() > 0) {
            ic.commitText("", 1);
        } else {
            ic.deleteSurroundingTextInCodePoints(1, 0);
        }
    }

    private void enter() {
        InputConnection ic = getCurrentInputConnection();
        EditorInfo ei = getCurrentInputEditorInfo();
        if (ic == null) return;
        int action = ei == null ? EditorInfo.IME_ACTION_NONE : ei.imeOptions & EditorInfo.IME_MASK_ACTION;
        boolean noEnterAction = ei == null || (ei.imeOptions & EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0;
        if (!noEnterAction && action != EditorInfo.IME_ACTION_NONE && action != EditorInfo.IME_ACTION_UNSPECIFIED) {
            ic.performEditorAction(action);
        } else {
            ic.commitText("\n", 1);
            autoShift();
        }
    }

    private void nextKeyboard() {
        if (!switchToNextInputMethod(false)) {
            android.view.inputmethod.InputMethodManager imm =
                    (android.view.inputmethod.InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showInputMethodPicker();
        }
    }

    // ---------- Claude ----------

    private static String fullText(InputConnection ic) {
        ExtractedText et = ic.getExtractedText(new ExtractedTextRequest(), 0);
        if (et != null && et.text != null) return et.text.toString();
        CharSequence b = ic.getTextBeforeCursor(100000, 0);
        CharSequence s = ic.getSelectedText(0);
        CharSequence a = ic.getTextAfterCursor(100000, 0);
        return (b == null ? "" : b.toString()) + (s == null ? "" : s.toString()) + (a == null ? "" : a.toString());
    }

    private static void replaceAll(InputConnection ic, String text) {
        ic.beginBatchEdit();
        ic.finishComposingText();
        ExtractedText et = ic.getExtractedText(new ExtractedTextRequest(), 0);
        if (et != null && et.text != null) {
            ic.setSelection(et.startOffset, et.startOffset + et.text.length());
            ic.commitText(text, 1);
        } else {
            CharSequence b = ic.getTextBeforeCursor(100000, 0);
            CharSequence a = ic.getTextAfterCursor(100000, 0);
            ic.commitText("", 1);
            ic.deleteSurroundingText(b == null ? 0 : b.length(), a == null ? 0 : a.length());
            ic.commitText(text, 1);
        }
        ic.endBatchEdit();
    }

    private void runClaude(int mode) {
        if (busy) return;
        final boolean gemini = Prefs.GEMINI.equals(prefs.provider());
        final String key = prefs.activeKey();
        if (key.isEmpty()) {
            showStatus(missingKeyMsg(), true);
            return;
        }
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return;
        CharSequence sel = ic.getSelectedText(0);
        boolean hasSel = sel != null && sel.length() > 0;
        String full = fullText(ic);
        String src = hasSel ? sel.toString() : full;
        if (src.trim().isEmpty()) {
            showStatus("Escribe algo primero.", false);
            return;
        }

        String instruction;
        if (mode == MODE_FIX) {
            instruction = "Corrige la ortografía, las tildes, la gramática y la puntuación del texto. "
                    + "No cambies el estilo, el tono ni el idioma, y no reescribas lo que ya esté bien.";
        } else if (mode == MODE_TRANSLATE) {
            String to = prefs.targetLang();
            instruction = "Traduce el texto al " + to + " (detecta tú el idioma original). "
                    + "Mantén el tono, los emojis, la puntuación y los saltos de línea. Si ya está en " + to
                    + ", corrígelo un poco sin cambiar el sentido.";
        } else {
            instruction = "Reescribe el texto para que parezca escrito por una inteligencia artificial, "
                    + Prefs.TONE_PROMPTS[prefs.tone()]
                    + ". Conserva el significado y el idioma original del texto. Que no sea mucho más largo de lo necesario.";
        }

        busy = true;
        final int id = ++reqId;
        final EditorInfo editor = getCurrentInputEditorInfo();
        final String model = gemini ? prefs.geminiModel() : prefs.model();
        final String who = prefs.providerName();
        showStatus(mode == MODE_TRANSLATE ? "🌐 " + who + " traduce al " + prefs.targetLang() + "…  (toca para cancelar)"
                : mode == MODE_FIX ? "✓ " + who + " corrige…  (toca para cancelar)"
                : "✨ " + who + " está pensando…  (toca para cancelar)", false);

        exec.submit(() -> {
            try {
                String result = gemini
                        ? GeminiClient.run(key, model, instruction, src, soFar -> main.post(() -> {
                            if (id != reqId || !busy) return;
                            String preview = soFar.length() > 140 ? "…" + soFar.substring(soFar.length() - 140) : soFar;
                            showStatus(who + " escribe: " + preview + "  (toca para cancelar)", false);
                        }), msg -> main.post(() -> {
                            if (id != reqId || !busy) return;
                            showStatus(msg + "  (toca para cancelar)", false);
                        }))
                        : ClaudeClient.run(key, model, instruction, src);
                main.post(() -> applyResult(id, editor, hasSel, full, result));
            } catch (AiException e) {
                main.post(() -> {
                    if (id != reqId) return;
                    busy = false;
                    showStatus(e.getMessage(), false);
                });
            }
        });
    }

    private void applyResult(int id, EditorInfo editor, boolean hasSel, String before, String result) {
        if (id != reqId) return;
        busy = false;
        InputConnection ic = getCurrentInputConnection();
        if (ic == null || getCurrentInputEditorInfo() != editor) {
            copy(result);
            showStatus("Has cambiado de campo: el resultado está copiado en el portapapeles.", false);
            return;
        }
        if (hasSel) {
            ic.commitText(result, 1);
        } else {
            replaceAll(ic, result);
        }
        undoText = before;
        undoBtn.setVisibility(View.VISIBLE);
        hideStatus();
    }

    private void undo() {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null || undoText == null) return;
        String current = fullText(ic);
        replaceAll(ic, undoText);
        undoText = current;
        undoBtn.setText("↷ Rehacer");
        undoBtn.setOnClickListener(v -> { haptic(v); redo(); });
    }

    private void redo() {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null || undoText == null) return;
        String current = fullText(ic);
        replaceAll(ic, undoText);
        undoText = current;
        undoBtn.setText("↶ Deshacer");
        undoBtn.setOnClickListener(v -> { haptic(v); undo(); });
    }

    private String missingKeyMsg() {
        return "Falta tu clave API de " + prefs.providerName() + ". Toca aquí para ponerla.";
    }

    private void copy(String text) {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Teclado Claude", text));
    }

    // ---------- status ----------

    private boolean statusOpensSettings;

    private void showStatus(String msg, boolean opensSettings) {
        if (status == null) return;
        statusOpensSettings = opensSettings;
        status.setText(msg);
        status.setVisibility(View.VISIBLE);
    }

    private void hideStatus() {
        if (status != null) status.setVisibility(View.GONE);
        statusOpensSettings = false;
    }

    private void onStatusTap() {
        if (busy) {
            reqId++;
            busy = false;
            showStatus("Cancelado.", false);
            return;
        }
        if (statusOpensSettings) {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return;
        }
        hideStatus();
    }

    // ---------- autocorrect (uses the phone's own spell checker) ----------

    private SpellCheckerSession spell;
    private boolean spellTried;
    private LinearLayout sugBar;
    private final TextView[] sugViews = new TextView[3];
    private String pendingWord = "", sugWord = "";
    private String[] sugList = new String[0];
    private boolean sugTypo;
    /** Last automatic correction, undone by a backspace pressed right after it. */
    private String corrFrom, corrTo, corrSep;

    private void ensureSpell() {
        if (spell != null || spellTried) return;
        spellTried = true;
        TextServicesManager tsm = (TextServicesManager) getSystemService(Context.TEXT_SERVICES_MANAGER_SERVICE);
        if (tsm == null) return;
        SpellCheckerSession.SpellCheckerSessionListener l = new SpellCheckerSession.SpellCheckerSessionListener() {
            @Override
            public void onGetSuggestions(SuggestionsInfo[] results) {
                SuggestionsInfo si = results != null && results.length > 0 ? results[0] : null;
                main.post(() -> onSpellResult(si));
            }

            @Override
            public void onGetSentenceSuggestions(SentenceSuggestionsInfo[] results) {
                SuggestionsInfo si = null;
                if (results != null && results.length > 0 && results[0] != null && results[0].getSuggestionsCount() > 0) {
                    si = results[0].getSuggestionsInfoAt(0);
                }
                final SuggestionsInfo f = si;
                main.post(() -> onSpellResult(f));
            }
        };
        try {
            spell = tsm.newSpellCheckerSession(null, new Locale("es", "ES"), l, false);
            if (spell == null) spell = tsm.newSpellCheckerSession(null, null, l, true);
        } catch (Exception ignored) {
            spell = null;
        }
    }

    private String currentWord() {
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return "";
        CharSequence sel = ic.getSelectedText(0);
        if (sel != null && sel.length() > 0) return "";
        CharSequence b = ic.getTextBeforeCursor(48, 0);
        if (b == null) return "";
        int i = b.length();
        while (i > 0) {
            char c = b.charAt(i - 1);
            if (Character.isLetter(c) || c == '\'') i--; else break;
        }
        return b.subSequence(i, b.length()).toString();
    }

    private void requestSuggestions() {
        if (sugBar == null) return;
        if (!prefs.autocorrect() || !plainTextField()) { clearSugs(); return; }
        String w = currentWord();
        if (w.isEmpty()) { clearSugs(); return; }
        ensureSpell();
        if (spell == null) { clearSugs(); return; }
        pendingWord = w;
        try {
            spell.getSentenceSuggestions(new TextInfo[]{new TextInfo(w)}, 3);
        } catch (Exception e) {
            clearSugs();
        }
    }

    private void onSpellResult(SuggestionsInfo si) {
        String w = currentWord();
        if (w.isEmpty() || !w.equals(pendingWord)) return;
        List<String> list = new ArrayList<>();
        boolean typo = false;
        if (si != null) {
            int a = si.getSuggestionsAttributes();
            typo = (a & SuggestionsInfo.RESULT_ATTR_LOOKS_LIKE_TYPO) != 0
                    && (a & SuggestionsInfo.RESULT_ATTR_IN_THE_DICTIONARY) == 0;
            for (int i = 0; i < si.getSuggestionsCount() && list.size() < 3; i++) {
                String s = si.getSuggestionAt(i);
                if (s != null && !s.isEmpty() && !s.equalsIgnoreCase(w) && !list.contains(s)) list.add(s);
            }
        }
        sugWord = w;
        sugList = list.toArray(new String[0]);
        sugTypo = typo && sugList.length > 0;
        renderSugs();
    }

    private void renderSugs() {
        if (sugBar == null) return;
        for (int i = 0; i < sugViews.length; i++) {
            TextView t = sugViews[i];
            if (i < sugList.length) {
                t.setText(matchCase(sugWord, sugList[i]));
                boolean auto = i == 0 && sugTypo;
                t.setTextColor(auto ? Color.WHITE : C_INK);
                t.setTypeface(auto ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
                t.setBackground(auto ? round(C_ACC, 8) : null);
            } else {
                t.setText("");
                t.setBackground(null);
            }
        }
    }

    private void clearSugs() {
        sugList = new String[0];
        sugWord = "";
        sugTypo = false;
        pendingWord = "";
        renderSugs();
    }

    private static String matchCase(String original, String s) {
        if (original.isEmpty() || s.isEmpty()) return s;
        if (original.length() > 1 && original.equals(original.toUpperCase()) && !original.equals(original.toLowerCase())) {
            return s.toUpperCase();
        }
        if (Character.isUpperCase(original.charAt(0))) {
            return s.substring(0, 1).toUpperCase() + s.substring(1);
        }
        return s;
    }

    private void applySuggestion(String s) {
        InputConnection ic = getCurrentInputConnection();
        String w = currentWord();
        if (ic == null || w.isEmpty()) return;
        ic.beginBatchEdit();
        ic.deleteSurroundingText(w.length(), 0);
        ic.commitText(matchCase(w, s) + " ", 1);
        ic.endBatchEdit();
        corrFrom = null;
        clearSugs();
        autoShift();
    }

    private void maybeAutocorrect(String sep) {
        if (!prefs.autocorrect() || !sugTypo || sugList.length == 0) return;
        String w = currentWord();
        if (w.length() < 2 || !w.equals(sugWord)) return;
        InputConnection ic = getCurrentInputConnection();
        if (ic == null) return;
        String fixed = matchCase(w, sugList[0]);
        ic.beginBatchEdit();
        ic.deleteSurroundingText(w.length(), 0);
        ic.commitText(fixed, 1);
        ic.endBatchEdit();
        corrFrom = w;
        corrTo = fixed;
        corrSep = sep;
    }

    private boolean undoAutocorrect() {
        if (corrFrom == null) return false;
        InputConnection ic = getCurrentInputConnection();
        String expected = corrTo + corrSep;
        String from = corrFrom;
        corrFrom = null;
        if (ic == null) return false;
        CharSequence b = ic.getTextBeforeCursor(expected.length(), 0);
        if (b == null || !b.toString().equals(expected)) return false;
        ic.beginBatchEdit();
        ic.deleteSurroundingText(expected.length(), 0);
        ic.commitText(from, 1);
        ic.endBatchEdit();
        clearSugs();
        return true;
    }
}
