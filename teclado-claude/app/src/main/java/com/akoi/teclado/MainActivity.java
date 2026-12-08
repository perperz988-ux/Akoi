package com.akoi.teclado;

import android.app.Activity;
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

/** Setup screen: API key, model, enable/select the keyboard and a box to try it. */
public class MainActivity extends Activity {

    private static final int C_ACC = Color.parseColor("#C8562F");
    private static final int C_INK = Color.parseColor("#16181C");
    private static final int C_MUTE = Color.parseColor("#5D636D");

    private Prefs prefs;
    private TextView stateText;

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

        TextView h = text("Teclado Claude", 30, C_INK, true);
        col.addView(h);
        col.addView(text("Un teclado para todas tus apps con Claude dentro: botón \"Estilo IA\" y traductor.", 16, C_MUTE, false));

        stateText = text("", 15, C_INK, true);
        stateText.setPadding(dp(14), dp(12), dp(14), dp(12));
        GradientDrawable sbg = new GradientDrawable();
        sbg.setColor(Color.WHITE);
        sbg.setCornerRadius(dp(12));
        stateText.setBackground(sbg);
        addGap(col, 16);
        col.addView(stateText);

        // 1. API key
        section(col, "1. Tu clave API de Claude");
        col.addView(text("Créala en console.anthropic.com → API Keys. Se guarda solo en este móvil.", 14, C_MUTE, false));
        EditText key = new EditText(this);
        key.setHint("sk-ant-…");
        key.setSingleLine(true);
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        key.setText(prefs.apiKey());
        col.addView(key);
        CheckBox show = new CheckBox(this);
        show.setText("Mostrar clave");
        show.setOnCheckedChangeListener((v, on) -> {
            key.setInputType(InputType.TYPE_CLASS_TEXT | (on ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
            key.setSelection(key.getText().length());
        });
        col.addView(show);
        LinearLayout keyRow = new LinearLayout(this);
        keyRow.addView(button("Guardar clave", v -> {
            prefs.setApiKey(key.getText().toString());
            Toast.makeText(this, prefs.apiKey().isEmpty() ? "Clave borrada" : "Clave guardada", Toast.LENGTH_SHORT).show();
            refreshState();
        }), wrap());
        keyRow.addView(button("Abrir la consola", v -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://console.anthropic.com/settings/keys")));
            } catch (Exception ignored) {}
        }), wrap());
        col.addView(keyRow);

        // 2. Model
        section(col, "2. Modelo");
        RadioGroup rg = new RadioGroup(this);
        String[][] models = {
                {ClaudeClient.MODEL_OPUS, "Claude Opus 5.5 — la mejor calidad"},
                {ClaudeClient.MODEL_SONNET, "Claude Sonnet 5.5 — equilibrado"},
                {ClaudeClient.MODEL_HAIKU, "Claude Haiku 5.5 — el más rápido y barato"},
        };
        for (String[] m : models) {
            RadioButton r = new RadioButton(this);
            r.setText(m[1]);
            r.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            r.setId(ViewGroup.generateViewId());
            rg.addView(r);
            if (m[0].equals(prefs.model())) r.setChecked(true);
            r.setOnCheckedChangeListener((v, on) -> { if (on) prefs.setModel(m[0]); });
        }
        col.addView(rg);

        // 3. Enable
        section(col, "3. Activa el teclado");
        col.addView(text("Android avisará de que un teclado puede leer lo que escribes: es el aviso normal para cualquier teclado. "
                + "Este solo envía texto a Claude cuando pulsas \"Estilo IA\" o \"Traducir\".", 14, C_MUTE, false));
        LinearLayout imeRow = new LinearLayout(this);
        imeRow.addView(button("Activar en ajustes", v ->
                startActivity(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))), wrap());
        imeRow.addView(button("Elegir teclado", v -> {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) imm.showInputMethodPicker();
        }), wrap());
        col.addView(imeRow);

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
        col.addView(text("Arriba del teclado: \"✨ Estilo IA\" reescribe el texto como una IA (toca \"Estilo\" para cambiar entre Asistente, Formal, Experto y Robot). "
                + "\"🌐 Traducir\" lo traduce al idioma que elijas en \"→ Idioma\". Si seleccionas solo una parte, solo cambia esa parte. "
                + "La tecla 🌐 del teclado cambia a tu otro teclado.", 14, C_MUTE, false));

        setContentView(sv);
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshState();
    }

    private void refreshState() {
        boolean enabled = false, selected = false;
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            for (InputMethodInfo i : imm.getEnabledInputMethodList()) {
                if (i.getPackageName().equals(getPackageName())) enabled = true;
            }
        }
        String cur = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
        if (cur != null && cur.startsWith(getPackageName() + "/")) selected = true;
        boolean hasKey = !prefs.apiKey().isEmpty();
        stateText.setText((hasKey ? "✔ Clave API guardada" : "✖ Falta la clave API") + "\n"
                + (enabled ? "✔ Teclado activado" : "✖ Teclado sin activar") + "\n"
                + (selected ? "✔ Es tu teclado actual" : "• Aún no es tu teclado actual"));
    }

    // ---------- small view helpers ----------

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
        col.addView(new android.view.View(this), new LinearLayout.LayoutParams(1, dp(h)));
    }

    private Button button(String label, android.view.View.OnClickListener l) {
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
