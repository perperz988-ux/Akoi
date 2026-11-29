package com.zperswitch.emu.ui

import android.content.SharedPreferences
import android.os.Bundle
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.preference.PreferenceFragmentCompat
import androidx.preference.PreferenceManager
import com.google.android.material.appbar.MaterialToolbar
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.R
import java.io.File

/**
 * Global settings, or per-game overrides when started with EXTRA_GAME_KEY.
 * Preference keys equal the native config keys (core/config.cpp).
 */
class SettingsActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val gameKey = intent.getStringExtra(EXTRA_GAME_KEY)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(MaterialToolbar(this).apply {
            title = if (gameKey == null) getString(R.string.settings) else "Settings: ${intent.getStringExtra(EXTRA_GAME_TITLE)}"
            subtitle = if (gameKey == null) "Global" else "Per-game overrides"
            setNavigationIcon(androidx.appcompat.R.drawable.abc_ic_ab_back_material)
            setNavigationOnClickListener { finish() }
        })
        val container = FrameLayout(this).apply { id = R.id.settings_container }
        root.addView(container, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        if (savedInstanceState == null) {
            supportFragmentManager.beginTransaction()
                .replace(R.id.settings_container, SettingsFragment.create(gameKey))
                .commit()
        }
    }

    class SettingsFragment : PreferenceFragmentCompat(), SharedPreferences.OnSharedPreferenceChangeListener {
        private val gameKey get() = arguments?.getString(EXTRA_GAME_KEY)

        override fun onCreatePreferences(savedInstanceState: Bundle?, rootKey: String?) {
            gameKey?.let { preferenceManager.sharedPreferencesName = "game_$it" }
            setPreferencesFromResource(R.xml.settings, rootKey)
            if (gameKey == null) seedFromNative()
        }

        /** Make the UI reflect the native config file (source of truth). */
        private fun seedFromNative() {
            val cfg = MainActivity.parseStatus(NativeLib.getGlobalConfig())
            val e = preferenceManager.sharedPreferences!!.edit()
            for ((k, v) in cfg) {
                when (k) {
                    in BOOL_KEYS -> e.putBoolean(k, v == "1")
                    "audio_volume" -> e.putInt(k, v.toIntOrNull() ?: 100)
                    else -> e.putString(k, v.trimEnd('0').trimEnd('.').ifEmpty { "0" })
                }
            }
            e.apply()
        }

        override fun onResume() {
            super.onResume()
            preferenceManager.sharedPreferences!!.registerOnSharedPreferenceChangeListener(this)
        }

        override fun onPause() {
            preferenceManager.sharedPreferences!!.unregisterOnSharedPreferenceChangeListener(this)
            super.onPause()
        }

        override fun onSharedPreferenceChanged(prefs: SharedPreferences, key: String?) {
            val text = serialize(prefs)
            val gk = gameKey
            if (gk == null) NativeLib.setGlobalConfig(text)
            else File(NativeLib.gameConfigPath(gk)).apply { parentFile?.mkdirs() }.writeText(text)
        }

        private fun serialize(prefs: SharedPreferences): String = buildString {
            for ((k, v) in prefs.all) {
                val value = when (v) {
                    is Boolean -> if (v) "1" else "0"
                    else -> v.toString()
                }
                append(k).append('=').append(value).append('\n')
            }
        }

        companion object {
            fun create(gameKey: String?) = SettingsFragment().apply {
                arguments = Bundle().apply { gameKey?.let { putString(EXTRA_GAME_KEY, it) } }
            }
        }
    }

    companion object {
        const val EXTRA_GAME_KEY = "game_key"
        const val EXTRA_GAME_TITLE = "game_title"
        val BOOL_KEYS = setOf("vsync", "shader_cache", "vulkan_validation", "vulkan_mailbox", "audio_enabled",
            "show_perf_overlay", "developer_mode", "instruction_logging")
    }
}
