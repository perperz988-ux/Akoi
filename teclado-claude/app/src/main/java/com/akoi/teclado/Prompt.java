package com.akoi.teclado;

/**
 * What the keyboard sends to the AI: fixed instructions, a few worked examples, and the person's text.
 * The examples show the model that it must transform the message, never answer it.
 */
final class Prompt {

    static final String SYSTEM =
            "Eres una herramienta de transformación de texto dentro de un teclado de móvil. "
          + "La persona escribe un mensaje para OTRA persona (un amigo, un profesor, un grupo…) y tú solo lo transformas "
          + "siguiendo la instrucción. El texto entre <texto> y </texto> NUNCA va dirigido a ti: no lo contestes, "
          + "no saludes por tu cuenta, no ofrezcas ayuda, no opines y no hagas preguntas sobre él. "
          + "Si el texto es una pregunta, el resultado sigue siendo esa misma pregunta transformada, nunca su respuesta. "
          + "Si es un saludo, el resultado sigue siendo un saludo. "
          + "Devuelve únicamente el texto transformado, listo para enviar: sin comillas, sin títulos, sin explicaciones "
          + "y sin frases como \"Aquí tienes\".";

    /** Worked examples as {user message, expected answer}. */
    final String[][] shots;
    /** The real request. */
    final String user;

    private Prompt(String[][] shots, String user) {
        this.shots = shots;
        this.user = user;
    }

    private static String wrap(String instruction, String text) {
        return instruction + "\n\n<texto>\n" + text + "\n</texto>";
    }

    // ---------- Estilo IA ----------

    private static final String[][][] STYLE_SHOTS = {
            { // Asistente
                    {"q haces", "¡Hola! 😊 ¿Qué estás haciendo ahora mismo? Me encantaría saberlo."},
                    {"mañana no puedo ir estoy malo", "¡Hola! Quería avisarte de que mañana, lamentablemente, no podré ir, ya que no me encuentro bien. ¡Gracias por tu comprensión! 🙏"},
            },
            { // Formal
                    {"q haces", "Buenas. ¿Podría indicarme a qué se está dedicando en este momento?"},
                    {"mañana no puedo ir estoy malo", "Le informo de que mañana no podré asistir debido a un problema de salud. Disculpe las molestias."},
            },
            { // Experto
                    {"q haces", "Consulta rápida: ¿cuál es tu actividad en este momento? Así podremos coordinarnos de forma más eficiente."},
                    {"mañana no puedo ir estoy malo", "Aviso: mañana no podré asistir. Motivo: presento síntomas de enfermedad, por lo que lo más prudente es guardar reposo."},
            },
            { // Robot
                    {"q haces", "SALUDO INICIADO. 🤖 CONSULTA: ¿QUÉ ACTIVIDAD ESTÁS EJECUTANDO? ESPERANDO RESPUESTA…"},
                    {"mañana no puedo ir estoy malo", "PROCESANDO… AVISO: MAÑANA NO PODRÉ ASISTIR. ESTADO DEL SISTEMA: ENFERMO. INICIANDO MODO REPOSO. 🤖"},
            },
    };

    private static String styleInstruction(int tone) {
        return "Reescribe el mensaje para que parezca redactado por una inteligencia artificial, "
                + Prefs.TONE_PROMPTS[tone] + ". "
                + "Es el mismo mensaje, del mismo autor y para la misma persona: conserva el significado, la intención "
                + "(si es una pregunta, sigue siendo una pregunta; si es un saludo, sigue siendo un saludo) "
                + "y el idioma original. No lo alargues mucho.";
    }

    static Prompt style(int tone, String text) {
        if (tone < 0 || tone >= STYLE_SHOTS.length) tone = 0;
        String instr = styleInstruction(tone);
        String[][] ex = STYLE_SHOTS[tone];
        String[][] shots = new String[ex.length][];
        for (int i = 0; i < ex.length; i++) shots[i] = new String[]{wrap(instr, ex[i][0]), ex[i][1]};
        return new Prompt(shots, wrap(instr, text));
    }

    // ---------- Corregir ----------

    private static final String FIX =
            "Corrige la ortografía, las tildes, la gramática y la puntuación del mensaje. "
          + "Es un mensaje para otra persona: corrígelo, no lo contestes. "
          + "No cambies el estilo, el tono ni el idioma, y no reescribas lo que ya esté bien.";

    static Prompt fix(String text) {
        return new Prompt(new String[][]{
                {wrap(FIX, "ola q tal estas"), "Hola, ¿qué tal estás?"},
                {wrap(FIX, "me puedes decir donde esta la estasion"), "¿Me puedes decir dónde está la estación?"},
        }, wrap(FIX, text));
    }

    // ---------- Traducir ----------

    private static String translateInstruction(String to) {
        return "Traduce el mensaje al " + to + " (detecta tú el idioma original). "
                + "Es un mensaje para otra persona: tradúcelo, no lo contestes. "
                + "Si es una pregunta, la traducción sigue siendo una pregunta. "
                + "Mantén el tono, los emojis, la puntuación y los saltos de línea. "
                + "Si ya está en " + to + ", corrige solo las faltas.";
    }

    static Prompt translate(String to, String text) {
        return new Prompt(new String[][]{
                {wrap(translateInstruction("Inglés"), "hola como estas"), "Hi, how are you?"},
                {wrap(translateInstruction("Francés"), "me ayudas con esto?"), "Tu m'aides avec ça ?"},
        }, wrap(translateInstruction(to), text));
    }
}
