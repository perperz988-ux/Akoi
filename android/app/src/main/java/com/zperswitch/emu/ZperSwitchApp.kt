package com.zperswitch.emu

import android.app.Application
import java.io.File

class ZperSwitchApp : Application() {
    override fun onCreate() {
        super.onCreate()
        System.loadLibrary("zperswitch")
        val root = dataRoot(this)
        NativeLib.init(root.absolutePath)
        File(root, "config/input.ini").takeIf { it.exists() }?.let { NativeLib.setMapping(it.readText()) }
    }

    companion object {
        fun dataRoot(app: Application): File = File(app.filesDir, "zperswitch").apply { mkdirs() }
    }
}
