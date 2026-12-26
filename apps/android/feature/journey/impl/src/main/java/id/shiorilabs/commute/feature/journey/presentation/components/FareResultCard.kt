package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.OPERATOR_NAMES
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Amber100
import id.shiorilabs.commute.core.ui.theme.Amber50
import id.shiorilabs.commute.core.ui.theme.Amber950
import id.shiorilabs.commute.core.ui.theme.Amber900
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.TimedLeg
import id.shiorilabs.commute.feature.journey.domain.estimatedDurationOf
import id.shiorilabs.commute.feature.journey.domain.formatDuration
import id.shiorilabs.commute.feature.journey.domain.formatKm
import id.shiorilabs.commute.feature.journey.domain.ArriveByNotice
import id.shiorilabs.commute.feature.journey.domain.arriveByNoticeOf
import id.shiorilabs.commute.feature.journey.domain.formatFare
import id.shiorilabs.commute.feature.journey.domain.formatRupiah
import id.shiorilabs.commute.feature.journey.domain.isLastTrain
import id.shiorilabs.commute.feature.journey.domain.resolveTimedLegs
import id.shiorilabs.commute.feature.journey.domain.rides
import id.shiorilabs.commute.feature.journey.domain.surchargedTransfers
import id.shiorilabs.commute.feature.journey.presentation.JourneyPreviewData
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Instant

/*
 * The web's `fare-sheet/fare-result-card.tsx`: the options to choose between, and one journey's
 * detail. On the web both pages share one card; Android opens the detail as the trip page.
 */

private val Small = 14.sp to 20.sp

/** The labels the answer uses, as small tokens over the list, after the last-train mark. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TokenLegend(journeys: List<Journey>) {
    val used = journeys.flatMap { it.labels }.toSet()
    val lastTrain = journeys.any { it.isLastTrain }
    val labels = LABEL_TOKENS.keys.filter { it in used }
    if (labels.isEmpty() && !lastTrain) return
    // px-4 pb-1 gap-x-3 gap-y-1 text-xs font-semibold text-slate-600, aria-hidden
    FlowRow(
        modifier = Modifier
            .padding(start = 16.dp, end = 16.dp, bottom = 4.dp)
            .clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        if (lastTrain) LegendEntry(LAST_TRAIN_TOKEN, stringResource(R.string.journey_last_train))
        labels.forEach { LegendEntry(LABEL_TOKENS.getValue(it), it.text()) }
    }
}

@Composable
private fun LegendEntry(token: Token, name: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(16.dp)
                .clip(CircleShape)
                .background(token.fill),
            contentAlignment = Alignment.Center,
        ) {
            Icon(imageVector = token.icon, contentDescription = null, modifier = Modifier.size(10.dp), tint = androidx.compose.ui.graphics.Color.White)
        }
        Text(text = name, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, color = Slate600)
    }
}

/**
 * The options page: how many there are, the token legend, then one row each in a single box.
 * Choosing one opens its trip page.
 */
