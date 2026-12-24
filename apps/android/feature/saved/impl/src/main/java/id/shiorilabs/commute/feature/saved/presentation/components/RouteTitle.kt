package id.shiorilabs.commute.feature.saved.presentation.components

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.splitSponsor
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.lineColorOf
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.saved.R

/** A name not loaded yet: the title keeps its height rather than collapsing. */
private const val NAME_LOADING = "…"

/**
 * A pinned pair's title on the home feed, the web's saved-route heading in its O/D grammar: the
 * origin, then an arrow in the route's line colour ([arrowColor]) and the destination under it, a
 * long sponsor small and grey after its name. Stacked, so nothing truncates. It opens the pair on
 * the OTW page.
 *
 * Set in [StationTitle]'s padding, so the bar over the feed measures and slides the two alike.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun RouteTitle(
    fromName: String?,
    toName: String?,
    modifier: Modifier = Modifier,
    topInset: Dp = 0.dp,
    arrowColor: String? = null,
    onClick: (() -> Unit)? = null,
    onLongClick: (() -> Unit)? = null,
) {
    val haptics = LocalHapticFeedback.current
    val longClickLabel = stringResource(R.string.saved_title_edit_action)
    val from = fromName ?: NAME_LOADING
    val to = toName ?: NAME_LOADING
    val description = stringResource(R.string.saved_route_title_description, from, to)
    // h1 px-4 pt-5 pb-3, then the link's px-4.
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = topInset)
            .padding(horizontal = 16.dp)
            .then(
                if (onClick != null) {
                    Modifier.combinedClickable(
                        role = Role.Button,
                        onLongClickLabel = longClickLabel.takeIf { onLongClick != null },
                        onLongClick = onLongClick?.let { hold ->
                            {
                                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                hold()
                            }
                        },
                        onClick = onClick,
                    )
                } else {
                    Modifier
                },
            )
            .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 12.dp)
            .semantics(mergeDescendants = true) {
                heading()
                contentDescription = description
            },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            PairEnd(from)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = CommuteIcons.ArrowCircleRight,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp.textScaled()).arrowAura(),
                    tint = lineColorOf(arrowColor).lineStroke(),
                )
                PairEnd(to)
            }
        }
        if (onClick != null) {
            Icon(
                imageVector = CommuteIcons.Chevron,
                contentDescription = null,
                modifier = Modifier.size(16.dp),
                tint = Slate500,
            )
        }
    }
}

/** One end of the pair: text-xl leading-6 bold, a long sponsor xs semibold slate-600 after it. */
@Composable
private fun PairEnd(full: String) {
    val (name, sponsor) = splitSponsor(full)
    Text(
        text = buildAnnotatedString {
            append(name)
            if (sponsor != null) {
                withStyle(SpanStyle(fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Slate600)) {
                    append(" ")
                    append(sponsor)
                }
            }
        },
        style = MaterialTheme.typography.titleLarge.copy(
            fontSize = 20.sp,
            lineHeight = 24.sp,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        ),
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

@Preview(showBackground = true)
@Composable
private fun RouteTitlePreview() {
    CommutePreviewScaffold {
        RouteTitle(fromName = "Sudirman", toName = "Bogor")
    }
}
