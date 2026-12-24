package id.shiorilabs.commute.feature.line.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.constants.OPERATOR_APCGK
import id.shiorilabs.commute.core.constants.OPERATOR_TJ
import id.shiorilabs.commute.core.font.RoundelNarrowFontFamily
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.components.splitStationNumber
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.ext.themedTint
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate900
import id.shiorilabs.commute.feature.line.R
import id.shiorilabs.commute.feature.line.domain.LineStop
import id.shiorilabs.commute.feature.line.domain.LineStrip
import id.shiorilabs.commute.feature.line.domain.LoopLayout
import id.shiorilabs.commute.feature.line.domain.LoopRow
import id.shiorilabs.commute.feature.line.domain.NodeKind
import id.shiorilabs.commute.feature.line.domain.RailCap
import id.shiorilabs.commute.feature.line.domain.StripRow
import id.shiorilabs.commute.feature.line.domain.hasRailTransfer
import id.shiorilabs.commute.feature.line.domain.stationTransfers
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.sortLineKeysForDisplay

/*
 * The web's line strip (line-strip/station-row.tsx, branch-ramp.tsx, loop-section.tsx and
 * skeletons.tsx's LineStripSkeleton). Keep the numbers in step.
 *
 * The strip's own gauge, heavier than the fare timeline's: a 10dp rail centred 26dp into a 52dp
 * gutter. The loop's ring and the branch ramp line up with the same centreline.
 */
private val RailWidth = 10.dp

/** TransJakarta's dots sit inside the rail, so it runs wider. */
private val TjRailWidth = 14.dp
private val RailCenter = 26.dp
private val Gutter = 52.dp

/** The FDTJ node: one size for every stop. */
private val NodeSize = 32.dp
private val NodeRing = 4.dp
private val TjDot = 8.dp

/**
 * Rows are top-aligned: the node sits on the name's first line, so a wrapping name and the transfer
 * roundels under it grow downward. The line heights are the names' own.
 */
private val RowPad = 10.dp
private val MajorLine = 28.dp
private val RegularLine = 24.dp
private val CompactLine = 20.dp

// A transfer roundel's list item on the web: a 24px roundel on a 24px line's baseline.
private val TransferSlotHeight = 29.6.dp

/** The web's `max-w-md`. */
private val StripMaxWidth = 448.dp

/** The loop's U-bend at the bottom, and the curve off the trunk into the closure at the top. */
private val RingRadius = 24.dp
private val JunctionCurve = 16.dp

/** How far above the loop its ring starts when the junction's row hasn't been measured yet. */
private val FallbackRise = 24.dp

/** From the pill back across its pl-3 and the gutter to the rail's left edge. */
private val RampReach = Gutter + 12.dp - (RailCenter - RailWidth / 2)

/** The node's face and ink, and the TJ dot: white and slate-900 whatever the theme, as a roundel's. */
private val NodeFace = Color.White
private val NodeInk = Color(0xFF0F172A)

/** Which side of the loop a station sits on: down the left, or back up the right. */
private enum class LoopSide { LEFT, RIGHT }

/** Where a row's node centre sits below its top: the padding, then half the name's first line. */
private fun nodeCenter(kind: NodeKind, compact: Boolean): Dp = RowPad + lineHeight(kind, compact) / 2

private fun lineHeight(kind: NodeKind, compact: Boolean): Dp = when {
    compact -> CompactLine
    kind != NodeKind.REGULAR -> MajorLine
    else -> RegularLine
}

/**
 * A line's stations down a rail in its colour, the web's line strip: one row per station, each
 * opening its page, with the lines to change to there under its name. A branch not shown inline
 * peels off its junction as a pill that shows it instead; a loop hangs off the end of the trunk as a
 * ring.
 */
