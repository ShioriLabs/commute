package id.shiorilabs.commute.feature.journey.presentation.components

import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteBottomSheet
import id.shiorilabs.commute.core.ui.ext.shadowSm
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Pink700
import id.shiorilabs.commute.core.ui.theme.Pink800
import id.shiorilabs.commute.core.ui.theme.Rose100
import id.shiorilabs.commute.core.ui.theme.Rose50
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.TABULAR
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.Modes
import id.shiorilabs.commute.feature.journey.domain.PaymentMethod
import id.shiorilabs.commute.feature.journey.domain.WalkingSpeed
import id.shiorilabs.commute.feature.journey.domain.formatDepartureLabel
import id.shiorilabs.commute.feature.journey.presentation.JourneyPreviewData
import id.shiorilabs.commute.core.ui.theme.Stone100 as Stone100Solid
import java.time.Instant

/** Which criteria sheet is up: one union, so the two can never both be open. */
internal enum class OpenCriterion { ALL, DEPARTURE }

@Composable
internal fun PaymentMethod.label(): String = stringResource(
    when (this) {
        PaymentMethod.STORED_VALUE -> R.string.journey_payment_stored_value
        PaymentMethod.QRIS_TAP -> R.string.journey_payment_qris
    },
)

@Composable
internal fun PaymentMethod.shortLabel(): String = stringResource(
    when (this) {
        PaymentMethod.STORED_VALUE -> R.string.journey_payment_stored_value_short
        PaymentMethod.QRIS_TAP -> R.string.journey_payment_qris_short
    },
)

@Composable
internal fun PaymentMethod.description(): String = stringResource(
    when (this) {
        PaymentMethod.STORED_VALUE -> R.string.journey_payment_stored_value_description
        PaymentMethod.QRIS_TAP -> R.string.journey_payment_qris_description
    },
)

@Composable
internal fun Modes.label(): String = stringResource(
    when (this) {
        Modes.ALL -> R.string.journey_modes_all
        Modes.RAIL -> R.string.journey_modes_rail
    },
)

@Composable
internal fun Modes.description(): String = stringResource(
    when (this) {
        Modes.ALL -> R.string.journey_modes_all_description
        Modes.RAIL -> R.string.journey_modes_rail_description
    },
)

@Composable
internal fun WalkingSpeed.label(): String = stringResource(
    when (this) {
        WalkingSpeed.BRISK -> R.string.journey_walking_brisk
        WalkingSpeed.AVERAGE -> R.string.journey_walking_average
        WalkingSpeed.SLOW -> R.string.journey_walking_slow
        WalkingSpeed.SLOWEST -> R.string.journey_walking_slowest
    },
)

/** One word, for the chip: "Pelan banget" loses its intensifier there. */
@Composable
internal fun WalkingSpeed.shortLabel(): String =
    if (this == WalkingSpeed.SLOWEST) stringResource(R.string.journey_walking_slowest_short) else label()

@Composable
internal fun WalkingSpeed.description(): String = stringResource(
    when (this) {
        WalkingSpeed.BRISK -> R.string.journey_walking_brisk_description
        WalkingSpeed.AVERAGE -> R.string.journey_walking_average_description
        WalkingSpeed.SLOW -> R.string.journey_walking_slow_description
        WalkingSpeed.SLOWEST -> R.string.journey_walking_slowest_description
    },
)

/** The bar's value line: `text-xs font-bold`, as tall as a line. */
private val ValueStyle: TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold)

/**
 * The persistent settings rail under the Dari/Ke fields: three equal cells (payment, modes, walking
 * speed), each its icon over its current value and tinted only when off the default, then the
 * departure, weighted wider and never narrower than its label. The three open one settings sheet;
 * the departure its wheels. The web's `CriteriaBar`.
 *
 * [attached]: the Dari/Ke card's bottom row, which supplies the border and corners; alone it is its
 * own box.
 */
