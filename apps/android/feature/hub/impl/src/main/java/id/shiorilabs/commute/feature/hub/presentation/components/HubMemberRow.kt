package id.shiorilabs.commute.feature.hub.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.OPERATOR_NAMES
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate100
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.feature.hub.domain.HubMember
import id.shiorilabs.commute.feature.hub.domain.OperatorGroup
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.domain.sortLineKeysForDisplay
import id.shiorilabs.commute.feature.station.presentation.components.StationRoundels

/*
 * A `hub`-kind complex's body (Dukuh Atas, CSW), the web's HubContent (hub-content.tsx): its member
 * stations grouped by operator, each group a stone box of rows opening that station's page, and its
 * skeleton (skeletons.tsx's HubContentSkeleton). Keep them in step.
 */

/** The member's lines in display order, as far as the dictionary has them. */
internal fun memberLines(member: HubMember, lines: Map<String, LineInfo>): List<LineInfo> =
    sortLineKeysForDisplay(member.lineKeys, member.operator).mapNotNull { lines[it] }

/** One operator's members: its mode glyph and name as an uppercase heading, then the box of rows. */
@Composable
fun HubMemberGroup(
    group: OperatorGroup,
    lines: Map<String, LineInfo>,
    onOpenStation: (HubMember) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // px-4 flex gap-1.5 text-xs font-bold text-slate-600 uppercase tracking-wide
        Row(
            modifier = Modifier
                .padding(horizontal = 16.dp)
                .semantics(mergeDescendants = true) { heading() },
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = memberModeIcon(group.members.first()),
                contentDescription = null,
                modifier = Modifier.size(16.dp),
                tint = Slate600,
            )
            Text(
                text = (OPERATOR_NAMES[group.operator] ?: group.operator).uppercase(),
                fontSize = 12.sp,
                lineHeight = 16.sp,
                letterSpacing = 0.025.em,
                fontWeight = FontWeight.Bold,
                color = Slate600,
            )
        }
        // rounded-2xl bg-stone-100 divide-y divide-white
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(Stone100),
        ) {
            group.members.forEachIndexed { index, member ->
                if (index > 0) {
                    Spacer(
                        Modifier
                            .fillMaxWidth()
                            .height(1.dp)
                            .background(PageGround),
                    )
                }
                HubMemberRow(member, lines, onClick = { onOpenStation(member) })
            }
        }
    }
}

/**
 * One station in the box: its name (a naming-rights sponsor on its own smaller line), the roundels
 * of the lines that call there, and a caret, since the row opens the station's page.
 */
@Composable
private fun HubMemberRow(member: HubMember, lines: Map<String, LineInfo>, onClick: () -> Unit) {
    val (name, sponsor) = splitSponsor(member.name)
    val resolved = memberLines(member, lines)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                text = name,
                style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (sponsor != null) {
                Text(
                    text = sponsor,
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Slate600,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        StationRoundels(
            lines = resolved,
            size = RoundelSize.SM,
            description = resolved.joinToString { it.name },
        )
        Icon(
            imageVector = CommuteIcons.Chevron,
            contentDescription = null,
            modifier = Modifier.size(16.dp),
            tint = Slate500,
        )
    }
}

/** Before the X in a member list's compact bar: one mode glyph per operator. */
@Composable
fun HubModeGlyphs(groups: List<OperatorGroup>, modifier: Modifier = Modifier) {
    Row(modifier = modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        groups.forEach { group ->
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .background(Slate100, RoundedCornerShape(6.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = memberModeIcon(group.members.first()),
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                    tint = Slate600,
                )
            }
        }
    }
}

/** The web's skeleton groups: one row, one row, two rows. */
private val SkeletonGroups = listOf(1, 1, 2)

/** The member list traced: a glyph and bar for each heading, a bar and a roundel for each row. */
@Composable
fun HubMemberSkeleton(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clearAndSetSemantics {},
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        SkeletonGroups.forEach { rows ->
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier
                        .padding(horizontal = 16.dp)
                        .height(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SkeletonBlock(Modifier.size(16.dp), RoundedCornerShape(4.dp))
                    SkeletonBlock(
                        Modifier
                            .width(112.dp)
                            .height(12.dp),
                        RoundedCornerShape(4.dp),
                    )
                }
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(Stone100),
                ) {
                    repeat(rows) { index ->
                        if (index > 0) {
                            Spacer(
                                Modifier
                                    .fillMaxWidth()
                                    .height(1.dp)
                                    .background(PageGround),
                            )
                        }
                        Row(
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            SkeletonBlock(
                                Modifier
                                    .width(144.dp)
                                    .height(16.dp),
                                RoundedCornerShape(4.dp),
                            )
                            Spacer(Modifier.weight(1f))
                            SkeletonBlock(Modifier.size(24.dp), CircleShape)
                        }
                    }
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun HubMemberGroupPreview() {
    CommutePreviewScaffold {
        HubMemberGroup(
            group = OperatorGroup(
                "KCI",
                listOf(
                    HubMember("KCI-SUD", "Sudirman", "KCI", listOf("KCI:C")),
                    HubMember("KCI-SUDB", "BNI City", "KCI", listOf("KCI:A", "KCI:C")),
                ),
            ),
            lines = mapOf(
                "KCI:A" to LineInfo("Lin Soekarno-Hatta", "A", "#262262", "KCI"),
                "KCI:C" to LineInfo("Lin Cikarang", "C", "#25B8EB", "KCI"),
            ),
            onOpenStation = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}