@Composable
fun LineStripView(
    strip: LineStrip,
    colorCode: String,
    operator: String,
    lines: Map<String, LineInfo>,
    onOpenStation: (LineStop) -> Unit,
    onOpenLine: (LineInfo) -> Unit,
    onShowBranch: (tailIndex: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val color = parseHexColor(colorCode)
    // The junction's row, which the loop's ring rises into up to the node's centre.
    var junctionHeight by remember { mutableIntStateOf(0) }
    Column(
        modifier = modifier
            .widthIn(max = StripMaxWidth)
            .fillMaxWidth(),
    ) {
        strip.rows.forEachIndexed { index, row ->
            when (row) {
                is StripRow.Stop -> StationRow(
                    stop = row,
                    color = color,
                    operator = operator,
                    lines = lines,
                    onClick = { onOpenStation(row.station) },
                    onOpenLine = onOpenLine,
                    // Over the loop's ring, which rises into the junction's row behind its node.
                    modifier = Modifier
                        .zIndex(1f)
                        .then(
                            if (strip.loop != null && index == strip.rows.lastIndex) {
                                Modifier.onSizeChanged { junctionHeight = it.height }
                            } else {
                                Modifier
                            },
                        ),
                )

                is StripRow.Ramp -> BranchRamp(
                    terminusName = row.terminusName,
                    color = color,
                    onClick = { onShowBranch(row.tailIndex) },
                    modifier = Modifier.zIndex(1f),
                )
            }
        }
        strip.loop?.let { loop ->
            val junction = strip.rows.lastOrNull() as? StripRow.Stop
            val density = LocalDensity.current
            val rise = if (junction == null || junctionHeight == 0) {
                FallbackRise
            } else {
                with(density) { junctionHeight.toDp() } - nodeCenter(junction.kind, compact = false)
            }
            LoopSection(
                loop = loop,
                color = color,
                operator = operator,
                lines = lines,
                rise = rise,
                onOpenStation = onOpenStation,
                onOpenLine = onOpenLine,
            )
        }
    }
}

/**
 * One station on the single rail: its node on the rail at the name's first line, its name and
 * transfers beside it. The rail stops, rounded, at the node on the strip's first and last rows.
 */
@Composable
private fun StationRow(
    stop: StripRow.Stop,
    color: Color,
    operator: String,
    lines: Map<String, LineInfo>,
    onClick: () -> Unit,
    onOpenLine: (LineInfo) -> Unit,
    modifier: Modifier = Modifier,
) {
    val railWidth = if (operator == OPERATOR_TJ) TjRailWidth else RailWidth
    val center = nodeCenter(stop.kind, compact = false)
    val stroke = color.lineStroke()
    Box(
        modifier = modifier
            .fillMaxWidth()
            .drawBehind {
                val half = railWidth.toPx() / 2
                val x = RailCenter.toPx()
                val node = center.toPx()
                // Elsewhere 1px up into the row above, against a hairline seam at fractional pixels.
                val top = if (stop.railCap == RailCap.START) node else -1f
                val bottom = if (stop.railCap == RailCap.END) node else size.height
                drawRect(stroke, Offset(x - half, top), Size(half * 2, bottom - top))
                // The ends round off centred on the end stop.
                if (stop.railCap != null) drawCircle(stroke, half, Offset(x, node))
            }
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = stop.station.name },
    ) {
        StopContent(
            station = stop.station,
            kind = stop.kind,
            lines = lines,
            compact = false,
            alignEnd = false,
            onOpenLine = onOpenLine,
            modifier = Modifier.padding(start = Gutter + 8.dp),
        )
        StripNode(
            stationNumber = stop.station.stationNumber,
            operator = operator,
            color = color,
            modifier = Modifier.centredAt(RailCenter, center),
        )
    }
}

/** Places a node's centre at ([x], [y]) in its parent, the web's `translate(-50%, -50%)`. */
private fun Modifier.centredAt(x: Dp, y: Dp): Modifier = offset(x = x - NodeSize / 2, y = y - NodeSize / 2)

/**
 * The FDTJ map's node: the line's letter stacked over the station's position, in a white circle
 * ringed in the line's colour, one size for every stop. TransJakarta's haltes have no numbers worth
 * showing: a white dot on the rail. The Kalayang stacks an aircraft over the position instead.
 */
@Composable
private fun StripNode(stationNumber: String, operator: String, color: Color, modifier: Modifier = Modifier) {
    Box(modifier.size(NodeSize), contentAlignment = Alignment.Center) {
        if (operator == OPERATOR_TJ) {
            Box(
                Modifier
                    .size(TjDot)
                    .background(NodeFace, CircleShape),
            )
            return@Box
        }
        val (prefix, position) = splitStationNumber(stationNumber)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .height(NodeSize)
                .background(NodeFace, CircleShape)
                .border(NodeRing, color, CircleShape),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            if (operator == OPERATOR_APCGK) {
                Icon(CommuteIcons.Airplane, contentDescription = null, modifier = Modifier.size(9.dp), tint = NodeInk)
            } else if (prefix.isNotEmpty()) {
                NodeText(prefix, 8)
            }
            NodeText(position, 11)
        }
    }
}

