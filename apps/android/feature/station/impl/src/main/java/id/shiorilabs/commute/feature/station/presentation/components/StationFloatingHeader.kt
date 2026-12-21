package id.shiorilabs.commute.feature.station.presentation.components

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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.ui.color.lineInk
import id.shiorilabs.commute.core.ui.color.toColor
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.CompactTitle
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderClose
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderCompact
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.CrowdRange
import id.shiorilabs.commute.feature.station.domain.LineInfo

/*
 * A station's header floating over the phone map (the web's `StationPaneHeader`, `docked`): its SM
 * roundels over its name in the lines' ink, shown whole and balanced, the sponsor under it, and the
 * crowd forecast under that, where it reads as the station's own status. No open-page button: the
 * sheet rising becomes the page in place. As it rises, each piece lands on its twin in the page's
 * title, and the compact title fades in over the page's scroll.
 */
@Composable
internal fun StationFloatingHeader(
    stationId: String,
    resolved: List<Pair<String, LineInfo>>,
    title: String?,
    isLoading: Boolean,
    crowd: CrowdRange?,
    tints: List<String>,
    onOpenCrowdLegend: () -> Unit,
    onClose: () -> Unit,
) {
    val plain = MaterialTheme.colorScheme.onBackground
    val ink = remember(tints) { lineInk(tints)?.toColor() } ?: plain
    Box(Modifier.fillMaxWidth()) {
        // relative flex justify-between gap-3 items-start
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top,
        ) {
            // flex-1 min-w-0 flex flex-col gap-1
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (isLoading) {
                    SheetTitleSkeleton()
                } else if (title != null) {
                    val (name, sponsor) = splitSponsor(title)
                    StationRoundelRow(stationId, resolved, RoundelSize.SM, morph = "roundels")
                    // floating-name-ink font-bold text-xl: whole, balanced, at line-height 1.25.
                    Column(Modifier.semantics(mergeDescendants = true) { heading() }) {
                        Text(
                            text = name,
                            modifier = Modifier.sheetMorph("name", 20.sp),
                            style = MaterialTheme.typography.titleLarge.copy(
                                fontSize = 20.sp,
                                lineHeight = 25.sp,
                                lineBreak = LineBreak.Heading,
                            ),
                            fontWeight = FontWeight.Bold,
                            color = ink,
                        )
                        if (sponsor != null) {
                            // text-sm font-semibold opacity-75
                            Text(
                                text = sponsor,
                                modifier = Modifier.sheetMorph("sponsor", 14.sp),
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    fontSize = 14.sp,
                                    lineHeight = 20.sp,
                                    lineBreak = LineBreak.Heading,
                                ),
                                fontWeight = FontWeight.SemiBold,
                                color = ink.copy(alpha = ink.alpha * 0.75f),
                            )
                        }
                    }
                    if (crowd != null) {
                        Box(Modifier.sheetMorph("density")) {
                            CrowdBadge(range = crowd, onClick = onOpenCrowdLegend, header = true)
                        }
                    }
                }
            }
            // The X, page-sized so it lands on the page's X at full.
            CommuteIconButton(
                onClick = onClose,
                modifier = Modifier
                    .sheetHeaderClose()
                    .size(32.dp),
            ) {
                Icon(
                    imageVector = CommuteIcons.Close,
                    contentDescription = stringResource(R.string.station_sheet_close_description),
                    modifier = Modifier.size(24.dp),
                    tint = Slate700,
                )
            }
        }
        // absolute top-0 left-2 right-14
        CompactTitle(
            tints = tints,
            title = title,
            modifier = Modifier
                .padding(start = 8.dp, end = 56.dp)
                .fillMaxWidth()
                .sheetHeaderCompact(),
            extra = { StationRoundelRow(stationId, resolved, RoundelSize.SM) },
        )
    }
}

/**
 * The web's `SheetTitleSkeleton` with two roundels and a line: w-6 roundels gap-0.5 over a text-xl
 * name bar (h-5 w-44) and a text-sm row (h-3 w-28), gap-1.
 */
@Composable
private fun SheetTitleSkeleton() {
    Column(
        modifier = Modifier
            .sheetMorph("skeleton")
            .clearAndSetSemantics {},
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            repeat(2) { SkeletonBlock(Modifier.size(24.dp), CircleShape) }
        }
        Box(Modifier.height(28.dp), contentAlignment = Alignment.CenterStart) {
            SkeletonBlock(Modifier.width(176.dp).height(20.dp), RoundedCornerShape(6.dp))
        }
        Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) {
            SkeletonBlock(Modifier.width(112.dp).height(12.dp), RoundedCornerShape(4.dp))
        }
    }
}
