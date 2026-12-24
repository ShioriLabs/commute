package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.ext.textHalo
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.presentation.OtwShortcutRoutes
import id.shiorilabs.commute.feature.journey.presentation.PickBothHint
import id.shiorilabs.commute.feature.journey.presentation.RecentRouteRow
import id.shiorilabs.commute.feature.journey.presentation.savedroute.SavedRouteShortcut

/**
 * The OTW sheet's empty state (the web's `OtwShortcuts`): ways to a pair that skip typing. Picking
 * on the map, the rider's saved routes (with their next departures) and recent pairs. [onPickOnMap]
 * picks the destination once the origin is set, else the origin; [onPick] sets a shortcut's pair.
 */
@Composable
internal fun OtwShortcuts(
    routes: OtwShortcutRoutes,
    hasOrigin: Boolean,
    onPickOnMap: ((PairEnd) -> Unit)?,
    onPick: (RecentRouteRow) -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current
    val halo = textHalo()
    val pick = { route: RecentRouteRow ->
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        onPick(route)
    }
    Column(modifier.fillMaxWidth()) {
        if (onPickOnMap != null) {
            // text-halo mt-4 w-full flex items-center gap-3 rounded-xl bg-stone-100/80 px-4 py-3
            // text-left text-sm font-semibold text-slate-600
            val shape = RoundedCornerShape(12.dp)
            val fill = Stone100
            Row(
                modifier = Modifier
                    .padding(top = 16.dp)
                    .fillMaxWidth()
                    .clip(shape)
                    .background(fill.copy(alpha = fill.alpha * 0.8f))
                    .clickable(role = Role.Button) { onPickOnMap(if (hasOrigin) PairEnd.DESTINATION else PairEnd.ORIGIN) }
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(imageVector = CommuteIcons.Pair, contentDescription = null, modifier = Modifier.size(24.dp), tint = Slate600)
                Text(
                    text = stringResource(R.string.journey_otw_pick_on_map),
                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, color = Slate600, shadow = halo),
                )
            }
        }

        if (routes.saved.isEmpty() && routes.recent.isEmpty()) {
            PickBothHint()
        }

        if (routes.saved.isNotEmpty()) {
            Column(Modifier.padding(top = 24.dp)) {
                SectionHeading(stringResource(R.string.journey_otw_saved))
                routes.saved.forEach { route ->
                    androidx.compose.runtime.key(route.fromId, route.toId) {
                        SavedRouteShortcut(fromId = route.fromId, toId = route.toId, onSelect = { pick(route) })
                    }
                }
            }
        }

        if (routes.recent.isNotEmpty()) {
            Column(Modifier.padding(top = 24.dp)) {
                SectionHeading(stringResource(R.string.journey_otw_recent), Modifier.padding(bottom = 4.dp))
                routes.recent.forEach { route ->
                    RecentShortcut(route = route, onClick = { pick(route) })
                }
            }
        }
    }
}

/** h3 px-4 text-sm font-bold text-slate-600, haloed. */
@Composable
private fun SectionHeading(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        modifier = modifier
            .padding(horizontal = 16.dp)
            .semantics { heading() },
        style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, color = Slate600, shadow = textHalo()),
    )
}

/**
 * A recent pair: w-full flex items-center gap-3 px-4 py-3, the bold clock-back icon (20, slate-500),
 * then the names semibold, each truncating, a bold arrow (14, slate-500) between.
 */
@Composable
private fun RecentShortcut(route: RecentRouteRow, onClick: () -> Unit) {
    val description = stringResource(R.string.journey_recent_route_description, route.fromName, route.toName)
    val name = MaterialTheme.typography.bodyLarge.copy(
        fontSize = 16.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onBackground,
        shadow = textHalo(),
    )
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = description }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(imageVector = CommuteIcons.History, contentDescription = null, modifier = Modifier.size(20.dp), tint = Slate500)
        Row(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text = route.fromName, modifier = Modifier.weight(1f, fill = false), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Icon(imageVector = CommuteIcons.ArrowRight, contentDescription = null, modifier = Modifier.size(14.dp), tint = Slate500)
            Text(text = route.toName, modifier = Modifier.weight(1f, fill = false), style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
