package com.zperswitch.emu.ui

import android.graphics.BitmapFactory
import android.text.format.DateUtils
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.zperswitch.emu.R
import com.zperswitch.emu.data.Game
import java.io.File

class GameAdapter(
    private val onPlay: (Game) -> Unit,
    private val onLongPress: (Game, View) -> Unit,
) : RecyclerView.Adapter<GameAdapter.VH>() {

    var games: List<Game> = emptyList()
        set(value) {
            field = value
            notifyDataSetChanged()
        }

    class VH(v: View) : RecyclerView.ViewHolder(v) {
        val cover: ImageView = v.findViewById(R.id.cover)
        val title: TextView = v.findViewById(R.id.title)
        val type: TextView = v.findViewById(R.id.type)
        val location: TextView = v.findViewById(R.id.location)
        val lastPlayed: TextView = v.findViewById(R.id.last_played)
        val play: Button = v.findViewById(R.id.play)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        VH(LayoutInflater.from(parent.context).inflate(R.layout.item_game, parent, false))

    override fun getItemCount() = games.size

    override fun onBindViewHolder(h: VH, position: Int) {
        val g = games[position]
        h.title.text = g.title
        h.type.text = buildString {
            append(g.fileType)
            if (g.titleId.isNotEmpty() && g.titleId != "0000000000000000") append(" · ").append(g.titleId.uppercase())
        }
        h.location.text = g.location
        h.lastPlayed.text = if (g.lastPlayed > 0) {
            "Last played " + DateUtils.getRelativeTimeSpanString(g.lastPlayed)
        } else {
            "Never played"
        }
        val bmp = g.coverPath?.let { if (File(it).exists()) BitmapFactory.decodeFile(it) else null }
        if (bmp != null) h.cover.setImageBitmap(bmp) else h.cover.setImageResource(R.drawable.cover_placeholder)
        h.play.setOnClickListener { onPlay(g) }
        h.itemView.setOnLongClickListener { onLongPress(g, it); true }
    }
}
