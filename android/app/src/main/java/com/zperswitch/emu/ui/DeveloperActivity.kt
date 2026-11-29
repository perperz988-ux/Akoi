package com.zperswitch.emu.ui

import android.os.Bundle
import android.text.InputType
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.materialswitch.MaterialSwitch
import com.zperswitch.emu.NativeLib
import java.io.File

/**
 * Developer mode: CPU debugger (registers, disassembly, step, breakpoints),
 * memory viewer, GPU debug info, instruction log, crash logs, perf counters,
 * guest output and self-test reports.
 */
class DeveloperActivity : AppCompatActivity() {
    private lateinit var regs: TextView
    private lateinit var disasm: TextView
    private lateinit var memory: TextView
    private lateinit var addr: EditText
    private lateinit var misc: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = Ui.screen(this, "Developer tools")
        Ui.text(col, "Emulation is paused while you inspect it. Use Resume to continue.")
        val ctl = Ui.row(col)
        Ui.button(ctl, "Pause") { NativeLib.pause(); refresh() }
        Ui.button(ctl, "Resume") { NativeLib.resume(); refresh() }
        Ui.button(ctl, "Step 1") { NativeLib.step(1); refresh() }
        Ui.button(ctl, "Step 100") { NativeLib.step(100); refresh() }

        Ui.header(col, "CPU registers")
        regs = Ui.text(col, mono = true, scrollable = true)
        Ui.header(col, "Disassembly at PC")
        disasm = Ui.text(col, mono = true, scrollable = true)
        val bp = Ui.row(col)
        Ui.button(bp, "Breakpoint…") { askAddress("Add breakpoint at") { NativeLib.addBreakpoint(it) } }
        Ui.button(bp, "Remove…") { askAddress("Remove breakpoint at") { NativeLib.removeBreakpoint(it) } }

        Ui.header(col, "Memory viewer")
        addr = EditText(this).apply {
            hint = "address (hex), e.g. 80000000"
            inputType = InputType.TYPE_CLASS_TEXT
            setText("80000000")
        }
        col.addView(addr)
        val mrow = Ui.row(col)
        Ui.button(mrow, "View") { showMemory() }
        Ui.button(mrow, "PC") { addr.setText(java.lang.Long.toHexString(NativeLib.programCounter())); showMemory() }
        Ui.button(mrow, "Regions") { misc("Memory regions", NativeLib.memoryRegions()) }
        memory = Ui.text(col, mono = true, scrollable = true)

        Ui.header(col, "Inspect")
        val sw = MaterialSwitch(this).apply {
            text = "Instruction logging"
            isChecked = MainActivity.parseStatus(NativeLib.getGlobalConfig())["instruction_logging"] == "1"
            setOnCheckedChangeListener { _, on -> NativeLib.setInstructionLogging(on) }
        }
        col.addView(sw)
        val r1 = Ui.row(col)
        Ui.button(r1, "Instruction log") { misc("Last instructions", NativeLib.instructionTrace(400)) }
        Ui.button(r1, "Threads") { misc("Threads", NativeLib.threads()) }
        val r2 = Ui.row(col)
        Ui.button(r2, "GPU") { misc("GPU debug information", NativeLib.gpuInfo() + "\n\n" + NativeLib.vulkanInfo()) }
        Ui.button(r2, "Perf counters") {
            val s = NativeLib.perfStats()
            misc("Performance counters", s.mapIndexed { i, v -> "${PERF_NAMES.getOrElse(i) { "#$i" }} = $v" }.joinToString("\n"))
        }
        val r3 = Ui.row(col)
        Ui.button(r3, "Emulator log") { misc("Emulator log", NativeLib.recentLog(400)) }
        Ui.button(r3, "Guest output") { misc("Guest debug output", NativeLib.guestOutput().ifEmpty { "(empty)" }) }
        val r4 = Ui.row(col)
        Ui.button(r4, "Self-test results") { misc("Self-test reports (id|pass|detail)", NativeLib.testReports().ifEmpty { "(none)" }) }
        Ui.button(r4, "Crash logs") { crashLogs() }
        misc = Ui.text(col, mono = true, scrollable = true)
        refresh()
    }

    private fun refresh() {
        regs.text = NativeLib.cpuRegisters()
        val pc = NativeLib.programCounter()
        disasm.text = NativeLib.disassemble(pc - 8 * 4, 24)
    }

    private fun showMemory() {
        val a = addr.text.toString().removePrefix("0x").toLongOrNull(16) ?: return
        memory.text = NativeLib.memoryDump(a, 512)
    }

    private fun misc(title: String, body: String) { misc.text = "== $title ==\n$body" }

    private fun crashLogs() {
        val dir = File(filesDir, "zperswitch/logs")
        val files = dir.listFiles()?.sortedByDescending { it.lastModified() }.orEmpty()
        if (files.isEmpty()) { misc("Crash logs", "(no crash logs)"); return }
        AlertDialog.Builder(this).setTitle("Crash logs")
            .setItems(files.map { it.name }.toTypedArray()) { _, i -> misc(files[i].name, files[i].readText()) }
            .show()
    }

    private fun askAddress(title: String, action: (Long) -> Unit) {
        val et = EditText(this).apply { hint = "hex address" }
        AlertDialog.Builder(this).setTitle(title).setView(et)
            .setPositiveButton("OK") { _, _ -> et.text.toString().removePrefix("0x").toLongOrNull(16)?.let(action) }
            .setNegativeButton("Cancel", null).show()
    }

    companion object {
        val PERF_NAMES = listOf("fps", "frame_ms", "emu_cpu", "gpu_usage", "gpu_valid", "gpu_ms", "guest_mips", "guest_ram",
            "app_rss", "frames", "svc_calls", "cached_blocks", "cache_hit_rate", "audio_underruns", "audio_latency_ms", "frame_max_ms")
    }
}
