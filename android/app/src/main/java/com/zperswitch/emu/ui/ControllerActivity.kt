package com.zperswitch.emu.ui

import android.hardware.input.InputManager
import android.os.Bundle
import android.view.InputDevice
import android.view.KeyEvent
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.zperswitch.emu.NativeLib
import java.io.File

/** Shows connected Bluetooth/USB controllers and lets the user rebind every Switch button. */
class ControllerActivity : AppCompatActivity() {
    private lateinit var list: LinearLayout
    private lateinit var devices: TextView
    private var capturing: Int = -1
    private var dialog: AlertDialog? = null
    private val mappingFile by lazy { File(filesDir, "zperswitch/config/input.ini") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (mappingFile.exists()) NativeLib.setMapping(mappingFile.readText())
        val col = Ui.screen(this, "Controller configuration")
        Ui.header(col, "Connected controllers")
        devices = Ui.text(col)
        Ui.header(col, "Button mapping (tap to rebind)")
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(list)
        Ui.button(col, "Reset to defaults") { NativeLib.resetMapping(); persist(); render() }
        Ui.text(col, "\nAnalog sticks: left stick = AXIS_X/AXIS_Y, right stick = AXIS_Z/AXIS_RZ, " +
            "analog triggers (AXIS_LTRIGGER/RTRIGGER) act as ZL/ZR, hat axes act as the D-pad. " +
            "The on-screen touch controls are always available during emulation.")
        render()
    }

    override fun onResume() {
        super.onResume()
        val im = getSystemService(INPUT_SERVICE) as InputManager
        devices.text = im.inputDeviceIds.toList().mapNotNull { InputDevice.getDevice(it) }
            .filter { (it.sources and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD ||
                (it.sources and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK }
            .joinToString("\n") { "• ${it.name} (vendor ${"%04x".format(it.vendorId)}, product ${"%04x".format(it.productId)})" }
            .ifEmpty { "No gamepad detected. Pair a Bluetooth controller or connect one over USB." }
    }

    private fun render() {
        list.removeAllViews()
        val map = parse(NativeLib.getMapping())
        NativeLib.Btn.NAMES.forEachIndexed { idx, name ->
            val key = map.entries.firstOrNull { it.value == idx }?.key
            val label = key?.let { KeyEvent.keyCodeToString(it).removePrefix("KEYCODE_") } ?: "unbound"
            Ui.button(list, "$name  →  $label") { capture(idx, name) }
        }
    }

    private fun capture(button: Int, name: String) {
        capturing = button
        dialog = AlertDialog.Builder(this)
            .setTitle("Rebind $name")
            .setMessage("Press a button on your controller…")
            .setNegativeButton("Cancel") { _, _ -> capturing = -1 }
            .setOnKeyListener { d, code, ev ->
                if (ev.action == KeyEvent.ACTION_DOWN && code != KeyEvent.KEYCODE_BACK && capturing >= 0) {
                    NativeLib.bindKey(code, capturing)
                    capturing = -1
                    persist()
                    render()
                    d.dismiss()
                    true
                } else false
            }
            .show()
    }

    private fun persist() {
        mappingFile.parentFile?.mkdirs()
        mappingFile.writeText(NativeLib.getMapping())
    }

    private fun parse(text: String): Map<Int, Int> = text.lines().mapNotNull { l ->
        if (!l.startsWith("key.")) return@mapNotNull null
        val eq = l.indexOf('=')
        val code = l.substring(4, eq).toIntOrNull() ?: return@mapNotNull null
        code to (l.substring(eq + 1).toIntOrNull() ?: return@mapNotNull null)
    }.toMap()
}
