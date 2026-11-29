package com.zperswitch.emu.ui

import android.net.Uri
import android.os.Bundle
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.documentfile.provider.DocumentFile
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.R
import com.zperswitch.emu.data.GameRepository
import java.io.File
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/**
 * Lets the user provide their own legally obtained system components:
 * prod.keys / title.keys and dumped firmware (NCA files, a folder of them,
 * or a .zip). Nothing is downloaded; files are copied from where the user picks.
 */
class SystemFilesActivity : AppCompatActivity() {
    private lateinit var status: TextView
    private val io = Executors.newSingleThreadExecutor()
    private val root by lazy { File(filesDir, "zperswitch") }
    private val names by lazy { GameRepository(this) }

    private val pickKeys = FilePicker(this) { uris -> importKeys(uris) }
    private val pickFirmwareFiles = FilePicker(this) { uris -> importFirmwareFiles(uris) }
    private val pickFirmwareFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { it?.let(::importFirmwareFolder) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = Ui.screen(this, getString(R.string.system_files))
        Ui.text(col, getString(R.string.legal_notice))
        Ui.header(col, "Status")
        status = Ui.text(col, "", mono = true)
        Ui.header(col, "Keys")
        Ui.text(col, "Select prod.keys (and title.keys if you have it). You can select both at once. " +
            "The file type is detected from its contents, so the file name does not matter.")
        Ui.button(col, "Select key files…") { pickKeys.launch("Select prod.keys / title.keys", multiple = true) }
        Ui.header(col, "Firmware")
        Ui.text(col, "Select the firmware NCA files you dumped (select all of them at once), or a .zip that contains them. " +
            "Android does not allow picking the Download folder or the storage root as a folder, so use files or a sub-folder.")
        Ui.button(col, "Select firmware files (.nca or .zip)…") { pickFirmwareFiles.launch("Select firmware files", multiple = true) }
        Ui.button(col, "Select firmware sub-folder…") { pickFirmwareFolder.launch(null) }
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
        if (savedInstanceState == null && intent.getBooleanExtra(EXTRA_PICK_KEYS, false))
            pickKeys.launch("Select prod.keys / title.keys", multiple = true)
    }

    companion object {
        const val EXTRA_PICK_KEYS = "pick_keys"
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

    private fun message(title: String, body: String) {
        AlertDialog.Builder(this).setTitle(title).setMessage(body).setPositiveButton("OK", null).show()
    }

    /** prod.keys lines look like "header_key = <hex>"; title.keys lines are "<32 hex rights id> = <32 hex key>". */
    private fun classifyKeys(text: String): String? {
        val lines = text.lines().map { it.trim() }.filter { it.contains('=') }
        if (lines.isEmpty()) return null
        val rights = Regex("^[0-9a-fA-F]{32}\\s*=\\s*[0-9a-fA-F]{32}$")
        if (lines.any { it.substringBefore('=').trim().lowercase().let { k -> k == "header_key" || k.startsWith("key_area_key") || k.startsWith("master_key") || k.startsWith("titlekek") } })
            return "prod.keys"
        if (lines.count { rights.matches(it) } * 2 >= lines.size) return "title.keys"
        return null
    }

    private fun importKeys(uris: List<Uri>) {
        io.execute {
            val report = StringBuilder()
            for (uri in uris) {
                val name = names.displayName(uri)
                val text = runCatching {
                    contentResolver.openInputStream(uri)!!.use { it.readBytes().take(4 shl 20).toByteArray().toString(Charsets.UTF_8) }
                }.getOrNull()
                val kind = text?.let(::classifyKeys)
                if (text == null) { report.append("✗ $name: could not be read\n"); continue }
                if (kind == null) { report.append("✗ $name: not a prod.keys or title.keys file\n"); continue }
                File(root, "keys/$kind").apply { parentFile?.mkdirs() }.writeText(text)
                report.append("✓ $name imported as $kind\n")
            }
            runOnUiThread {
                reload()
                val st = MainActivity.parseStatus(NativeLib.systemStatus())
                if (st["header_key"] == "1" && st["firmware_present"] != "1")
                    report.append("\nNext: select your firmware files below.")
                if (report.contains("prod.keys") && st["header_key"] != "1")
                    report.append("\nWarning: prod.keys has no valid header_key, NCA/NSP/XCI cannot be opened.")
                message("Keys", report.toString().trim())
            }
        }
    }

    private fun importFirmwareFiles(uris: List<Uri>) {
        status.text = "Copying firmware…"
        io.execute {
            val dst = File(root, "firmware").apply { mkdirs() }
            var ncas = 0
            var skipped = 0
            for ((i, uri) in uris.withIndex()) {
                val name = names.displayName(uri)
                runCatching {
                    when {
                        name.endsWith(".zip", true) -> ncas += unzipNcas(uri, dst)
                        name.endsWith(".nca", true) || name.endsWith(".nca.bin", true) -> {
                            copy(uri, File(dst, name.removeSuffix(".bin")))
                            ncas++
                        }
                        else -> skipped++
                    }
                }.onFailure { skipped++ }
                if (i % 10 == 0) runOnUiThread { status.text = "Copying firmware… ${i + 1}/${uris.size}" }
            }
            runOnUiThread {
                reload()
                message("Firmware", "Copied $ncas NCA files." + if (skipped > 0) "\nSkipped $skipped files that are not .nca or .zip." else "")
            }
        }
    }

    private fun importFirmwareFolder(tree: Uri) {
        status.text = "Copying firmware…"
        io.execute {
            val files = DocumentFile.fromTreeUri(this, tree)?.listFiles()
                ?.filter { it.isFile && (it.name ?: "").let { n -> n.endsWith(".nca", true) } }.orEmpty()
            val dst = File(root, "firmware").apply { mkdirs() }
            var copied = 0
            for ((i, f) in files.withIndex()) {
                runCatching { copy(f.uri, File(dst, f.name!!)); copied++ }
                if (i % 10 == 0) runOnUiThread { status.text = "Copying firmware… ${i + 1}/${files.size}" }
            }
            runOnUiThread {
                reload()
                message("Firmware", if (files.isEmpty()) "No .nca files in that folder." else "Copied $copied NCA files.")
            }
        }
    }

    private fun copy(uri: Uri, dst: File) {
        contentResolver.openInputStream(uri)!!.use { i -> dst.outputStream().use { o -> i.copyTo(o) } }
    }

    private fun unzipNcas(uri: Uri, dst: File): Int {
        var n = 0
        contentResolver.openInputStream(uri)!!.use { raw ->
            ZipInputStream(raw).use { zip ->
                while (true) {
                    val e = zip.nextEntry ?: break
                    val base = e.name.substringAfterLast('/')
                    if (!e.isDirectory && base.endsWith(".nca", true) && !base.contains("..")) {
                        File(dst, base).outputStream().use { zip.copyTo(it) }
                        n++
                    }
                }
            }
        }
        return n
    }
}
