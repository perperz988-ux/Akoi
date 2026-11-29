package com.zperswitch.emu.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.zperswitch.emu.NativeLib
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

data class Game(
    val uri: String,
    val title: String,
    val fileType: String,
    val location: String,
    val fileName: String,
    val titleId: String,
    val coverPath: String?,
    val lastPlayed: Long,
    val addedAt: Long,
) {
    /** Stable key used for per-game settings and save states. */
    val key: String get() = if (titleId.isNotEmpty() && titleId != "0000000000000000") titleId else sha1(uri).take(16)

    fun toJson(): JSONObject = JSONObject().apply {
        put("uri", uri); put("title", title); put("type", fileType); put("location", location)
        put("fileName", fileName); put("titleId", titleId); put("cover", coverPath ?: "")
        put("lastPlayed", lastPlayed); put("addedAt", addedAt)
    }

    companion object {
        fun fromJson(o: JSONObject) = Game(
            o.getString("uri"), o.getString("title"), o.getString("type"), o.getString("location"),
            o.optString("fileName"), o.optString("titleId"), o.optString("cover").ifEmpty { null },
            o.optLong("lastPlayed"), o.optLong("addedAt"),
        )

        fun sha1(s: String): String =
            MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}

/** Persists the user's imported games (URIs granted through the Storage Access Framework). */
class GameRepository(private val context: Context) {
    private val file = File(context.filesDir, "library.json")
    private val coverDir = File(context.filesDir, "covers").apply { mkdirs() }

    fun all(): List<Game> {
        if (!file.exists()) return emptyList()
        return try {
            val arr = JSONArray(file.readText())
            (0 until arr.length()).map { Game.fromJson(arr.getJSONObject(it)) }
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun recent(): List<Game> = all().filter { it.lastPlayed > 0 }.sortedByDescending { it.lastPlayed }

    private fun save(games: List<Game>) {
        val arr = JSONArray()
        games.forEach { arr.put(it.toJson()) }
        file.writeText(arr.toString())
    }

    /** Probes the file with the native loader and adds it. Returns the game or an error message. */
    fun import(uri: Uri): Result<Game> {
        val name = displayName(uri)
        val coverFile = File(coverDir, Game.sha1(uri.toString()) + ".jpg")
        val info = context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
            NativeLib.probeFile(pfd.fd, name, coverFile.absolutePath)
        } ?: return Result.failure(IllegalStateException("Cannot open $name"))
        val parts = info.split("\n")
        val type = parts.getOrElse(0) { "Unknown" }
        if (type == "Unknown") {
            return Result.failure(IllegalArgumentException("$name is not a supported file (NRO, NSO, NSP, XCI or NCA)."))
        }
        val game = Game(
            uri = uri.toString(),
            title = parts.getOrElse(1) { name }.ifEmpty { name },
            fileType = type,
            location = uri.path ?: uri.toString(),
            fileName = name,
            titleId = parts.getOrElse(4) { "" },
            coverPath = if (parts.getOrElse(6) { "0" } == "1") coverFile.absolutePath else null,
            lastPlayed = 0,
            addedAt = System.currentTimeMillis(),
        )
        save(all().filterNot { it.uri == game.uri } + game)
        return Result.success(game)
    }

    fun markPlayed(uri: String) {
        save(all().map { if (it.uri == uri) it.copy(lastPlayed = System.currentTimeMillis()) else it })
    }

    fun remove(uri: String) {
        val g = all().firstOrNull { it.uri == uri }
        g?.coverPath?.let { File(it).delete() }
        save(all().filterNot { it.uri == uri })
    }

    fun displayName(uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) return c.getString(0)
        }
        return uri.lastPathSegment ?: "game"
    }
}
