package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.ExitBadge
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.ext.ringedCircle
import id.shiorilabs.commute.core.ui.ext.tint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Fixed
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.feature.station.api.R
import id.shiorilabs.commute.feature.station.domain.CarPositionReason
import id.shiorilabs.commute.feature.station.domain.CarThird
import id.shiorilabs.commute.feature.station.domain.WomenOnlyCars
import id.shiorilabs.commute.feature.station.domain.carPositionReason
import id.shiorilabs.commute.feature.station.domain.womenOnlyCars
import java.time.Instant

/*
 * Where on the train to board so the way out, or the next train, is close: the web's
 * `fare-sheet/car-position-hint.tsx` and `car-position-train.tsx`. Keep them in step.
 */

/** Back to front: positions are relative to the way the train runs, drawn to the right. */
private val THIRDS = listOf(
    CarThird.BACK to R.string.car_position_back,
    CarThird.MIDDLE to R.string.car_position_middle,
    CarThird.FRONT to R.string.car_position_front,
)

/** One line the next train may be: its code and colour, for its roundel, and its name. */
data class NextLine(val code: String, val color: String, val name: String)

/** The train changed to. [sameLine] as the one boarded: then its name tells nothing. */
data class NextTrain(val operator: String, val lines: List<NextLine>, val sameLine: Boolean)

/** [carPosition] and [carPositionFor] are the ride's, as the API gives them; draws nothing without a car to advise. */
@Composable
fun CarPositionHint(
    carPosition: Int?,
    carPositionFor: String?,
    operator: String,
    departureAt: Instant?,
    arrivalAt: Instant?,
    next: NextTrain?,
    color: Color,
    modifier: Modifier = Modifier,
) {
    val mask = carPosition ?: return
    val lit = THIRDS.indices.filter { mask and THIRDS[it].first != 0 }
    if (lit.isEmpty()) return
    val reason = carPositionReason(carPositionFor)
    val nextLines = next?.lines.orEmpty()
    val womenOnly = womenOnlyCars(operator, mask, departureAt, arrivalAt)
    val stroke = color.lineStroke()
    val spoken = spokenHint(lit, reason, next)

    Column(modifier) {
        Column(
            Modifier
                .widthIn(max = 240.dp)
                .fillMaxWidth()
                .clearAndSetSemantics { contentDescription = spoken },
        ) {
            // What the spot is close to, over the middle of the lit thirds.
            Row(Modifier.fillMaxWidth()) {
                val before = lit.first()
                val after = THIRDS.lastIndex - lit.last()
                if (before > 0) Spacer(Modifier.weight(before.toFloat()))
                Column(
                    modifier = Modifier.weight((lit.last() - lit.first() + 1).toFloat()),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    when {
                        reason is CarPositionReason.Exit -> ExitBadge(code = reason.ref)
                        reason == CarPositionReason.Change && next != null && nextLines.isNotEmpty() ->
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                nextLines.take(2).forEach {
                                    LineRoundel(code = it.code, color = it.color, operator = next.operator, size = RoundelSize.SM)
                                }
                            }
                        else -> GateMark(out = true)
                    }
                    Box(Modifier.width(2.dp).height(6.dp).background(stroke))
                }
                if (after > 0) Spacer(Modifier.weight(after.toFloat()))
            }
            CarPositionTrain(mask, stroke, womenOnly)
            Row(Modifier.padding(top = 4.dp).fillMaxWidth()) {
                THIRDS.forEach { (third, name) ->
                    val on = mask and third != 0
                    val ink = if (on) Slate900 else Slate600
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = stringResource(name),
                            style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                            fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                            color = ink,
                            maxLines = 1,
                        )
                        if (third == CarThird.FRONT) {
                            // Takes no width, so the name stays centred under its third.
                            Icon(
                                imageVector = CommuteIcons.Chevron,
                                contentDescription = null,
                                modifier = Modifier
                                    .layout { measurable, constraints ->
                                        val placeable = measurable.measure(constraints.copy(minWidth = 0, maxWidth = 12.dp.roundToPx()))
                                        layout(0, placeable.height) { placeable.place(2.dp.roundToPx(), 0) }
                                    }
                                    .size(12.dp),
                                tint = ink,
                            )
                        }
                    }
                }
            }
        }
        if (womenOnly != null) {
            Row(
                modifier = Modifier.padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(width = 10.dp, height = 4.dp).background(MaterialTheme.colorScheme.primary))
                Text(
                    text = stringResource(if (womenOnly.lastOnly) R.string.car_position_women_back else R.string.car_position_women_ends),
                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp),
                    color = Slate600,
                )
            }
        }
    }
}

/** "Naik di gerbong tengah atau belakang, buat pindah ke Lin Bogor": front first, as it is said. */
@Composable
private fun spokenHint(lit: List<Int>, reason: CarPositionReason?, next: NextTrain?): String {
    val nextLine = next?.takeIf { !it.sameLine }?.lines?.firstOrNull()?.name
    val names = lit.reversed().map { stringResource(THIRDS[it].second).lowercase() }
    val where = stringResource(R.string.car_position_spoken, names.joinToString(stringResource(R.string.car_position_or)))
    return where + when {
        reason is CarPositionReason.Exit -> stringResource(R.string.car_position_spoken_exit, reason.ref)
        reason == null || next == null -> ""
        nextLine != null -> stringResource(R.string.car_position_spoken_change, nextLine)
        else -> stringResource(R.string.car_position_spoken_change_train)
    }
}

