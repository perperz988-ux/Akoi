package com.zperswitch.emu

import android.view.Surface

/** JNI surface of the C++ emulator core (see android/jni_bridge.cpp). */
object NativeLib {
    // Mirrors zp::EmuState
    const val STATE_IDLE = 0
    const val STATE_LOADED = 1
    const val STATE_RUNNING = 2
    const val STATE_PAUSED = 3
    const val STATE_EXITED = 4
    const val STATE_CRASHED = 5

    external fun init(dataRoot: String): Boolean
    external fun systemStatus(): String
    external fun reloadSystemFiles()
    external fun probeFile(fd: Int, name: String, iconPath: String): String
    external fun loadGame(fd: Int, name: String, gameKey: String): String
    external fun loadSelfTest(): String
    external fun start(): Boolean
    external fun pause()
    external fun resume()
    external fun stop()
    external fun state(): Int
    external fun statusMessage(): String
    external fun crashLogPath(): String

    external fun surfaceChanged(surface: Surface)
    external fun surfaceDestroyed()
    external fun presenterError(): String
    external fun vulkanInfo(): String

    external fun getGlobalConfig(): String
    external fun setGlobalConfig(text: String)
    external fun gameConfigPath(key: String): String

    external fun onKey(keyCode: Int, down: Boolean)
    external fun onAxis(axis: Int, value: Float)
    external fun setButton(button: Int, down: Boolean)
    external fun setStick(axis: Int, value: Float)
    external fun setTouch(active: Boolean, x: Int, y: Int)
    external fun getMapping(): String
    external fun setMapping(text: String): Boolean
    external fun bindKey(keyCode: Int, button: Int)
    external fun resetMapping()

    external fun perfStats(): DoubleArray

    external fun cpuRegisters(): String
    external fun programCounter(): Long
    external fun disassemble(addr: Long, count: Int): String
    external fun memoryDump(addr: Long, size: Int): String
    external fun memoryRegions(): String
    external fun threads(): String
    external fun instructionTrace(max: Int): String
    external fun gpuInfo(): String
    external fun setInstructionLogging(on: Boolean)
    external fun step(count: Int): Boolean
    external fun addBreakpoint(addr: Long)
    external fun removeBreakpoint(addr: Long)
    external fun recentLog(lines: Int): String
    external fun guestOutput(): String
    external fun testReports(): String

    external fun saveState(slot: Int): String
    external fun loadState(slot: Int): String

    /** Switch HID button bit indices (zp::input::Button). */
    object Btn {
        const val A = 0; const val B = 1; const val X = 2; const val Y = 3
        const val LSTICK = 4; const val RSTICK = 5; const val L = 6; const val R = 7
        const val ZL = 8; const val ZR = 9; const val PLUS = 10; const val MINUS = 11
        const val LEFT = 12; const val UP = 13; const val RIGHT = 14; const val DOWN = 15
        val NAMES = listOf("A", "B", "X", "Y", "L-Stick", "R-Stick", "L", "R", "ZL", "ZR",
            "Plus", "Minus", "D-Left", "D-Up", "D-Right", "D-Down")
    }
}
