package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.color.themedLineScrim
import id.shiorilabs.commute.core.ui.ext.shadowXl
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.feature.journey.presentation.components.Stone100 as BoxFill
import kotlin.math.roundToInt
import id.shiorilabs.commute.feature.journey.presentation.MapChipMorph
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.core.ui.theme.LocalTintedBoxes
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.layout
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.drawBehind
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.color.lineScrim
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.FoldedPairNames
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Emerald700
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatFare
import id.shiorilabs.commute.feature.journey.domain.isOnFoot
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.walkOnlyLength
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Duration
import java.time.Instant

/** The brand pink, the accent until a ride's line is known: `--color-brand`. */
private const val BRAND_HEX = "#F55875"

/** Under this many minutes away, the lead counts down rather than telling the clock. */
private const val LIVE_MINUTES = 60

/**
 * The drawn route while the OTW sheet is closed (the web's `MapFareChip` body): a strip in the
 * ridden lines' scrim, the folded pair and its X, the option-row summary of [journey] (when it
 * boards, its times, the lines and the fare), and "Lihat rute". The whole card opens the sheet
 * ([onOpen]); the X clears the route ([onClear]).
 */
@Composable
internal fun MapFareChipBody(
    fromName: String?,
    toName: String?,
    journey: Journey?,
    lines: Map<String, LineInfo>,
    isLoading: Boolean,
    hasError: Boolean,
    now: Instant,
    onOpen: () -> Unit,
    onClear: () -> Unit,
    /** "Lihat rute": the sheet at its peek, where the rest of the card opens it full. */
    onSeeRoute: () -> Unit = onOpen,
    /** The names' own box, for the ghost to measure them by. */
    pairModifier: Modifier = Modifier,
    /** The X's own box, which a drag never starts from. */
    clearModifier: Modifier = Modifier,
    /** The ghost's copy: names left to its own, nothing taking taps. */
    hidePair: Boolean = false,
    interactive: Boolean = true,
) {
    val rides = journey?.rides.orEmpty()
    val tints = remember(journey, lines) { rides.map { ride -> legLines(ride, lines).firstOrNull()?.color ?: LINE_COLOR_FALLBACK } }
    val accentHex = tints.firstOrNull() ?: BRAND_HEX
    val accent = parseHexColor(accentHex)
    val boardsAt = rides.firstNotNullOfOrNull { it.departureAt }
    val minutesAway = boardsAt?.let { Math.floorDiv(Duration.between(now, it).toMillis(), 60_000L) }
    val live = minutesAway != null && minutesAway < LIVE_MINUTES
    val lead = when {
        boardsAt == null -> journey?.leaveBy?.let { stringResource(R.string.journey_map_chip_leave_by, formatClock(it)) } ?: journey?.let(::walkOnlyLength) ?: stringResource(R.string.journey_option_untimed)
        minutesAway!! <= 0 -> stringResource(R.string.journey_option_now)
        live -> stringResource(R.string.journey_option_minutes_away, minutesAway.toInt())
        else -> formatClock(boardsAt)
    }
    val arrivalAt = journey?.arrivalAt
    val duration = journey?.let {
        if (boardsAt != null && arrivalAt != null) formatDuration(boardsAt, arrivalAt).ifEmpty { null } else estimatedDurationOf(it)
    }
    val detail = duration ?: if (journey?.isOnFoot == true) stringResource(R.string.journey_option_on_foot) else null
    val unavailable = hasError || (!isLoading && journey?.totalFare == null)
    val scrim = remember(tints, accentHex) { lineScrim(tints.ifEmpty { listOf(accentHex) }) }
    val small = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontFeatureSettings = TABULAR)

    Column {
        // h-1.5 in the ridden lines' scrim
        Box(
            Modifier
                .fillMaxWidth()
                .height(6.dp)
                .themedLineScrim(scrim, darkLightness = CHIP_BAND_DARK_LIGHTNESS, darkChroma = CHIP_BAND_DARK_CHROMA),
        )
        // px-4 pt-2 pb-3 flex flex-col gap-2
        Column(
            modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Box(
                    Modifier
                        .weight(1f)
                        .then(
                            if (interactive) {
                                Modifier.clickable(role = Role.Button, onClickLabel = stringResource(R.string.journey_map_chip_open), onClick = onOpen)
                            } else {
                                Modifier
                            },
                        )
                        .padding(top = 4.dp),
                ) {
                    // Held at two lines while the names resolve, so nothing below jumps.
                    if (fromName != null && toName != null) {
                        Box(pairModifier.graphicsLayer { alpha = if (hidePair) 0f else 1f }) {
                            FoldedPairNames(from = fromName, to = toName, accent = accent)
                        }
                    } else {
                        SkeletonBlock(Modifier.width(160.dp).height(48.dp), RoundedCornerShape(8.dp))
                    }
                }
                // w-9 h-9 text-slate-600, a w-4 X
                val clear = @Composable {
                    Icon(
                        imageVector = CommuteIcons.Close,
                        contentDescription = stringResource(R.string.journey_map_chip_clear),
                        modifier = Modifier.size(16.dp),
                        tint = Slate600,
                    )
                }
                if (interactive) {
                    CommuteIconButton(onClick = onClear, modifier = clearModifier.size(36.dp)) { clear() }
                } else {
                    Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) { clear() }
                }
            }

            // flex items-end gap-3, a second way in that a screen reader skips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .then(
                        if (interactive) {
                            Modifier.clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                                onClick = onOpen,
                            )
                        } else {
                            Modifier
                        },
                    )
                    .clearAndSetSemantics {},
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                when {
                    isLoading -> SkeletonBlock(Modifier.fillMaxWidth().height(48.dp), RoundedCornerShape(8.dp))
                    unavailable -> Text(stringResource(R.string.journey_fare_unknown), style = small, color = Slate600)
                    else -> {
                        Column(Modifier.weight(1f)) {
                            // text-2xl font-bold tabular-nums leading-tight
                            Text(
                                text = lead,
                                style = MaterialTheme.typography.headlineSmall.copy(fontSize = 24.sp, lineHeight = 30.sp, fontFeatureSettings = TABULAR),
                                fontWeight = FontWeight.Bold,
                                color = if (live) Emerald700 else MaterialTheme.colorScheme.onBackground,
                            )
                            // text-sm font-semibold text-slate-600 tabular-nums truncate
                            if (boardsAt != null && arrivalAt != null) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(formatClock(boardsAt), style = small, fontWeight = FontWeight.SemiBold, color = Slate600, maxLines = 1)
                                    Icon(
                                        imageVector = CommuteIcons.ArrowRight,
                                        contentDescription = stringResource(R.string.journey_option_arrives_spoken),
                                        modifier = Modifier.padding(horizontal = 4.dp).size(14.dp),
                                        tint = Slate500,
                                    )
                                    Text(
                                        text = formatClock(arrivalAt) + (duration?.let { " · $it" } ?: ""),
                                        style = small,
                                        fontWeight = FontWeight.SemiBold,
                                        color = Slate600,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            } else if (detail != null) {
                                Text(detail, style = small, fontWeight = FontWeight.SemiBold, color = Slate600, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (journey != null) {
                            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                RideChain(journey, lines)
                                Text(
                                    text = formatFare(journey.totalFare!!),
                                    style = small,
                                    fontWeight = FontWeight.Bold,
                                    color = Slate700,
                                )
                            }
                        }
                    }
                }
            }

            // mt-1 rounded-full bg-stone-100 py-2.5 gap-1.5 text-sm font-bold text-slate-700
            Row(
                modifier = Modifier
                    .padding(top = 4.dp)
                    .fillMaxWidth()
                    .clip(CircleShape)
                    .background(Stone100)
                    .then(if (interactive) Modifier.clickable(role = Role.Button, onClick = onSeeRoute) else Modifier)
                    .padding(vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(CommuteIcons.MoveUp, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate700)
                Text(
                    text = stringResource(R.string.journey_map_chip_see_route),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                    fontWeight = FontWeight.Bold,
                    color = Slate700,
                )
            }
        }
    }
}

