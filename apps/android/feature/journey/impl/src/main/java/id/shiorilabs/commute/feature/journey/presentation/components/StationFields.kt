package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.ext.shadowSm
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate400
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.PairEnd
import id.shiorilabs.commute.feature.journey.presentation.JourneyPreviewData
import id.shiorilabs.commute.feature.journey.presentation.PairEndpoint
import id.shiorilabs.commute.feature.search.domain.SearchLine
import java.time.Instant
import kotlin.math.pow

/** The label column's width in the label's own ems: 32 dp at the default 14 sp. */
internal const val LABEL_WIDTH_EM = 32f / 14f

/** How deep a field stacks a stop's roundels: the web caps the panel at two. */
internal const val ENDPOINT_ROUNDELS_MAX = 2

/** Each roundel behind the anchor sits this far under it, and this much smaller. */
private val RoundelOverlap = 16.dp
private const val ROUNDEL_STACK_SCALE = 0.85f

/**
 * The Dari and Ke fields in one card, the swap button straddling their divider and the settings
 * bar as the card's bottom row: the web's `FareFields`.
 */
@Composable
internal fun FareFields(
    origin: PairEndpoint?,
    destination: PairEndpoint?,
    criteria: JourneyCriteria,
    now: Instant,
    onPick: (PairEnd) -> Unit,
    onSwap: () -> Unit,
    onCriteriaChange: (JourneyCriteria) -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(12.dp)
    // mt-4 rounded-xl border-2 border-stone-200/40 divide-y-2 divide-stone-200/60 overflow-hidden
    Column(
        modifier = modifier
            .padding(top = 16.dp)
            .fillMaxWidth()
            .clip(shape)
            .border(2.dp, CardOutline, shape)
            .padding(2.dp),
    ) {
        Box {
            Column {
                RouteStationField(
                    label = stringResource(R.string.journey_from),
                    endpoint = origin,
                    onClick = { onPick(PairEnd.ORIGIN) },
                    armed = false,
                    query = "",
                    onQueryChange = {},
                    endPadding = 64.dp,
                )
                HorizontalDivider(thickness = 1.dp, color = RowDivider)
                RouteStationField(
                    label = stringResource(R.string.journey_to),
                    endpoint = destination,
                    onClick = { onPick(PairEnd.DESTINATION) },
                    armed = false,
                    query = "",
                    onQueryChange = {},
                    endPadding = 64.dp,
                )
            }
            Box(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 8.dp)
                    .zIndex(1f)
                    .shadowSm(CircleShape)
                    .background(Paper, CircleShape)
                    .border(2.dp, RowDivider, CircleShape)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClick = onSwap)
                    // p-3 inside a 2px border, which on web adds to the size.
                    .padding(14.dp),
            ) {
                Icon(
                    imageVector = CommuteIcons.Swap,
                    contentDescription = stringResource(R.string.journey_swap_description),
                    modifier = Modifier.size(20.dp),
                    tint = MaterialTheme.colorScheme.onBackground,
                )
            }
        }
        HorizontalDivider(thickness = 2.dp, color = RowDivider)
        CriteriaBar(criteria = criteria, now = now, onChange = onCriteriaChange, attached = true)
    }
}

/**
 * A stop's roundels stacked as a deck, the anchor (its last line) on top and readable, each behind
 * it smaller: the web's `EndpointMark`. A grey dot holds the column when there is nothing to show.
 */
@Composable
internal fun EndpointMark(lines: List<SearchLine>, operator: String?) {
    Box(modifier = Modifier.width(24.dp), contentAlignment = Alignment.CenterEnd) {
        if (lines.isEmpty()) {
            Box(
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(Slate300),
            )
        } else {
            lines.reversed().forEachIndexed { depth, line ->
                val scale = ROUNDEL_STACK_SCALE.pow(depth)
                LineRoundel(
                    code = line.lineCode,
                    color = line.colorCode,
                    operator = operator,
                    size = RoundelSize.SM,
                    modifier = Modifier
                        .zIndex((lines.size - depth).toFloat())
                        .offset(x = -RoundelOverlap * depth)
                        .graphicsLayer {
                            scaleX = scale
                            scaleY = scale
                            transformOrigin = TransformOrigin(1f, 0.5f)
                        },
                )
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun FareFieldsPreview() {
    val bogor = JourneyPreviewData.stations[0]
    val sudirman = JourneyPreviewData.stations[2]
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            FareFields(
                origin = PairEndpoint(bogor.id, bogor, bogor.name),
                destination = PairEndpoint(sudirman.id, sudirman, sudirman.name),
                criteria = JourneyCriteria(),
                now = JourneyPreviewData.now,
                onPick = {},
                onSwap = {},
                onCriteriaChange = {},
            )
        }
    }
}
