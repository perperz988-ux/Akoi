package com.zperswitch.emu.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import com.zperswitch.emu.NativeLib
import com.zperswitch.emu.NativeLib.Btn
import kotlin.math.hypot
import kotlin.math.min

/**
 * On-screen controller: left analog stick, D-pad, ABXY, shoulder/trigger buttons, +/-.
 * Multi-touch; every pointer is tracked independently and mapped to Switch HID buttons.
 */
class TouchControlsView @JvmOverloads constructor(ctx: Context, attrs: AttributeSet? = null) : View(ctx, attrs) {
    private data class Pad(val button: Int, var cx: Float = 0f, var cy: Float = 0f, var r: Float = 0f, val label: String)

    private val pads = listOf(
        Pad(Btn.A, label = "A"), Pad(Btn.B, label = "B"), Pad(Btn.X, label = "X"), Pad(Btn.Y, label = "Y"),
        Pad(Btn.UP, label = "▲"), Pad(Btn.DOWN, label = "▼"), Pad(Btn.LEFT, label = "◀"), Pad(Btn.RIGHT, label = "▶"),
        Pad(Btn.L, label = "L"), Pad(Btn.R, label = "R"), Pad(Btn.ZL, label = "ZL"), Pad(Btn.ZR, label = "ZR"),
        Pad(Btn.PLUS, label = "+"), Pad(Btn.MINUS, label = "−"),
    )
    private var stickCx = 0f
    private var stickCy = 0f
    private var stickR = 0f
    private var stickPointer = -1
    private var knobX = 0f
    private var knobY = 0f
    private val pointerButtons = HashMap<Int, Int>()
    private val pressed = HashSet<Int>()

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(70, 255, 255, 255) }
    private val fillPressed = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(150, 61, 90, 254) }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(200, 255, 255, 255); textAlign = Paint.Align.CENTER
    }

    var controlsVisible = true
        set(v) { field = v; invalidate() }

    override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) {
        val u = min(w, h) / 9f
        textPaint.textSize = u * 0.45f
        // Face buttons (right)
        val fx = w - u * 2.2f
        val fy = h - u * 2.6f
        place(Btn.A, fx + u, fy, u * 0.55f); place(Btn.B, fx, fy + u, u * 0.55f)
        place(Btn.X, fx, fy - u, u * 0.55f); place(Btn.Y, fx - u, fy, u * 0.55f)
        // D-pad (left bottom)
        val dx = u * 4.2f
        val dy = h - u * 1.6f
        place(Btn.UP, dx, dy - u * 0.85f, u * 0.45f); place(Btn.DOWN, dx, dy + u * 0.85f, u * 0.45f)
        place(Btn.LEFT, dx - u * 0.85f, dy, u * 0.45f); place(Btn.RIGHT, dx + u * 0.85f, dy, u * 0.45f)
        // Stick (left)
        stickCx = u * 1.9f; stickCy = h - u * 3.4f; stickR = u * 1.2f
        knobX = stickCx; knobY = stickCy
        // Shoulders
        place(Btn.L, u * 1.2f, u * 1.1f, u * 0.5f); place(Btn.ZL, u * 1.2f, u * 2.3f, u * 0.5f)
        place(Btn.R, w - u * 1.2f, u * 1.1f, u * 0.5f); place(Btn.ZR, w - u * 1.2f, u * 2.3f, u * 0.5f)
        place(Btn.MINUS, w / 2f - u, h - u * 0.7f, u * 0.4f); place(Btn.PLUS, w / 2f + u, h - u * 0.7f, u * 0.4f)
    }

    private fun place(b: Int, x: Float, y: Float, r: Float) {
        pads.first { it.button == b }.apply { cx = x; cy = y; this.r = r }
    }

    override fun onDraw(canvas: Canvas) {
        if (!controlsVisible) return
        canvas.drawCircle(stickCx, stickCy, stickR, fill)
        canvas.drawCircle(knobX, knobY, stickR * 0.45f, if (stickPointer >= 0) fillPressed else fill)
        for (p in pads) {
            canvas.drawCircle(p.cx, p.cy, p.r, if (p.button in pressed) fillPressed else fill)
            canvas.drawText(p.label, p.cx, p.cy + textPaint.textSize / 3, textPaint)
        }
    }

    private fun hit(x: Float, y: Float): Int? =
        pads.firstOrNull { hypot(x - it.cx, y - it.cy) <= it.r * 1.25f }?.button

    private fun updateStick(x: Float, y: Float) {
        var dx = x - stickCx
        var dy = y - stickCy
        val len = hypot(dx, dy)
        if (len > stickR) { dx = dx / len * stickR; dy = dy / len * stickR }
        knobX = stickCx + dx; knobY = stickCy + dy
        NativeLib.setStick(0, dx / stickR)
        NativeLib.setStick(1, -dy / stickR)
    }

    private fun release(pointerId: Int) {
        if (pointerId == stickPointer) {
            stickPointer = -1
            knobX = stickCx; knobY = stickCy
            NativeLib.setStick(0, 0f); NativeLib.setStick(1, 0f)
        }
        pointerButtons.remove(pointerId)?.let { b ->
            if (!pointerButtons.containsValue(b)) { pressed.remove(b); NativeLib.setButton(b, false) }
        }
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (!controlsVisible) return false
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                val i = e.actionIndex
                val id = e.getPointerId(i)
                val x = e.getX(i)
                val y = e.getY(i)
                if (hypot(x - stickCx, y - stickCy) <= stickR * 1.3f && stickPointer < 0) {
                    stickPointer = id
                    updateStick(x, y)
                } else {
                    hit(x, y)?.let { b ->
                        pointerButtons[id] = b
                        pressed.add(b)
                        NativeLib.setButton(b, true)
                    }
                }
            }
            MotionEvent.ACTION_MOVE -> {
                for (i in 0 until e.pointerCount) {
                    val id = e.getPointerId(i)
                    if (id == stickPointer) { updateStick(e.getX(i), e.getY(i)); continue }
                    val now = hit(e.getX(i), e.getY(i))
                    val before = pointerButtons[id]
                    if (now != before) {
                        release(id)
                        if (now != null) { pointerButtons[id] = now; pressed.add(now); NativeLib.setButton(now, true) }
                    }
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> release(e.getPointerId(e.actionIndex))
            MotionEvent.ACTION_CANCEL -> pointerButtons.keys.toList().forEach(::release).also { release(stickPointer) }
        }
        invalidate()
        return true
    }
}
