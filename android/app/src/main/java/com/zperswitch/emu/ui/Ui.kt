package com.zperswitch.emu.ui

import android.app.Activity
import android.graphics.Typeface
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton

/** Small helpers to build simple tool screens in code. */
object Ui {
    fun dp(a: Activity, v: Int) = (v * a.resources.displayMetrics.density).toInt()

    /** Toolbar + vertical scrolling column. Returns the column. */
    fun screen(a: AppCompatActivity, title: String): LinearLayout {
        val root = LinearLayout(a).apply { orientation = LinearLayout.VERTICAL }
        val tb = MaterialToolbar(a).apply {
            this.title = title
            setNavigationIcon(androidx.appcompat.R.drawable.abc_ic_ab_back_material)
            setNavigationOnClickListener { a.finish() }
        }
        root.addView(tb, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        val col = LinearLayout(a).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(a, 16), dp(a, 8), dp(a, 16), dp(a, 24))
        }
        val scroll = ScrollView(a).apply { addView(col) }
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        a.setContentView(root)
        return col
    }

    fun header(parent: LinearLayout, text: String): TextView = TextView(parent.context).apply {
        this.text = text
        textSize = 16f
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, 32, 0, 8)
        parent.addView(this)
    }

    fun text(parent: LinearLayout, text: String = "", mono: Boolean = false, scrollable: Boolean = false): TextView {
        val tv = TextView(parent.context).apply {
            this.text = text
            textSize = if (mono) 11f else 14f
            if (mono) typeface = Typeface.MONOSPACE
            setTextIsSelectable(true)
        }
        if (scrollable) {
            val h = HorizontalScrollView(parent.context)
            h.addView(tv)
            parent.addView(h)
        } else {
            parent.addView(tv)
        }
        return tv
    }

    fun button(parent: ViewGroup, label: String, onClick: (View) -> Unit): Button = MaterialButton(parent.context).apply {
        text = label
        setOnClickListener(onClick)
        parent.addView(this)
    }

    fun row(parent: LinearLayout): LinearLayout = LinearLayout(parent.context).apply {
        orientation = LinearLayout.HORIZONTAL
        parent.addView(this)
    }
}