/** `font-roundel-narrow font-bold tabular-nums leading-none` at [size] px. */
@Composable
private fun NodeText(text: String, size: Int) {
    Text(
        text = text,
        style = TextStyle(
            fontFamily = RoundelNarrowFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = size.sp,
            lineHeight = size.sp,
            fontFeatureSettings = "tnum",
            color = NodeInk,
            platformStyle = PlatformTextStyle(includeFontPadding = false),
            lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both),
        ),
    )
}

/** A station's name, emphasised unless it's a plain stop, over the lines to change to there. */
@Composable
private fun StopContent(
    station: LineStop,
    kind: NodeKind,
    lines: Map<String, LineInfo>,
    compact: Boolean,
    alignEnd: Boolean,
    onOpenLine: (LineInfo) -> Unit,
    modifier: Modifier = Modifier,
) {
    val major = kind != NodeKind.REGULAR
    val line = lineHeight(kind, compact)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = RowPad),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        horizontalAlignment = if (alignEnd) Alignment.End else Alignment.Start,
    ) {
        Text(
            text = station.name,
            fontSize = when {
                compact -> 14.sp
                major -> 18.sp
                else -> 16.sp
            },
            lineHeight = with(LocalDensity.current) { line.toSp() },
            fontWeight = if (major) FontWeight.Bold else FontWeight.SemiBold,
            color = if (major) Slate900 else Slate600,
            textAlign = if (alignEnd) TextAlign.End else TextAlign.Start,
        )
        Transfers(station, lines, compact, alignEnd, onOpenLine)
    }
}

/**
 * The lines to change to here: rail first, each opening its line's page, then TransJakarta's
 * corridors, capped with a "+N" and taking no taps of their own (the row does).
 */
