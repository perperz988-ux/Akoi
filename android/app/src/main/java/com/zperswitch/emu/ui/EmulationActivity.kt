package com.zperswitch.emu.ui

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.ImageButton
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.R
import java.util.concurrent.Executors

/**
 * Hosts a running emulation session: Vulkan surface, touch controls, physical
 * controller input, performance overlay, pause/save-state menu. Errors from
 * the loader or the core are shown verbatim — nothing pretends to run.
 */
class EmulationActivity : AppCompatActivity(), SurfaceHolder.Callback {
    private lateinit var perf: TextView
    private lateinit var banner: TextView
    private lateinit var touch: TouchControlsView
    private val ui = Handler(Looper.getMainLooper())
    private val loader = Executors.newSingleThreadExecutor()
    private var loaded = false
    private var userPaused = false
    private var finishedReported = false
    private var showPerf = true
    private var gameTitle = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_emulation)
        perf = findViewById(R.id.perf_overlay)
        banner = findViewById(R.id.status_banner)
        touch = findViewById(R.id.touch_controls)
        findViewById<SurfaceView>(R.id.surface).holder.addCallback(this)
        findViewById<ImageButton>(R.id.menu_button).setOnClickListener(::showMenu)
        hideSystemBars()
        val cfg = MainActivity.parseStatus(NativeLib.getGlobalConfig())
        showPerf = cfg["show_perf_overlay"] != "0"
        perf.visibility = if (showPerf) View.VISIBLE else View.GONE
        gameTitle = intent.getStringExtra(EXTRA_TITLE) ?: "Self-test"
        banner.text = "Loading $gameTitle…"
        banner.visibility = View.VISIBLE
        loader.execute { load() }
    }

    private fun load() {
        val result = if (intent.getBooleanExtra(EXTRA_SELF_TEST, false)) {
            NativeLib.loadSelfTest()
        } else {
            val uri = Uri.parse(intent.getStringExtra(EXTRA_URI))
            try {
                val pfd = contentResolver.openFileDescriptor(uri, "r")
                if (pfd == null) "ERR:io:Cannot open file" else NativeLib.loadGame(
                    pfd.detachFd(), intent.getStringExtra(EXTRA_NAME) ?: "game", intent.getStringExtra(EXTRA_KEY) ?: "")
            } catch (e: Exception) {
                "ERR:io:Cannot open file: ${e.message}. The file may have moved; re-add it to the library."
            }
        }
        runOnUiThread {
            if (result != "OK") {
                val parts = result.split(":", limit = 3)
                val msg = parts.getOrElse(2) { result }
                AlertDialog.Builder(this)
                    .setTitle(if (parts.getOrNull(1) == "missing system components") "System files required" else "Cannot start")
                    .setMessage(msg)
                    .setPositiveButton("OK") { _, _ -> finish() }
                    .setNeutralButton("System files") { _, _ ->
                        startActivity(Intent(this, SystemFilesActivity::class.java)); finish()
                    }
                    .setCancelable(false)
                    .show()
                return@runOnUiThread
            }
            loaded = true
            NativeLib.start()
            banner.visibility = View.GONE
            ui.post(tick)
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            if (isFinishing) return
            val s = NativeLib.perfStats()
            if (showPerf) {
                perf.text = String.format(
                    "FPS %5.1f  frame %5.2f ms (max %5.1f)\nCPU %3.0f%%  GPU %s\nRAM guest %s / app %s\nguest %.1f MIPS  blocks %d  hit %.0f%%",
                    s[0], s[1], s[15], s[2] * 100,
                    if (s[4] > 0) String.format("%3.0f%% (%.2f ms)", s[3] * 100, s[5]) else "n/a",
                    mb(s[7]), mb(s[8]), s[6], s[11].toLong(), s[12] * 100)
            }
            val err = NativeLib.presenterError()
            if (err.isNotEmpty()) { banner.text = err; banner.visibility = View.VISIBLE }
            when (NativeLib.state()) {
                NativeLib.STATE_CRASHED -> reportEnd(true)
                NativeLib.STATE_EXITED -> reportEnd(false)
            }
            ui.postDelayed(this, 500)
        }
    }

    private fun mb(b: Double) = String.format("%.0f MB", b / (1024 * 1024))

    private fun reportEnd(crashed: Boolean) {
        if (finishedReported) return
        finishedReported = true
        if (!crashed) {
            Toast.makeText(this, "$gameTitle exited", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        val msg = NativeLib.statusMessage() + "\n\nCrash log: " + NativeLib.crashLogPath()
        AlertDialog.Builder(this)
            .setTitle("Emulation stopped")
            .setMessage(msg)
            .setPositiveButton("Close") { _, _ -> finish() }
            .setNeutralButton("Developer tools") { _, _ -> startActivity(Intent(this, DeveloperActivity::class.java)); finish() }
            .setCancelable(false)
            .show()
    }

    private fun showMenu(anchor: View) {
        PopupMenu(this, anchor).apply {
            menu.add(if (userPaused) "Resume" else "Pause").setOnMenuItemClickListener {
                userPaused = !userPaused
                if (userPaused) NativeLib.pause() else NativeLib.resume()
                true
            }
            for (slot in 0..2) {
                menu.add("Save state ${slot + 1}").setOnMenuItemClickListener { stateOp(slot, true); true }
                menu.add("Load state ${slot + 1}").setOnMenuItemClickListener { stateOp(slot, false); true }
            }
            menu.add(if (touch.controlsVisible) "Hide touch controls" else "Show touch controls").setOnMenuItemClickListener {
                touch.controlsVisible = !touch.controlsVisible; true
            }
            menu.add("Developer tools (pauses)").setOnMenuItemClickListener {
                NativeLib.pause(); userPaused = true
                startActivity(Intent(this@EmulationActivity, DeveloperActivity::class.java)); true
            }
            menu.add("Stop").setOnMenuItemClickListener { finish(); true }
            show()
        }
    }

    private fun stateOp(slot: Int, save: Boolean) {
        val wasPaused = userPaused
        NativeLib.pause()
        val err = if (save) NativeLib.saveState(slot) else NativeLib.loadState(slot)
        if (!wasPaused) NativeLib.resume()
        Toast.makeText(this, if (err.isEmpty()) (if (save) "State saved" else "State loaded") else err, Toast.LENGTH_SHORT).show()
    }

    // ---- surface ----
    override fun surfaceCreated(holder: SurfaceHolder) {}
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = NativeLib.surfaceChanged(holder.surface)
    override fun surfaceDestroyed(holder: SurfaceHolder) = NativeLib.surfaceDestroyed()

    // ---- physical controllers (Bluetooth / USB both arrive here) ----
    private fun isGamepad(e: KeyEvent) = (e.source and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD ||
        (e.source and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK ||
        (e.source and InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD ||
        (e.source and InputDevice.SOURCE_KEYBOARD) == InputDevice.SOURCE_KEYBOARD

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_VOLUME_UP ||
            event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || !isGamepad(event)) return super.dispatchKeyEvent(event)
        when (event.action) {
            KeyEvent.ACTION_DOWN -> if (event.repeatCount == 0) NativeLib.onKey(event.keyCode, true)
            KeyEvent.ACTION_UP -> NativeLib.onKey(event.keyCode, false)
        }
        return true
    }

    override fun dispatchGenericMotionEvent(e: MotionEvent): Boolean {
        if ((e.source and InputDevice.SOURCE_JOYSTICK) != InputDevice.SOURCE_JOYSTICK || e.action != MotionEvent.ACTION_MOVE)
            return super.dispatchGenericMotionEvent(e)
        for (axis in AXES) NativeLib.onAxis(axis, e.getAxisValue(axis))
        return true
    }

    override fun onPause() {
        super.onPause()
        if (loaded) NativeLib.pause()
    }

    override fun onResume() {
        super.onResume()
        if (loaded && !userPaused) NativeLib.resume()
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        if (isFinishing) NativeLib.stop()
        super.onDestroy()
    }

    private fun hideSystemBars() {
        window.insetsController?.let {
            it.hide(WindowInsets.Type.systemBars())
            it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    companion object {
        const val EXTRA_URI = "uri"
        const val EXTRA_NAME = "name"
        const val EXTRA_KEY = "key"
        const val EXTRA_TITLE = "title"
        const val EXTRA_SELF_TEST = "self_test"
        private val AXES = intArrayOf(
            MotionEvent.AXIS_X, MotionEvent.AXIS_Y, MotionEvent.AXIS_Z, MotionEvent.AXIS_RZ,
            MotionEvent.AXIS_LTRIGGER, MotionEvent.AXIS_RTRIGGER, MotionEvent.AXIS_HAT_X, MotionEvent.AXIS_HAT_Y,
        )
    }
}