/** A station's gate on the rail, white like the line roundels. */
@Composable
fun GateMark(out: Boolean, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .size(24.dp)
            .ringedCircle(Color.White, Slate400, 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = if (out) CommuteIcons.ExitOut else CommuteIcons.ExitIn,
            contentDescription = null,
            modifier = Modifier.size(14.dp),
            tint = Fixed.Slate900,
        )
    }
}

/*
 * KAI Commuter's CLI-125 from the side, on a 240 x 32 grid: thirds of 78 with gaps of 3. Thirds, not
 * cars: a set runs 8, 10 or 12. This is the front third; the back one is its mirror image.
 */
private const val TRAIN_WIDTH = 240f
private const val THIRD_WIDTH = 78f
private const val END = "M163.5 0H227.5C232.5 0 235.5 1.4 236.9 4.3C238.5 8.7 239.7 13.8 239.9 18C240.1 22.6 239.6 26.6 238.7 30Q238.1 32 236 32H163.5Q162 32 162 30.5V1.5Q162 0 163.5 0Z"
private const val END_BAND = "M162 7H230.4Q232 7 232.4 8.5L235 19.6Q235.3 20.9 234.3 21.7L233.4 22.4Q232.7 23 231.7 23H162Z"
private const val CAB_WINDOW = "M227 10.5H229.2Q230.2 10.5 230.4 11.4L231.8 17.9Q232.1 19.5 230.6 19.5H227Q225.5 19.5 225.5 18V12Q225.5 10.5 227 10.5Z"

private class TrainPaths {
    val end = parse(END)
    val band = parse(END_BAND)
    val cab = parse(CAB_WINDOW)

    private fun parse(data: String): Path = PathParser().parsePathString(data).toPath()
}

private class CarPaint(val body: Color, val band: Color, val glass: Color)

/** A train running to the right, lit where to board. */
@Composable
private fun CarPositionTrain(mask: Int, line: Color, womenOnly: WomenOnlyCars?) {
    val paths = remember { TrainPaths() }
    val paper = Paper
    val brand = MaterialTheme.colorScheme.primary
    val lit = CarPaint(line, line.tint(0.66f, Fixed.Slate900), Color.White.copy(alpha = 0.92f))
    val unlit = CarPaint(line.tint(0.34f, paper), line.tint(0.5f, paper), paper.copy(alpha = 0.72f))
    fun paint(third: Int) = if (mask and third != 0) lit else unlit

    Canvas(Modifier.fillMaxWidth().aspectRatio(TRAIN_WIDTH / 32f)) {
        val unit = size.width / TRAIN_WIDTH
        fun DrawScope.end(third: Int) {
            val paint = paint(third)
            drawPath(paths.end, paint.body)
            drawPath(paths.band, paint.band)
            window(180f, paint.glass)
            window(207f, paint.glass)
            drawPath(paths.cab, paint.glass)
            if (womenOnly != null && womenOnly.ends and third != 0) {
                val width = THIRD_WIDTH * womenOnly.share
                clipPath(paths.end) { drawRect(brand, Offset(TRAIN_WIDTH - width, 27.5f), Size(width, 4.5f)) }
            }
        }
        // Drawn in the grid's own units.
        scale(unit, unit, pivot = Offset.Zero) {
            scale(-1f, 1f, pivot = Offset(TRAIN_WIDTH / 2, 0f)) { end(CarThird.BACK) }
            val middle = paint(CarThird.MIDDLE)
            drawRoundRect(middle.body, Offset(81f, 0f), Size(THIRD_WIDTH, 32f), CornerRadius(1.5f))
            drawRect(middle.band, Offset(81f, 7f), Size(THIRD_WIDTH, 16f))
            window(105f, middle.glass)
            window(135f, middle.glass)
            end(CarThird.FRONT)
        }
    }
}

private fun DrawScope.window(x: Float, glass: Color) =
    drawRoundRect(glass, Offset(x - 8f, 10.5f), Size(16f, 9f), CornerRadius(1.5f))

@Preview(showBackground = true)
@Composable
private fun CarPositionHintPreview() {
    CommutePreviewScaffold {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
            CarPositionHint(
                carPosition = 6,
                carPositionFor = "transfer:C",
                operator = "KCI",
                departureAt = null,
                arrivalAt = null,
                next = NextTrain("KCI", listOf(NextLine("C", "#00A9E0", "Lin Cikarang")), sameLine = false),
                color = parseHexColor("#E4002B"),
            )
            CarPositionHint(
                carPosition = 1,
                carPositionFor = "KCI-SUD:C",
                operator = "KCI",
                departureAt = null,
                arrivalAt = null,
                next = null,
                color = parseHexColor("#00A9E0"),
            )
        }
    }
}