@Composable
private fun Transfers(
    station: LineStop,
    lines: Map<String, LineInfo>,
    compact: Boolean,
    alignEnd: Boolean,
    onOpenLine: (LineInfo) -> Unit,
) {
    val transfers = stationTransfers(station)
    val tjSorted = sortLineKeysForDisplay(transfers.tj, OPERATOR_TJ)
    val tjShown = tjSorted.take(if (compact) 2 else 3)
    val tjMore = tjSorted.size - tjShown.size
    if (transfers.rail.isEmpty() && tjSorted.isEmpty()) return
    // flex-wrap items-center gap-0.5, over the row's own link. A loop's rows are sized by their
    // intrinsic height, and FlowRow drops a line that overshoots its bound by even a pixel of
    // rounding, so the row measures unbounded.
    FlowRow(
        modifier = Modifier
            .zIndex(1f)
            .wrapContentHeight(Alignment.Top, unbounded = true),
        horizontalArrangement = Arrangement.spacedBy(2.dp, if (alignEnd) Alignment.End else Alignment.Start),
        verticalArrangement = Arrangement.spacedBy(2.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        transfers.rail.forEach { key ->
            // Until the dictionary loads there is nothing to draw a roundel with.
            val line = lines[key] ?: return@forEach
            val description = stringResource(R.string.line_transfer_description, line.lineCode, line.name)
            TransferSlot {
                LineRoundel(
                    code = line.lineCode,
                    color = line.colorCode,
                    operator = key.substringBefore(':'),
                    size = RoundelSize.SM,
                    modifier = Modifier
                        .clip(CircleShape)
                        .clickable(role = Role.Button, onClick = { onOpenLine(line) })
                        .semantics { contentDescription = description },
                )
            }
        }
        tjShown.forEach { key ->
            val line = lines[key] ?: return@forEach
            TransferSlot {
                LineRoundel(code = line.lineCode, color = line.colorCode, operator = OPERATOR_TJ, size = RoundelSize.SM)
            }
        }
        if (tjMore > 0) {
            Text(
                text = "+$tjMore",
                modifier = Modifier.padding(start = 2.dp),
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Bold,
                color = Slate600,
            )
        }
    }
}

/**
 * One transfer roundel's place in the row. On the web each roundel is an inline-flex box sitting on
 * a 24px line's baseline, which leaves its list item 29.6px tall with the roundel at the top; the
 * rows are spaced by that, so the slot keeps the same height.
 */
@Composable
private fun TransferSlot(content: @Composable () -> Unit) {
    Box(modifier = Modifier.height(TransferSlotHeight), contentAlignment = Alignment.TopCenter) { content() }
}

/**
 * A branch not shown inline, the web's BranchRamp: the rail carries on behind it while a
 * quarter-turn peels off into an "arah {terminus}" pill. Tapping it shows that branch inline, and the
 * one shown until now peels off here instead.
 */
@Composable
private fun BranchRamp(
    terminusName: String,
    color: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val description = stringResource(R.string.line_branch_description, terminusName)
    val ink = Slate900
    val stroke = color.lineStroke()
    Row(
        modifier = modifier
            .fillMaxWidth()
            .drawBehind {
                val rail = RailWidth.toPx()
                val center = RailCenter.toPx()
                drawRect(stroke, Offset(center - rail / 2, 0f), Size(rail, size.height))
                // The web's box: from the rail's left edge, 6px above the pill's py-1, 28px tall with
                // its left and bottom borders in the rail's width and a rounded-bl-2xl corner,
                // running 7px under the pill. Drawn as its borders' centreline.
                val bottom = (4.dp - 6.dp + 28.dp - RailWidth / 2).toPx()
                val radius = (JunctionCurve - RailWidth / 2).toPx()
                val right = (RailCenter - RailWidth / 2 + RampReach + 7.dp).toPx()
                val curve = Path().apply {
                    moveTo(center, (-2).dp.toPx())
                    lineTo(center, bottom - radius)
                    arcTo(
                        rect = Rect(Offset(center + radius, bottom - radius), radius),
                        startAngleDegrees = 180f,
                        sweepAngleDegrees = -90f,
                        forceMoveTo = false,
                    )
                    lineTo(right, bottom)
                }
                drawPath(curve, stroke, style = Stroke(width = rail))
            },
    ) {
        Spacer(Modifier.width(Gutter))
        Row(
            modifier = Modifier
                .padding(start = 12.dp, top = 4.dp, bottom = 4.dp)
                .clip(CircleShape)
                .background(color.themedTint(0.15f))
                .clickable(role = Role.Button, onClick = onClick)
                .clearAndSetSemantics { contentDescription = description }
                .padding(horizontal = 12.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = CommuteIcons.Branch,
                contentDescription = null,
                modifier = Modifier.size(14.dp),
                tint = ink,
            )
            Text(
                text = stringResource(R.string.line_branch, terminusName),
                fontSize = 14.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.Bold,
                color = ink,
            )
        }
    }
}

/**
 * The loop folded into two columns inside one ring: down the left, round the bottom and back up the
 * right, then across the top and up into the junction's node, [rise] above. The ring is one stroke,
 * drawn under the junction's row so its node covers where the two meet.
 */
@Composable
private fun LoopSection(
    loop: LoopLayout,
    color: Color,
    operator: String,
    lines: Map<String, LineInfo>,
    rise: Dp,
    onOpenStation: (LineStop) -> Unit,
    onOpenLine: (LineInfo) -> Unit,
    modifier: Modifier = Modifier,
) {
    val ringInset = RailCenter - RailWidth / 2
    val stroke = color.lineStroke()
    Column(
        modifier = modifier
            .fillMaxWidth()
            .drawBehind { drawPath(ringPath(size, rise.toPx()), stroke, style = Stroke(width = RailWidth.toPx())) }
            // Each column sits just inside the ring's side, which its nodes ride; py-5.
            .padding(horizontal = ringInset + RailWidth, vertical = 20.dp),
    ) {
        loop.rows.forEach { row ->
            Row(Modifier.height(IntrinsicSize.Min)) {
                LoopCell(
                    station = row.left,
                    side = LoopSide.LEFT,
                    color = color,
                    operator = operator,
                    lines = lines,
                    onClick = { onOpenStation(row.left) },
                    onOpenLine = onOpenLine,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                )
                val right = row.right
                if (right == null) {
                    Spacer(Modifier.weight(1f))
                } else {
                    LoopCell(
                        station = right,
                        side = LoopSide.RIGHT,
                        color = color,
                        operator = operator,
                        lines = lines,
                        onClick = { onOpenStation(right) },
                        onOpenLine = onOpenLine,
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight(),
                    )
                }
            }
        }
    }
}

/** A loop station: compact, its node pinned onto the ring's centreline just outside the cell. */
@Composable
private fun LoopCell(
    station: LineStop,
    side: LoopSide,
    color: Color,
    operator: String,
    lines: Map<String, LineInfo>,
    onClick: () -> Unit,
    onOpenLine: (LineInfo) -> Unit,
    modifier: Modifier = Modifier,
) {
    val kind = if (hasRailTransfer(station)) NodeKind.INTERCHANGE else NodeKind.REGULAR
    val left = side == LoopSide.LEFT
    val center = nodeCenter(kind, compact = true)
    Box(
        modifier = modifier
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = station.name },
    ) {
        // pl-7 pr-1 on the left, pr-7 pl-1 on the right.
        StopContent(
            station = station,
            kind = kind,
            lines = lines,
            compact = true,
            alignEnd = !left,
            onOpenLine = onOpenLine,
            modifier = Modifier.padding(start = if (left) 28.dp else 4.dp, end = if (left) 4.dp else 28.dp),
        )
        StripNode(
            stationNumber = station.stationNumber,
            operator = operator,
            color = color,
            modifier = Modifier
                .align(if (left) Alignment.TopStart else Alignment.TopEnd)
                // Half a rail outside the cell's edge, then centred.
                .offset(
                    x = if (left) -(RailWidth / 2) - NodeSize / 2 else RailWidth / 2 + NodeSize / 2,
                    y = center - NodeSize / 2,
                ),
        )
    }
}