/** [read] as a tinted box ([LocalTintedBoxes]) would see it. */
@Composable
private fun <T> tintedBoxes(read: @Composable () -> T): T {
    var out: T? = null
    CompositionLocalProvider(LocalTintedBoxes provides true) { out = read() }
    @Suppress("UNCHECKED_CAST")
    return out as T
}

/** The chip's band on the dark themes: a mark of the lines, so lighter than a header's glow. */
private const val CHIP_BAND_DARK_LIGHTNESS = 0.6
private const val CHIP_BAND_DARK_CHROMA = 1.4

/** The ghost's corners: the chip's rounded-3xl easing to the box's rounded-xl. */
private fun ghostShape(q: Float) = RoundedCornerShape((24f - 12f * q).dp)

/** `color-mix(in srgb, [to] t, [from])`, premultiplied as CSS mixes. */
private fun mix(from: Color, to: Color, t: Float): Color {
    val a = from.alpha * (1f - t) + to.alpha * t
    if (a <= 0f) return Color.Transparent
    fun channel(f: Float, g: Float) = ((f * from.alpha * (1f - t) + g * to.alpha * t) / a).coerceIn(0f, 1f)
    return Color(channel(from.red, to.red), channel(from.green, to.green), channel(from.blue, to.blue), a.coerceIn(0f, 1f))
}

/**
 * The web's `MapFareChipGhost`: the chip standing in for the folded Dari/Ke box while the sheet is
 * below its peek. Its card reshapes onto the box and its names onto the box's names, arriving where
 * the box sits at the peek as the sheet gets there ([MapChipMorph.q] = height / peek). Everything
 * else on the card fades early; the box's settings line and caret fade in late. Drawn over the
 * whole screen, whose root position is the morph's origin.
 */
