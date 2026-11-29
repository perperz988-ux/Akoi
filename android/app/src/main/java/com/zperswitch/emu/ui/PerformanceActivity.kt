package com.zperswitch.emu.ui

import android.app.ActivityManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.zperswitch.emu.NativeLib

/** Live performance counters of the current (or last) session plus device information. */
class PerformanceActivity : AppCompatActivity() {
    private lateinit var stats: TextView
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = Ui.screen(this, "Performance monitor")
        Ui.header(col, "Emulation")
        stats = Ui.text(col, "", mono = true)
        Ui.header(col, "Device")
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        Ui.text(col, "Model: ${Build.MANUFACTURER} ${Build.MODEL}\nSoC: ${if (Build.VERSION.SDK_INT >= 31) Build.SOC_MODEL else "?"}\n" +
            "ABIs: ${Build.SUPPORTED_ABIS.joinToString()}\nCPU cores: ${Runtime.getRuntime().availableProcessors()}\n" +
            "RAM: ${mi.totalMem / (1 shl 20)} MB total, ${mi.availMem / (1 shl 20)} MB available\nAndroid ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})", mono = true)
        Ui.header(col, "Vulkan")
        Ui.text(col, NativeLib.vulkanInfo(), mono = true)
        Ui.text(col, "\nGPU usage is derived from Vulkan timestamp queries around the presentation work divided by the frame " +
            "interval; Android does not expose system-wide GPU utilisation to apps.")
    }

    private val tick = object : Runnable {
        override fun run() {
            val s = NativeLib.perfStats()
            val state = listOf("idle", "loaded", "running", "paused", "exited", "crashed").getOrElse(NativeLib.state()) { "?" }
            stats.text = String.format(
                "state         %s\nFPS           %.1f\nframe time    %.2f ms (max %.2f)\nCPU (emu thr) %.0f %%\nGPU           %s\n" +
                    "guest RAM     %.1f MB\napp RSS       %.1f MB\nguest MIPS    %.1f\nframes        %d\nSVC calls     %d\n" +
                    "cached blocks %d (hit %.1f %%)\naudio         %d underruns, %.1f ms buffer",
                state, s[0], s[1], s[15], s[2] * 100,
                if (s[4] > 0) String.format("%.0f %% (%.2f ms/frame)", s[3] * 100, s[5]) else "n/a (no frame presented yet)",
                s[7] / 1048576, s[8] / 1048576, s[6], s[9].toLong(), s[10].toLong(), s[11].toLong(), s[12] * 100,
                s[13].toLong(), s[14])
            handler.postDelayed(this, 500)
        }
    }

    override fun onResume() { super.onResume(); handler.post(tick) }
    override fun onPause() { handler.removeCallbacks(tick); super.onPause() }
}