/**
 * The ring as one path, so it has no joints to come apart: from the junction's node [rise] above
 * down the left side, round the bottom, up the right, back along the top, and curving up into the
 * left side.
 */
private fun DrawScope.ringPath(size: Size, rise: Float): Path {
    val half = RailWidth.toPx() / 2
    val lx = RailCenter.toPx()
    val rx = size.width - RailCenter.toPx()
    val by = size.height - half
    val ty = half
    val r = RingRadius.toPx() - half
    val jr = JunctionCurve.toPx() - half
    return Path().apply {
        moveTo(lx, -rise)
        lineTo(lx, by - r)
        arcTo(Rect(Offset(lx + r, by - r), r), startAngleDegrees = 180f, sweepAngleDegrees = -90f, forceMoveTo = false)
        lineTo(rx - r, by)
        arcTo(Rect(Offset(rx - r, by - r), r), startAngleDegrees = 90f, sweepAngleDegrees = -90f, forceMoveTo = false)
        lineTo(rx, ty + r)
        arcTo(Rect(Offset(rx - r, ty + r), r), startAngleDegrees = 0f, sweepAngleDegrees = -90f, forceMoveTo = false)
        lineTo(lx + jr, ty)
        arcTo(Rect(Offset(lx + jr, ty - jr), jr), startAngleDegrees = 90f, sweepAngleDegrees = 90f, forceMoveTo = false)
    }
}

/** The bars' widths down the skeleton, as shares of the name's column. */
private val SkeletonRows = listOf(52, 40, 32, 44, 36, 48, 30, 40, 44, 34)

/** Rows with transfer roundels hanging under the name: four on the first, two on the others. */
private val SkeletonTransfers = setOf(0, 4, 8)

/**
 * The web's LineStripSkeleton, traced from the loaded strip: 44dp rows (10dp padding around a 24dp
 * name) on the strip's gutter, a few taller where transfer roundels hang under the name.
 */
