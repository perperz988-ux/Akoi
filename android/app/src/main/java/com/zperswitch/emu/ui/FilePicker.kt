package com.zperswitch.emu.ui

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

/**
 * File picking that works with any file manager. Some devices grey out files
 * with unknown extensions (.keys, .nca, .nsp, .xci) in the default picker, and
 * Android 11+ forbids picking the Download folder or the storage root as a
 * folder. ACTION_GET_CONTENT + a chooser lets the user pick any app (Files,
 * a third-party manager, ...), and multi-select is allowed when requested.
 */
class FilePicker(activity: AppCompatActivity, private val onPicked: (List<Uri>) -> Unit) {
    private val launcher: ActivityResultLauncher<Intent> =
        activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
            if (res.resultCode != Activity.RESULT_OK) return@registerForActivityResult
            val data = res.data ?: return@registerForActivityResult
            val uris = mutableListOf<Uri>()
            data.clipData?.let { clip -> for (i in 0 until clip.itemCount) uris += clip.getItemAt(i).uri }
            if (uris.isEmpty()) data.data?.let { uris += it }
            uris.forEach {
                try {
                    activity.contentResolver.takePersistableUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                } catch (_: Exception) {
                }
            }
            if (uris.isNotEmpty()) onPicked(uris)
        }

    /**
     * persistable = true: system document picker (access survives restarts; used for games,
     * which are too large to copy). Otherwise: chooser over every installed file manager
     * (used for keys / firmware, which are copied immediately).
     */
    fun launch(title: String, multiple: Boolean = false, persistable: Boolean = false) {
        val intent = if (persistable) {
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                type = "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
        } else {
            Intent.createChooser(Intent(Intent.ACTION_GET_CONTENT).apply {
                type = "*/*"
                addCategory(Intent.CATEGORY_OPENABLE)
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
            }, title)
        }
        launcher.launch(intent)
    }
}