@Composable
internal fun FareOptions(
    journeys: List<Journey>,
    lines: Map<String, LineInfo>,
    now: Instant,
    onSelect: (Journey) -> Unit,
    modifier: Modifier = Modifier,
    /** The deadline, on an answer to one. */
    arriveBy: Instant? = null,
    /** Asks again for now, once a deadline can't be met any more. */
    onLeaveNow: () -> Unit = {},
) {
    // article mt-6
    Column(modifier = modifier.padding(top = 24.dp)) {
        arriveByNoticeOf(journeys, arriveBy, now)?.let { ArriveByNoticeCard(it, onLeaveNow) }
        if (journeys.size > 1) {
            Box(
                modifier = Modifier
                    .height(32.dp)
                    .padding(horizontal = 16.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                Text(
                    text = stringResource(R.string.journey_options, journeys.size),
                    modifier = Modifier.semantics { heading() },
                    fontSize = Small.first,
                    lineHeight = Small.second,
                    fontWeight = FontWeight.Bold,
                    color = Slate600,
                )
            }
        }
        TokenLegend(journeys)
        // mt-2 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y-2 divide-stone-200/60
        val shape = RoundedCornerShape(12.dp)
        Column(
            modifier = Modifier
                .padding(top = 8.dp)
                .fillMaxWidth()
                .clip(shape)
                .background(Stone100)
                .border(2.dp, CardOutline, shape)
                .padding(2.dp),
        ) {
            journeys.forEachIndexed { index, journey ->
                if (index > 0) HorizontalDivider(thickness = 2.dp, color = RowDivider)
                JourneyOptionRow(journey = journey, lines = lines, now = now, onSelect = { onSelect(journey) }, arriveBy = arriveBy)
            }
        }
    }
}

/** Above an answer to a deadline that can't be met any more. The web's `ArriveByNotice`. */
@Composable
private fun ArriveByNoticeCard(notice: ArriveByNotice, onLeaveNow: () -> Unit) {
    // mb-3 p-4 bg-amber-100 text-amber-950 rounded-xl font-semibold gap-3
    Column(
        modifier = Modifier
            .padding(bottom = 12.dp)
            .fillMaxWidth()
            .background(Amber100, RoundedCornerShape(12.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = when (notice) {
                is ArriveByNotice.Missed -> stringResource(R.string.journey_deadline_missed, formatClock(notice.departureAt))
                is ArriveByNotice.MissedBus -> stringResource(R.string.journey_deadline_missed_bus, formatClock(notice.leaveBy))
                is ArriveByNotice.Late -> stringResource(R.string.journey_deadline_late, formatClock(notice.arriveBy))
            },
            style = MaterialTheme.typography.bodyLarge.merge(fontFeatureSettings = TABULAR),
            fontWeight = FontWeight.SemiBold,
            color = Amber950,
        )
        if (notice !is ArriveByNotice.Late) {
            Text(
                text = stringResource(R.string.journey_deadline_leave_now),
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(MaterialTheme.colorScheme.primary)
                    .clickable(role = Role.Button, onClick = onLeaveNow)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Bold,
                color = androidx.compose.ui.graphics.Color.White,
            )
        }
    }
}

/**
 * One journey under its summary: tonight's end of service, the steps, the recap, the fare
 * breakdown and the tariff disclaimer. The web's `JourneyDetail`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun JourneyDetail(
    journey: Journey,
    timed: List<TimedLeg>,
    lines: Map<String, LineInfo>,
    now: Instant,
    onPick: (legIndex: Int, tripId: String) -> Unit,
) {
    val surcharged = journey.surchargedTransfers
    val start = journey.rides.firstOrNull()
    val startAt = start?.departureAt
    val arrivalAt = journey.arrivalAt
    val recapDuration = if (startAt != null && arrivalAt != null) formatDuration(startAt, arrivalAt) else estimatedDurationOf(journey)

    // Tonight's service is over: say so, and when it starts again.
    journey.resumesAt?.let { resumesAt ->
        Text(
            text = stringResource(R.string.journey_service_ended, formatClock(resumesAt)),
            modifier = Modifier
                .padding(top = 16.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(4.dp))
                .background(Amber50)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            fontSize = Small.first,
            lineHeight = Small.second,
            fontWeight = FontWeight.SemiBold,
            color = Amber900,
        )
    }
    JourneyCards(journey = journey, timed = timed, lines = lines, now = now, onPick = onPick)

    // The journey in one line, after the itinerary that justifies it.
    FlowRow(
        modifier = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        recapDuration?.let { RecapText(it, strong = true) }
        RecapText(stringResource(R.string.journey_transfer_count, journey.transferCount))
        journey.totalFare?.let { RecapText(formatFare(it), strong = true) }
        RecapText(formatKm(journey.totalDistanceM))
    }

    // Why the fare is an odd one, such as Rp1.
    journey.segments.firstNotNullOfOrNull { it.fareLabel }?.let { label ->
        Text(
            text = label,
            modifier = Modifier.padding(start = 16.dp, top = 8.dp, end = 16.dp),
            fontSize = Small.first,
            lineHeight = Small.second,
            fontWeight = FontWeight.SemiBold,
            color = Slate600,
        )
    }

    if (journey.segments.size + surcharged.size > 1) {
        Column(modifier = Modifier.padding(top = 8.dp)) {
            Text(
                text = stringResource(R.string.journey_fare_breakdown),
                modifier = Modifier
                    .padding(horizontal = 16.dp)
                    .semantics { heading() },
                fontSize = 18.sp,
                lineHeight = 28.sp,
                fontWeight = FontWeight.Bold,
            )
            Column(modifier = Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                journey.segments.forEach { segment ->
                    BreakdownRow(
                        title = OPERATOR_NAMES[segment.operator] ?: segment.operator,
                        from = segment.from,
                        to = segment.to,
                        fare = segment.fare?.let(::formatFare) ?: stringResource(R.string.journey_fare_na),
                    )
                }
                surcharged.forEach { leg ->
                    BreakdownRow(
                        title = leg.corridorLabel.orEmpty(),
                        from = leg.from,
                        to = leg.to,
                        fare = leg.fare?.let(::formatRupiah).orEmpty(),
                    )
                }
            }
        }
    }

    Text(
        text = stringResource(R.string.journey_disclaimer),
        modifier = Modifier.padding(start = 16.dp, top = 24.dp, end = 16.dp),
        fontSize = 12.sp,
        lineHeight = 16.sp,
        color = Slate600,
    )
}

@Composable
private fun RecapText(text: String, strong: Boolean = false) {
    Text(
        text = text,
        fontSize = Small.first,
        lineHeight = Small.second,
        fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal,
        color = if (strong) Slate700 else Slate600,
        style = MaterialTheme.typography.bodyMedium.merge(fontFeatureSettings = TABULAR),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BreakdownRow(title: String, from: JourneyStop, to: JourneyStop, fare: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Stone100, RoundedCornerShape(4.dp))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(text = from.name, fontSize = Small.first, lineHeight = Small.second, color = Slate600)
                Icon(imageVector = CommuteIcons.Chevron, contentDescription = null, modifier = Modifier.size(12.dp), tint = Slate600)
                Text(text = to.name, fontSize = Small.first, lineHeight = Small.second, color = Slate600)
            }
        }
        Text(
            text = fare,
            fontSize = 16.sp,
            lineHeight = 24.sp,
            fontWeight = FontWeight.Bold,
            style = MaterialTheme.typography.bodyLarge.merge(fontFeatureSettings = TABULAR),
        )
    }
}

@Preview(showBackground = true, heightDp = 700)
@Composable
private fun FareOptionsPreview() {
    CommutePreviewScaffold {
        FareOptions(
            journeys = listOf(JourneyPreviewData.journey, JourneyPreviewData.directJourney),
            lines = JourneyPreviewData.lines,
            now = JourneyPreviewData.now,
            onSelect = {},
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

@Preview(showBackground = true, heightDp = 1400)
@Composable
private fun JourneyDetailPreview() {
    val journey = JourneyPreviewData.journey
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(horizontal = 16.dp)) {
            JourneySummary(journey = journey, lines = JourneyPreviewData.lines, now = JourneyPreviewData.now)
            JourneyDetail(
                journey = journey,
                timed = resolveTimedLegs(journey.legs, picks = emptyMap()),
                lines = JourneyPreviewData.lines,
                now = JourneyPreviewData.now,
                onPick = { _, _ -> },
            )
        }
    }
}