@Composable
internal fun CriteriaBar(
    criteria: JourneyCriteria,
    now: Instant,
    onChange: (JourneyCriteria) -> Unit,
    modifier: Modifier = Modifier,
    attached: Boolean = false,
) {
    var open by rememberSaveable { mutableStateOf<OpenCriterion?>(null) }
    val defaults = JourneyCriteria()
    val haptics = LocalHapticFeedback.current
    val openSheet = { criterion: OpenCriterion ->
        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
        open = criterion
    }
    val departureLabel = formatDepartureLabel(criteria.departure, now)
    val shape = RoundedCornerShape(12.dp)
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .then(if (attached) Modifier else Modifier.padding(top = 12.dp).clip(shape).border(2.dp, CardOutline, shape)),
    ) {
        val inner = if (attached) maxWidth else maxWidth - 4.dp
        // flex 3 : 1.75, the departure never narrower than its label and its px-3.
        val labelWidth = with(density) { measurer.measure(departureLabel, ValueStyle.merge(fontFeatureSettings = TABULAR)).size.width.toDp() }
        val departureWidth = maxOf((inner - 2.dp) * (1.75f / 4.75f), labelWidth + 24.dp)
        Row(
            modifier = Modifier
                .padding(if (attached) 0.dp else 2.dp)
                .fillMaxWidth()
                .height(IntrinsicSize.Min)
                .background(Stone100),
        ) {
            val settingsDescription = stringResource(
                R.string.journey_settings_description,
                criteria.paymentMethod.label(),
                criteria.modes.label(),
                criteria.walking.label(),
            )
            Row(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clickable { openSheet(OpenCriterion.ALL) }
                    .clearAndSetSemantics {
                        contentDescription = settingsDescription
                        role = Role.Button
                    },
            ) {
                ChipSegment(modified = criteria.paymentMethod != defaults.paymentMethod, last = false) { tint ->
                    Icon(CommuteIcons.Payment, contentDescription = null, modifier = Modifier.size(16.dp), tint = tint)
                    ValueText(criteria.paymentMethod.shortLabel(), tint)
                }
                ChipSegment(modified = criteria.modes != defaults.modes, last = false) { tint ->
                    Icon(CommuteIcons.Bus, contentDescription = null, modifier = Modifier.size(16.dp), tint = tint)
                    Row(Modifier.height(16.dp.textScaled()), verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = if (criteria.modes == Modes.ALL) CommuteIcons.Check else CommuteIcons.Excluded,
                            contentDescription = null,
                            modifier = Modifier.size(14.dp.textScaled()),
                            tint = tint,
                        )
                    }
                }
                ChipSegment(modified = criteria.walking != defaults.walking, last = true) { tint ->
                    WalkingIcon(speed = criteria.walking, height = 16.dp, tint = tint, reserve = false)
                    ValueText(criteria.walking.shortLabel(), tint)
                }
            }
            VerticalDivider(thickness = 2.dp, color = RowDivider)
            val picked = criteria.departure !is Departure.Now
            val departureDescription = departureLabel.lowercase().let {
                if (criteria.departure is Departure.ArriveBy) it else stringResource(R.string.journey_departure_description, it)
            }
            val tint = if (picked) Pink800 else Slate600
            Column(
                modifier = Modifier
                    .width(departureWidth)
                    .fillMaxHeight()
                    .background(if (picked) Rose100 else Color.Transparent)
                    .clickable { openSheet(OpenCriterion.DEPARTURE) }
                    .clearAndSetSemantics {
                        contentDescription = departureDescription
                        role = Role.Button
                    }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
            ) {
                Icon(CommuteIcons.Clock, contentDescription = null, modifier = Modifier.size(16.dp), tint = tint)
                Text(departureLabel, style = ValueStyle.merge(fontFeatureSettings = TABULAR), color = tint, maxLines = 1, softWrap = false)
            }
        }
    }

    when (open) {
        null -> Unit
        OpenCriterion.ALL -> CriteriaSettingsSheet(criteria = criteria, onChange = onChange, onDismiss = { open = null })
        OpenCriterion.DEPARTURE -> DepartureSheet(
            departure = criteria.departure,
            onSelect = { onChange(criteria.copy(departure = it)) },
            onDismiss = { open = null },
        )
    }
}

/** One setting in the bar: its icon over its value, a 2 dp rule on its right unless [last]. */
@Composable
private fun androidx.compose.foundation.layout.RowScope.ChipSegment(
    modified: Boolean,
    last: Boolean,
    content: @Composable (tint: Color) -> Unit,
) {
    val rule = RowDivider
    Column(
        modifier = Modifier
            .weight(1f)
            .fillMaxHeight()
            .then(
                if (last) {
                    Modifier
                } else {
                    Modifier.drawWithContent {
                        drawContent()
                        val w = 2.dp.toPx()
                        drawRect(rule, Offset(size.width - w, 0f), Size(w, size.height))
                    }
                },
            )
            .background(if (modified) Rose100 else Color.Transparent)
            .padding(end = if (last) 0.dp else 2.dp)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
    ) {
        content(if (modified) Pink800 else Slate600)
    }
}

@Composable
private fun ValueText(text: String, tint: Color) {
    Row(Modifier.height(16.dp.textScaled()), verticalAlignment = Alignment.CenterVertically) {
        Text(text = text, style = ValueStyle, color = tint, maxLines = 1, softWrap = false)
    }
}

/**
 * A walker with speed lines trailing it, three at the top tier down to none, the count being what
 * tells four near-identical figures apart; the top tier runs. In a list the lines' slot is kept even
 * empty so the figures stand in one column; alone in the chip ([reserve] false) it collapses.
 */