@Composable
fun LineStripSkeleton(modifier: Modifier = Modifier) {
    val face = PageGround
    Box(
        modifier = modifier
            .widthIn(max = StripMaxWidth)
            .fillMaxWidth()
            .clearAndSetSemantics {},
    ) {
        // The rail, 22dp in at either end, under the nodes.
        Box(
            Modifier
                .matchParentSize()
                .padding(start = RailCenter - RailWidth / 2, top = 22.dp, bottom = 22.dp),
        ) {
            SkeletonBlock(
                modifier = Modifier
                    .width(RailWidth)
                    .fillMaxHeight(),
                shape = CircleShape,
            )
        }
        Column(Modifier.fillMaxWidth()) {
            SkeletonRows.forEachIndexed { index, width ->
                Box(Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = Gutter + 8.dp, top = RowPad, bottom = RowPad),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Box(
                            Modifier
                                .height(24.dp)
                                .fillMaxWidth(),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            SkeletonBlock(
                                modifier = Modifier
                                    .fillMaxWidth(width / 100f)
                                    .height(16.dp),
                                shape = RoundedCornerShape(4.dp),
                            )
                        }
                        if (index in SkeletonTransfers) {
                            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                repeat(if (index == 0) 4 else 2) {
                                    SkeletonBlock(Modifier.size(24.dp), CircleShape)
                                }
                            }
                        }
                    }
                    // A white face in a slate-200 ring.
                    Box(
                        Modifier
                            .centredAt(RailCenter, 22.dp)
                            .size(NodeSize),
                    ) {
                        SkeletonBlock(Modifier.fillMaxSize(), CircleShape)
                        Box(
                            Modifier
                                .padding(NodeRing)
                                .fillMaxSize()
                                .background(face, CircleShape),
                        )
                    }
                }
            }
        }
    }
}

private fun previewStop(code: String, name: String, number: String, others: List<String> = emptyList(), transfers: List<String> = emptyList()) =
    LineStop("KCI-$code", code, name, number, others.isNotEmpty(), others, transfers)

private val previewLines = mapOf(
    "KCI:B" to LineInfo("Lin Bogor", "B", "#EE3D43", "KCI"),
    "MRTJ:M" to LineInfo("Lin Utara Selatan", "M", "#DD0067", "MRTJ"),
    "TJ:1" to LineInfo("Blok M - Kota", "1", "#1D4ED8", "TJ"),
    "TJ:4" to LineInfo("Pulo Gadung - Dukuh Atas", "4", "#7C3AED", "TJ"),
    "TJ:6" to LineInfo("Ragunan - Galunggung", "6", "#16A34A", "TJ"),
    "TJ:9" to LineInfo("Pinang Ranti - Pluit", "9", "#059669", "TJ"),
)

@Preview(showBackground = true, heightDp = 900)
@Composable
private fun LineStripLoopPreview() {
    CommutePreviewScaffold {
        LineStripView(
            strip = LineStrip(
                rows = listOf(
                    StripRow.Stop(previewStop("CKR", "Cikarang", "C01"), NodeKind.TERMINUS, RailCap.START),
                    StripRow.Stop(previewStop("BKS", "Bekasi", "C05", transfers = listOf("TJ:1", "TJ:4", "TJ:6", "TJ:9")), NodeKind.REGULAR),
                    StripRow.Stop(previewStop("JNG", "Jatinegara", "C12", listOf("KCI:B")), NodeKind.JUNCTION, RailCap.END),
                ),
                loop = LoopLayout(
                    listOf(
                        LoopRow(previewStop("POK", "Pondok Jati", "C13"), previewStop("MTR", "Matraman", "C26")),
                        LoopRow(previewStop("MRI", "Manggarai", "C14", listOf("KCI:B")), previewStop("SUD", "Sudirman", "C25")),
                    ),
                ),
            ),
            colorCode = "#25B8EB",
            operator = "KCI",
            lines = previewLines,
            onOpenStation = {},
            onOpenLine = {},
            onShowBranch = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LineStripBranchPreview() {
    CommutePreviewScaffold {
        LineStripView(
            strip = LineStrip(
                rows = listOf(
                    StripRow.Stop(previewStop("JAKK", "Jakarta Kota", "B01"), NodeKind.TERMINUS, RailCap.START),
                    StripRow.Stop(previewStop("CTA", "Citayam", "B21"), NodeKind.JUNCTION),
                    StripRow.Ramp(tailIndex = 1, terminusName = "Nambo"),
                    StripRow.Stop(previewStop("BOO", "Bogor", "B24"), NodeKind.TERMINUS, RailCap.END),
                ),
            ),
            colorCode = "#EE3D43",
            operator = "KCI",
            lines = emptyMap(),
            onOpenStation = {},
            onOpenLine = {},
            onShowBranch = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LineStripSkeletonPreview() {
    CommutePreviewScaffold {
        LineStripSkeleton(Modifier.padding(16.dp))
    }
}
