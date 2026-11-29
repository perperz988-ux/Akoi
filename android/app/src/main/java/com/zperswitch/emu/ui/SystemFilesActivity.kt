package com.zperswitch.emu.ui

import android.net.Uri
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.documentfile.provider.DocumentFile
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.R
import java.io.File
import java.util.concurrent.Executors

/**
 * Lets the user provide their own legally obtained system components:
 * prod.keys / title.keys and a dumped firmware folder (NCAs). Nothing is
 * downloaded; files are copied from the location the user picks.
 */
class SystemFilesActivity : AppCompatActivity() {
    private lateinit var status: TextView
    private val io = Executors.newSingleThreadExecutor()
    private val root by lazy { File(filesDir, "zperswitch") }

    private val pickProdKeys = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let { copyKey(it, "prod.keys") } }
    private val pickTitleKeys = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let { copyKey(it, "title.keys") } }
    private val pickFirmware = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { it?.let(::copyFirmware) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = Ui.screen(this, getString(R.string.system_files))
        Ui.text(col, getString(R.string.legal_notice))
        Ui.header(col, "Status")
        status = Ui.text(col, "", mono = true)
        Ui.header(col, "Keys")
        Ui.text(col, "prod.keys is required for NCA / NSP / XCI. title.keys is needed for titles with a rights ID.")
        Ui.button(col, "Import prod.keys…") { pickProdKeys.launch(arrayOf("*/*")) }
        Ui.button(col, "Import title.keys…") { pickTitleKeys.launch(arrayOf("*/*")) }
        Ui.header(col, "Firmware")
        Ui.text(col, "Pick the folder that contains the firmware NCA files you dumped from your console.")
        Ui.button(col, "Import firmware folder…") { pickFirmware.launch(null) }
        Ui.header(col, "Remove")
        Ui.button(col, "Delete imported keys") {
            File(root, "keys").listFiles()?.forEach { it.delete() }
            reload()
        }
        Ui.button(col, "Delete imported firmware") {
            File(root, "firmware").listFiles()?.forEach { it.delete() }
            reload()
        }
        reload()
    }

    private fun reload() {
        NativeLib.reloadSystemFiles()
        val st = MainActivity.parseStatus(NativeLib.systemStatus())
        status.text = buildString {
            append("prod.keys:   ").append(if (st["header_key"] == "1") "present (${st["keys"]} keys)" else "MISSING").append('\n')
            append("title.keys:  ").append(st["title_keys"]).append(" entries\n")
            append("firmware:    ").append(st["firmware_summary"]).append('\n')
            append("data folder: ").append(st["data_root"])
        }
    }

    private fun copyKey(uri: Uri, name: String) {
        io.execute {
            val ok = runCatching {
                val dst = File(root, "keys/$name").apply { parentFile?.mkdirs() }
                contentResolver.openInputStream(uri)!!.use { i -> dst.outputStream().use { o -> i.copyTo(o) } }
            }.isSuccess
            runOnUiThread {
                Toast.makeText(this, if (ok) "$name imported" else "Could not read $name", Toast.LENGTH_SHORT).show()
                reload()
            }
        }
    }

    private fun copyFirmware(tree: Uri) {
        status.text = "Copying firmware…"
        io.execute {
            val dir = DocumentFile.fromTreeUri(this, tree)
            val files = dir?.listFiles()?.filter { it.isFile && (it.name ?: "").endsWith(".nca", ignoreCase = true) }.orEmpty()
            val dstDir = File(root, "firmware").apply { mkdirs() }
            var copied = 0
            for ((i, f) in files.withIndex()) {
                runCatching {
                    contentResolver.openInputStream(f.uri)!!.use { inp -> File(dstDir, f.name!!).outputStream().use { inp.copyTo(it) } }
                    copied++
                }
                if (i % 10 == 0) runOnUiThread { status.text = "Copying firmware… ${i + 1}/${files.size}" }
            }
            runOnUiThread {
                Toast.makeText(this, if (files.isEmpty()) "No .nca files in that folder" else "Copied $copied NCA files", Toast.LENGTH_LONG).show()
                reload()
            }
        }
    }
}
