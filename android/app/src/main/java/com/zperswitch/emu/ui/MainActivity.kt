package com.zperswitch.emu.ui

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.floatingactionbutton.ExtendedFloatingActionButton
import com.google.android.material.tabs.TabLayout
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.R
import com.zperswitch.emu.data.Game
import com.zperswitch.emu.data.GameRepository
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private lateinit var repo: GameRepository
    private lateinit var adapter: GameAdapter
    private lateinit var tabs: TabLayout
    private lateinit var empty: TextView
    private lateinit var status: TextView
    private val io = Executors.newSingleThreadExecutor()

    private val pickGame = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        try {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
        }
        io.execute {
            val r = repo.import(uri)
            runOnUiThread {
                r.onSuccess { Toast.makeText(this, "Added ${it.title} (${it.fileType})", Toast.LENGTH_SHORT).show() }
                r.onFailure { AlertDialog.Builder(this).setTitle("Cannot add file").setMessage(it.message).setPositiveButton("OK", null).show() }
                refresh()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        repo = GameRepository(this)
        val toolbar = findViewById<MaterialToolbar>(R.id.toolbar)
        toolbar.inflateMenu(R.menu.main)
        toolbar.setOnMenuItemClickListener {
            when (it.itemId) {
                R.id.menu_self_test -> startActivity(Intent(this, EmulationActivity::class.java).putExtra(EmulationActivity.EXTRA_SELF_TEST, true))
                R.id.menu_system_files -> startActivity(Intent(this, SystemFilesActivity::class.java))
                R.id.menu_settings -> startActivity(Intent(this, SettingsActivity::class.java))
                R.id.menu_controllers -> startActivity(Intent(this, ControllerActivity::class.java))
                R.id.menu_performance -> startActivity(Intent(this, PerformanceActivity::class.java))
                R.id.menu_developer -> startActivity(Intent(this, DeveloperActivity::class.java))
            }
            true
        }
        tabs = findViewById(R.id.tabs)
        tabs.addTab(tabs.newTab().setText(R.string.library))
        tabs.addTab(tabs.newTab().setText(R.string.recent))
        tabs.addOnTabSelectedListener(object : TabLayout.OnTabSelectedListener {
            override fun onTabSelected(tab: TabLayout.Tab) = refresh()
            override fun onTabUnselected(tab: TabLayout.Tab) {}
            override fun onTabReselected(tab: TabLayout.Tab) {}
        })
        empty = findViewById(R.id.empty)
        status = findViewById(R.id.system_status)
        status.setOnClickListener { startActivity(Intent(this, SystemFilesActivity::class.java)) }
        adapter = GameAdapter(onPlay = ::play, onLongPress = ::gameMenu)
        findViewById<RecyclerView>(R.id.games).apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            adapter = this@MainActivity.adapter
        }
        findViewById<ExtendedFloatingActionButton>(R.id.add_game).setOnClickListener {
            pickGame.launch(arrayOf("*/*"))
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun refresh() {
        val list = if (tabs.selectedTabPosition == 1) repo.recent() else repo.all().sortedBy { it.title.lowercase() }
        adapter.games = list
        empty.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
        val st = parseStatus(NativeLib.systemStatus())
        val keys = if (st["header_key"] == "1") "prod.keys ✓ (${st["keys"]} keys)" else "prod.keys missing"
        val fw = if (st["firmware_present"] == "1") "firmware ✓ (${st["firmware_summary"]})" else "firmware missing"
        status.text = "System files: $keys · $fw · title.keys ${st["title_keys"]}\n" +
            "Homebrew (NRO) runs without them. Tap to manage."
    }

    private fun play(g: Game) {
        repo.markPlayed(g.uri)
        startActivity(Intent(this, EmulationActivity::class.java)
            .putExtra(EmulationActivity.EXTRA_URI, g.uri)
            .putExtra(EmulationActivity.EXTRA_NAME, g.fileName)
            .putExtra(EmulationActivity.EXTRA_KEY, g.key)
            .putExtra(EmulationActivity.EXTRA_TITLE, g.title))
    }

    private fun gameMenu(g: Game, anchor: View) {
        PopupMenu(this, anchor).apply {
            menu.add("Per-game settings").setOnMenuItemClickListener {
                startActivity(Intent(this@MainActivity, SettingsActivity::class.java)
                    .putExtra(SettingsActivity.EXTRA_GAME_KEY, g.key).putExtra(SettingsActivity.EXTRA_GAME_TITLE, g.title))
                true
            }
            menu.add("Remove from library").setOnMenuItemClickListener {
                repo.remove(g.uri)
                refresh()
                true
            }
            show()
        }
    }

    companion object {
        fun parseStatus(s: String): Map<String, String> =
            s.lines().mapNotNull { l -> l.indexOf('=').takeIf { it > 0 }?.let { l.substring(0, it) to l.substring(it + 1) } }.toMap()
    }
}