@Composable
internal fun WalkingIcon(speed: WalkingSpeed, height: Dp, tint: Color, modifier: Modifier = Modifier, reserve: Boolean = true) {
    val lines = when (speed) {
        WalkingSpeed.BRISK -> 3
        WalkingSpeed.AVERAGE -> 2
        WalkingSpeed.SLOW -> 1
        WalkingSpeed.SLOWEST -> 0
    }
    Row(modifier = modifier.height(height), verticalAlignment = Alignment.CenterVertically) {
        if (lines > 0 || reserve) {
            Canvas(modifier = Modifier.width(height / 2).fillMaxHeight()) {
                val unit = size.height / 16f
                listOf(5f, 8f, 11f).take(lines).forEachIndexed { index, y ->
                    drawLine(
                        color = tint,
                        start = Offset((1f + index) * unit, y * unit),
                        end = Offset(7f * unit, y * unit),
                        strokeWidth = 1.75f * unit,
                        cap = StrokeCap.Round,
                    )
                }
            }
        }
        Icon(
            imageVector = if (speed == WalkingSpeed.BRISK) CommuteIcons.Run else CommuteIcons.Walk,
            contentDescription = null,
            modifier = Modifier.size(height),
            tint = tint,
        )
    }
}

/**
 * Every standing criterion in one sheet; changes apply as they are tapped. The descriptions are why
 * these are not inline toggles on the bar. The web's `CriteriaSettingsSheet`.
 */
@Composable
private fun CriteriaSettingsSheet(criteria: JourneyCriteria, onChange: (JourneyCriteria) -> Unit, onDismiss: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val set = { next: JourneyCriteria ->
        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
        onChange(next)
    }
    val title = stringResource(R.string.journey_settings)
    CommuteBottomSheet(
        title = title,
        closeDescription = stringResource(R.string.journey_sheet_close, title.lowercase()),
        onDismiss = onDismiss,
    ) {
        Column(
            modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            SettingsSection(title = stringResource(R.string.journey_payment), hint = criteria.paymentMethod.description()) {
                Segmented(
                    options = PaymentMethod.entries.map { it to it.shortLabel() },
                    selected = criteria.paymentMethod,
                    onSelect = { set(criteria.copy(paymentMethod = it)) },
                )
            }
            SettingsSection(title = stringResource(R.string.journey_modes), hint = criteria.modes.description()) {
                Segmented(
                    options = Modes.entries.map { it to it.label() },
                    selected = criteria.modes,
                    onSelect = { set(criteria.copy(modes = it)) },
                )
            }
            SettingsSection(title = stringResource(R.string.journey_walking_speed)) {
                Column(modifier = Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    WalkingSpeed.entries.chunked(2).forEach { pair ->
                        Row(modifier = Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            pair.forEach { speed ->
                                WalkingTile(
                                    speed = speed,
                                    selected = speed == criteria.walking,
                                    onClick = { set(criteria.copy(walking = speed)) },
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxHeight(),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsSection(title: String, hint: String? = null, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, color = Slate600)
        content()
        if (hint != null) {
            Text(hint, modifier = Modifier.padding(horizontal = 4.dp), fontSize = 12.sp, lineHeight = 16.sp, color = Slate600)
        }
    }
}

/** `flex p-1 gap-1 rounded-xl bg-stone-100`, the chosen one a white raised plate. */
@Composable
internal fun <T> Segmented(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, label: String? = null) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Stone100Solid)
            .padding(4.dp)
            .then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        // The web's white thumb on stone; in dark, Paper is the track's own colour, so one step up.
        val thumb = if (LocalDarkTheme.current) MaterialTheme.colorScheme.surfaceContainerHighest else Paper
        options.forEach { (value, label) ->
            val isSelected = value == selected
            val shape = RoundedCornerShape(8.dp)
            Text(
                text = label,
                modifier = Modifier
                    .weight(1f)
                    .then(if (isSelected) Modifier.shadowSm(shape) else Modifier)
                    .clip(shape)
                    .background(if (isSelected) thumb else Color.Transparent)
                    .selectable(selected = isSelected, role = Role.RadioButton) { onSelect(value) }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                fontSize = 14.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.Bold,
                color = if (isSelected) Pink700 else Slate600,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun WalkingTile(speed: WalkingSpeed, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(12.dp)
    val brand = androidx.compose.material3.MaterialTheme.colorScheme.primary
    Column(
        modifier = modifier
            .clip(shape)
            .background(if (selected) Rose50 else Stone100Solid)
            .then(if (selected) Modifier.border(2.dp, brand, shape) else Modifier)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        WalkingIcon(speed = speed, height = 24.dp, tint = Slate600, reserve = false)
        Text(speed.label(), fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, color = if (selected) Pink700 else androidx.compose.ui.graphics.Color.Unspecified)
        Text(speed.description(), fontSize = 12.sp, lineHeight = 16.sp, color = Slate600)
    }
}

@Preview(showBackground = true)
@Composable
private fun CriteriaBarPreview() {
    CommutePreviewScaffold {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CriteriaBar(criteria = JourneyCriteria(), now = JourneyPreviewData.now, onChange = {})
            CriteriaBar(
                criteria = JourneyCriteria(
                    paymentMethod = PaymentMethod.QRIS_TAP,
                    departure = Departure.At(JourneyPreviewData.now.plusSeconds(40 * 60)),
                    modes = Modes.RAIL,
                    walking = WalkingSpeed.SLOW,
                ),
                now = JourneyPreviewData.now,
                onChange = {},
            )
        }
    }
}
