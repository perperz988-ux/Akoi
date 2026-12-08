package com.akoi.teclado;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;

/** Setup screen: choose Claude or Gemini, keys and models, enable/select the keyboard and a box to try it. */
public class MainActivity extends Activity {

    private static final int C_ACC = Color.parseColor("#C8562F");
    private static final int C_INK = Color.parseColor("#16181C");
    private static final int C_MUTE = Color.parseColor("#5D636D");

    private Prefs prefs;
    private TextView stateText;
    private LinearLayout claudeBox, geminiBox;
    private EditText geminiModelField;

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = new Prefs(this);
        getWindow().setStatusBarColor(C_ACC);

        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(Color.parseColor("#EEF0F3"));
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(20), dp(24), dp(20), dp(40));
        sv.addView(col);

        col.addView(text("Teclado Claude", 30, C_INK, true));
        col.addView(text("Un teclado para todas tus apps con IA dentro (Claude o Gemini): botón \"Estilo IA\" y traductor.", 16, C_MUTE, false));

        stateText = text("", 15, C_INK, true);
        stateText.setPadding(dp(14), dp(12), dp(14), dp(12));
        GradientDrawable sbg = new GradientDrawable();
        sbg.setColor(Color.WHITE);
        sbg.setCornerRadius(dp(12));
        stateText.setBackground(sbg);
        addGap(col, 16);
        col.addView(stateText);

        // 1. Provider
        section(col, "1. Elige la IA");
        col.addView(text("También puedes cambiarla desde el propio teclado con el botón \"IA\".", 14, C_MUTE, false));
        RadioGroup prov = new RadioGroup(this);
        RadioButton rc = radio("Claude (Anthropic)");
        RadioButton rgm = radio("Gemini (Google)");
        prov.addView(rc);
        prov.addView(rgm);
        (Prefs.GEMINI.equals(prefs.provider()) ? rgm : rc).setChecked(true);
        rc.setOnCheckedChangeListener((v, on) -> { if (on) { prefs.setProvider(Prefs.CLAUDE); refreshState(); } });
        rgm.setOnCheckedChangeListener((v, on) -> { if (on) { prefs.setProvider(Prefs.GEMINI); refreshState(); } });
        col.addView(prov);

        // 2a. Claude
        claudeBox = new LinearLayout(this);
        claudeBox.setOrientation(LinearLayout.VERTICAL);
        col.addView(claudeBox);
        section(claudeBox, "2. Claude: clave y modelo");
        claudeBox.addView(text("Crea la clave en console.anthropic.com → API Keys. Se guarda solo en este móvil.", 14, C_MUTE, false));
        EditText ck = keyField("sk-ant-…", prefs.apiKey());
        claudeBox.addView(ck);
        claudeBox.addView(showToggle(ck));
        LinearLayout cRow = new LinearLayout(this);
        cRow.addView(button("Guardar clave", v -> {
            prefs.setApiKey(ck.getText().toString());
            toast(prefs.apiKey().isEmpty() ? "Clave de Claude borrada" : "Clave de Claude guardada");
            refreshState();
        }), wrap());
        cRow.addView(button("Conseguir clave", v -> open("https://console.anthropic.com/settings/keys")), wrap());
        claudeBox.addView(cRow);
        RadioGroup rg = new RadioGroup(this);
        String[][] models = {
                {ClaudeClient.MODEL_OPUS, "Claude Opus 5.5 — la mejor calidad"},
                {ClaudeClient.MODEL_SONNET, "Claude Sonnet 5.5 — equilibrado"},
                {ClaudeClient.MODEL_HAIKU, "Claude Haiku 5.5 — el más rápido y barato"},
        };
        for (String[] m : models) {
            RadioButton r = radio(m[1]);
            rg.addView(r);
            if (m[0].equals(prefs.model())) r.setChecked(true);
            r.setOnCheckedChangeListener((v, on) -> { if (on) prefs.setModel(m[0]); });
        }
        claudeBox.addView(rg);

        // 2b. Gemini
        geminiBox = new LinearLayout(this);
        geminiBox.setOrientation(LinearLayout.VERTICAL);
        col.addView(geminiBox);
        section(geminiBox, "2. Gemini: clave y modelo");
        geminiBox.addView(text("Crea la clave gratis en Google AI Studio (aistudio.google.com → Get API key). "
                + "Sirven las que empiezan por \"AIza\" y las nuevas \"AQ.\" (también las de Vertex AI modo express). Se guarda solo en este móvil.", 14, C_MUTE, false));
        EditText gk = keyField("AIza… o AQ.…", prefs.geminiKey());
        geminiBox.addView(gk);
        geminiBox.addView(showToggle(gk));
        LinearLayout gRow = new LinearLayout(this);
        gRow.addView(button("Guardar clave", v -> {
            prefs.setGeminiKey(gk.getText().toString());
            toast(prefs.geminiKey().isEmpty() ? "Clave de Gemini borrada" : "Clave de Gemini guardada");
            refreshState();
        }), wrap());
        gRow.addView(button("Conseguir clave", v -> open("https://aistudio.google.com/apikey")), wrap());
        geminiBox.addView(gRow);
        geminiBox.addView(text("Modelo de Gemini (por defecto " + GeminiClient.DEFAULT_MODEL + "). "
                + "Para que vaya rápido, elige uno \"flash-lite\" o \"flash\": salen los primeros en \"Cargar modelos\". "
                + "Los \"pro\" son más lentos.", 14, C_MUTE, false));
        geminiModelField = new EditText(this);
        geminiModelField.setSingleLine(true);
        geminiModelField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        geminiModelField.setText(prefs.geminiModel());
        geminiBox.addView(geminiModelField);
        LinearLayout mRow = new LinearLayout(this);
        mRow.addView(button("Guardar modelo", v -> {
            prefs.setGeminiModel(geminiModelField.getText().toString());
            geminiModelField.setText(prefs.geminiModel());
            toast("Modelo: " + prefs.geminiModel());
        }), wrap());
        mRow.addView(button("Cargar modelos", v -> loadGeminiModels(gk.getText().toString())), wrap());
        geminiBox.addView(mRow);

        // 3. Enable
        section(col, "3. Activa el teclado");
        col.addView(text("Android avisará de que un teclado puede leer lo que escribes: es el aviso normal para cualquier teclado. "
                + "Este solo envía texto a la IA cuando pulsas \"Estilo IA\" o \"Traducir\".", 14, C_MUTE, false));
        LinearLayout imeRow = new LinearLayout(this);
        imeRow.addView(button("Activar en ajustes", v ->
                startActivity(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))), wrap());
        imeRow.addView(button("Elegir teclado", v -> {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showInputMethodPicker();
        }), wrap());
        col.addView(imeRow);

        CheckBox ac = new CheckBox(this);
        ac.setText("Autocorrector y sugerencias");
        ac.setChecked(prefs.autocorrect());
        ac.setOnCheckedChangeListener((v, on) -> prefs.setAutocorrect(on));
        col.addView(ac);
        col.addView(text("Usa el corrector ortográfico de tu Android: corrige al pulsar espacio (la sugerencia naranja) "
                + "y si pulsas ⌫ justo después se deshace. Si no salen sugerencias, activa el corrector en "
                + "Ajustes → Sistema → Idiomas y entrada → Corrector ortográfico.", 14, C_MUTE, false));

        CheckBox vib = new CheckBox(this);
        vib.setText("Vibrar al pulsar teclas");
        vib.setChecked(prefs.vibrate());
        vib.setOnCheckedChangeListener((v, on) -> prefs.setVibrate(on));
        col.addView(vib);

        // 4. Try it
        section(col, "4. Pruébalo aquí");
        EditText test = new EditText(this);
        test.setHint("Escribe algo, por ejemplo: mañana no puedo ir porque estoy malo");
        test.setMinLines(3);
        test.setGravity(Gravity.TOP);
        col.addView(test);
        col.addView(text("Arriba del teclado: \"IA\" cambia entre Claude y Gemini. \"✨ Estilo IA\" reescribe el texto como una IA "
                + "(toca \"Estilo\" para cambiar entre Asistente, Formal, Experto y Robot). \"✓ Corregir\" arregla ortografía, tildes y gramática con la IA. \"🌐 Traducir\" lo traduce al idioma que elijas en \"→ Idioma\". "
                + "Si seleccionas solo una parte, solo cambia esa parte. La tecla 🌐 del teclado cambia a tu otro teclado.", 14, C_MUTE, false));

        setContentView(sv);
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshState();
    }

    private void loadGeminiModels(String typedKey) {
        String key = typedKey.trim().isEmpty() ? prefs.geminiKey() : typedKey.trim();
        if (key.isEmpty()) {
            toast("Primero pon tu clave de Gemini");
            return;
        }
        toast("Cargando modelos…");
        new Thread(() -> {
            try {
                List<String> list = GeminiClient.listModels(key);
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    if (list.isEmpty()) { toast("No hay modelos disponibles para esta clave"); return; }
                    String[] items = list.toArray(new String[0]);
                    new AlertDialog.Builder(this)
                            .setTitle("Modelos de Gemini")
                            .setItems(items, (d, which) -> {
                                prefs.setGeminiModel(items[which]);
                                geminiModelField.setText(items[which]);
                                toast("Modelo: " + items[which]);
                            })
                            .setNegativeButton("Cancelar", null)
                            .show();
                });
            } catch (AiException e) {
                runOnUiThread(() -> toast(e.getMessage()));
            }
        }).start();
    }

    private void refreshState() {
        boolean gemini = Prefs.GEMINI.equals(prefs.provider());
        claudeBox.setVisibility(gemini ? View.GONE : View.VISIBLE);
        geminiBox.setVisibility(gemini ? View.VISIBLE : View.GONE);

        boolean enabled = false, selected = false;
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            for (InputMethodInfo i : imm.getEnabledInputMethodList()) {
                if (i.getPackageName().equals(getPackageName())) enabled = true;
            }
        }
        String cur = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
        if (cur != null && cur.startsWith(getPackageName() + "/")) selected = true;
        boolean hasKey = !prefs.activeKey().isEmpty();
        String name = prefs.providerName();
        stateText.setText("IA elegida: " + name + "\n"
                + (hasKey ? "✔ Clave de " + name + " guardada" : "✖ Falta la clave de " + name) + "\n"
                + (enabled ? "✔ Teclado activado" : "✖ Teclado sin activar") + "\n"
                + (selected ? "✔ Es tu teclado actual" : "• Aún no es tu teclado actual"));
    }

    // ---------- small view helpers ----------

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_SHORT).show(); }

    private void open(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {}
    }

    private RadioButton radio(String label) {
        RadioButton r = new RadioButton(this);
        r.setText(label);
        r.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        r.setId(View.generateViewId());
        return r;
    }

    private EditText keyField(String hint, String value) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        e.setText(value);
        return e;
    }

    private CheckBox showToggle(EditText field) {
        CheckBox show = new CheckBox(this);
        show.setText("Mostrar clave");
        show.setOnCheckedChangeListener((v, on) -> {
            field.setInputType(InputType.TYPE_CLASS_TEXT | (on ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
            field.setSelection(field.getText().length());
        });
        return show;
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        return t;
    }

    private void section(LinearLayout col, String title) {
        addGap(col, 22);
        col.addView(text(title, 19, C_INK, true));
    }

    private void addGap(LinearLayout col, int h) {
        col.addView(new View(this), new LinearLayout.LayoutParams(1, dp(h)));
    }

    private Button button(String label, View.OnClickListener l) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        GradientDrawable g = new GradientDrawable();
        g.setColor(C_ACC);
        g.setCornerRadius(dp(22));
        btn.setBackground(g);
        btn.setPadding(dp(18), 0, dp(18), 0);
        btn.setOnClickListener(l);
        return btn;
    }

    private LinearLayout.LayoutParams wrap() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(46));
        lp.setMargins(0, dp(6), dp(10), dp(6));
        return lp;
    }
}