@Composable
internal fun MapFareChipGhost(
    morph: MapChipMorph,
    fromName: String?,
    toName: String?,
    journey: Journey?,
    lines: Map<String, LineInfo>,
    isLoading: Boolean,
    hasError: Boolean,
    now: Instant,
    criteria: JourneyCriteria,
) {
    val card = morph.chipCard ?: return
    val pair = morph.chipPair
    val q = { morph.q().coerceIn(0f, 1f) }
    val late = { ((q() - 0.5f) * 2f).coerceIn(0f, 1f) }
    // The box's colours come from its tinted surroundings, which the ghost is outside of.
    val (boxFill, boxEdge, tintGrey) = tintedBoxes { Triple(BoxFill, CardOutline, Slate500) }
    val chipFill = PageGround
    val accentHex = journey?.rides?.firstOrNull()?.let { legLines(it, lines).firstOrNull()?.color } ?: BRAND_HEX
    val accent = parseHexColor(accentHex)
    val density = LocalDensity.current

    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier
                .ghostPlace(morph.origin) {
                    val twin = morph.twinCard
                    val t = q()
                    val toX = twin?.left ?: card.left
                    val toY = twin?.let { morph.peekTop() + it.top } ?: card.top
                    Rect(
                        offset = Offset(card.left + t * (toX - card.left), card.top + t * (toY - card.top)),
                        size = androidx.compose.ui.geometry.Size(
                            card.width + t * ((twin?.width ?: card.width) - card.width),
                            card.height + t * ((twin?.height ?: card.height) - card.height),
                        ),
                    )
                }
                // The chip floats, the folded box sits flat.
                .shadowXl({ ghostShape(q()) }, { 1f - q() })
                .graphicsLayer {
                    shape = ghostShape(q())
                    clip = true
                }
                .drawBehind {
                    // Late, as the box is see-through: early on the card is still over the map.
                    val t = q()
                    drawRect(mix(chipFill, boxFill, t * t * t * t))
                }
                .drawWithContent {
                    drawContent()
                    val t = q()
                    val width = 2f * t * density.density
                    if (width > 0f) {
                        val outline = ghostShape(t).createOutline(size, layoutDirection, this)
                        val inset = Path().apply { addOutline(outline) }
                        clipPath(inset) {
                            drawPath(inset, boxEdge.copy(alpha = boxEdge.alpha * t), style = Stroke(width * 2f))
                        }
                    }
                },
        ) {
            Box(
                Modifier
                    .wrapContentSize(Alignment.TopStart, unbounded = true)
                    .requiredWidth(with(density) { card.width.toDp() })
                    .graphicsLayer { alpha = (1f - 3f * q()).coerceIn(0f, 1f) },
            ) {
                MapFareChipBody(
                    fromName = fromName,
                    toName = toName,
                    journey = journey,
                    lines = lines,
                    isLoading = isLoading,
                    hasError = hasError,
                    now = now,
                    onOpen = {},
                    onClear = {},
                    hidePair = true,
                    interactive = false,
                )
            }
            // The box's caret: its border, padding and margin from the top right.
            Icon(
                imageVector = CommuteIcons.Unfold,
                contentDescription = null,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 18.dp, end = 18.dp)
                    .size(16.dp)
                    .graphicsLayer { alpha = late() },
                tint = tintGrey,
            )
        }
        if (pair != null && fromName != null && toName != null) {
            Column(
                Modifier.ghostPlace(morph.origin, fixedHeight = false) {
                    val twin = morph.twinPair
                    val t = q()
                    val toX = twin?.left ?: pair.left
                    val toY = twin?.let { morph.peekTop() + it.top } ?: pair.top
                    Rect(
                        offset = Offset(pair.left + t * (toX - pair.left), pair.top + t * (toY - pair.top)),
                        size = androidx.compose.ui.geometry.Size(pair.width + t * ((twin?.width ?: pair.width) - pair.width), pair.height),
                    )
                },
            ) {
                FoldedPairNames(from = fromName, to = toName, accent = accent)
                CompositionLocalProvider(LocalTintedBoxes provides true) {
                    FoldedPairSettings(criteria = criteria, now = now, modifier = Modifier.graphicsLayer { alpha = late() })
                }
            }
        }
    }
}

/**
 * Lays its content at [at]'s rect, read in layout so it follows each frame, the screen's root
 * position ([origin]) taken off. Its height is the rect's, or with [fixedHeight] off its own.
 */
private fun Modifier.ghostPlace(origin: () -> Offset, fixedHeight: Boolean = true, at: () -> Rect): Modifier =
    layout { measurable, constraints ->
        val rect = at()
        val origin = origin()
        val width = rect.width.roundToInt().coerceAtLeast(0)
        val placeable = measurable.measure(
            if (fixedHeight) {
                Constraints.fixed(width, rect.height.roundToInt().coerceAtLeast(0))
            } else {
                Constraints(minWidth = width, maxWidth = width)
            },
        )
        layout(constraints.maxWidth, constraints.maxHeight) {
            placeable.place((rect.left - origin.x).roundToInt(), (rect.top - origin.y).roundToInt())
        }
    }
