package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteButton
import id.shiorilabs.commute.core.ui.components.CommuteButtonIcon
import id.shiorilabs.commute.core.ui.components.CommuteButtonText
import id.shiorilabs.commute.core.ui.components.CommuteButtonVariant
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Blue500
import id.shiorilabs.commute.core.ui.theme.Blue700
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Gray700
import id.shiorilabs.commute.core.ui.theme.Green700
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.Amenity
import id.shiorilabs.commute.feature.station.domain.AmenityGroup
import id.shiorilabs.commute.feature.station.domain.AmenityVariant
import id.shiorilabs.commute.feature.station.domain.groupAmenities

// Tailwind's colours, as the web's station page uses them.

/** A section of the page under the departures: the web's `mt-8` and `px-4` heading. */
@Composable
internal fun SectionHeading(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        modifier = modifier
            .padding(horizontal = 16.dp)
            .semantics { heading() },
        style = MaterialTheme.typography.titleMedium,
        fontSize = 18.sp,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onBackground,
    )
}

/**
 * The station's facilities, the web's Fasilitas grid: icon over name, two columns to fit twice the
 * list on screen. Variants fold into one tile ([groupAmenities]: Toilet + Aksesibel, Lift + its
 * areas), and "Tersedia" is dropped, since being listed already says so.
 *
 * One bordered block rather than separate tiles: the 1dp gaps over the block's colour draw the inner
 * lines, and an odd count gets a blank cell so the last row shows no grey hole. Without facilities,
 * a line saying the data has none.
 */
@Composable
fun AmenityList(
    amenities: List<Amenity>,
    modifier: Modifier = Modifier,
) {
    val groups = remember(amenities) { groupAmenities(amenities) }
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeading(stringResource(R.string.station_amenities_title))
        if (groups.isEmpty()) {
            Text(
                text = stringResource(R.string.station_amenities_empty),
                modifier = Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp),
                style = MaterialTheme.typography.bodyLarge,
                color = Gray600,
            )
            return@Column
        }
        // grid grid-cols-2 gap-px mt-4 rounded-xl overflow-hidden border border-slate-200 bg-slate-200:
        // the border on the 12dp curve, and inside it overflow-hidden clips the tiles to the padding
        // edge's curve, 12 less the border's 1, so their square corners never cover the border.
        Column(
            modifier = Modifier
                .padding(top = 16.dp)
                .fillMaxWidth()
                .border(1.dp, Slate200, RoundedCornerShape(12.dp))
                .padding(1.dp)
                .clip(RoundedCornerShape(11.dp))
                .background(Slate200),
            verticalArrangement = Arrangement.spacedBy(1.dp),
        ) {
            groups.chunked(2).forEach { row ->
                // A row's cells share its height, as the grid's do.
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(IntrinsicSize.Min),
                    horizontalArrangement = Arrangement.spacedBy(1.dp),
                ) {
                    row.forEach { group ->
                        AmenityTile(group, Modifier.weight(1f).fillMaxHeight())
                    }
                    if (row.size == 1) {
                        Box(
                            Modifier
                                .weight(1f)
                                .fillMaxHeight()
                                .background(Paper),
                        )
                    }
                }
            }
        }
    }
}

/**
 * One tile: p-4 flex-col gap-2, at least 110dp tall (a cell with one line of description, as the
 * web measured it), so a row of bare names keeps the grid's rhythm.
 */
@Composable
private fun AmenityTile(group: AmenityGroup, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .background(Paper)
            .defaultMinSize(minHeight = 110.dp)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        AmenityIcon(group.iconType)
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = group.name,
                style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
            // Each variant as key over value: its label in the heavier weight (with the wheelchair
            // mark when accessible), its own qualifier under it. The plain variant has no label, so
            // only its qualifier shows, if any.
            group.variants
                .filter { it.label != null || it.text != null }
                .forEachIndexed { index, variant ->
                    AmenityVariantLines(variant, Modifier.padding(top = if (index == 0) 2.dp else 4.dp))
                }
        }
    }
}

private const val WHEELCHAIR_ID = "wheelchair"

/** text-sm: the label (font-semibold slate-700) over the qualifier (slate-600). */
@Composable
private fun AmenityVariantLines(variant: AmenityVariant, modifier: Modifier = Modifier) {
    val style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp)
    Column(modifier) {
        variant.label?.let { label ->
            val text = remember(label, variant.accessible) {
                buildAnnotatedString {
                    if (variant.accessible) {
                        appendInlineContent(WHEELCHAIR_ID, "♿")
                    }
                    append(label)
                }
            }
            val blue = Blue700
            Text(
                text = text,
                style = style,
                fontWeight = FontWeight.SemiBold,
                color = Slate700,
                inlineContent = mapOf(
                    // w-3.5 h-3.5 me-1: 14 wide and 4 of air before the label.
                    WHEELCHAIR_ID to InlineTextContent(
                        Placeholder(width = 18.sp, height = 14.sp, placeholderVerticalAlign = PlaceholderVerticalAlign.Center),
                    ) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.CenterStart) {
                            Icon(
                                imageVector = CommuteIcons.Wheelchair,
                                contentDescription = null,
                                modifier = Modifier.size(14.dp),
                                tint = blue,
                            )
                        }
                    },
                ),
            )
        }
        variant.text?.let { qualifier ->
            Text(text = qualifier, style = style, color = Slate600)
        }
    }
}

/** The web's amenity glyphs. Decorative: the label beside it says what it is. */
@Composable
private fun AmenityIcon(type: String) {
    val (icon, tint) = when (type) {
        "TOILET", "TOILET_ACCESSIBLE" -> CommuteIcons.Toilet to null
        "CHARGING_STATION" -> CommuteIcons.ChargingStation to null
        "ESCALATOR_UNPAID", "ESCALATOR_PAID" -> CommuteIcons.Escalator to null
        "ELEVATOR_UNPAID", "ELEVATOR_PAID" -> CommuteIcons.Elevator to null
        "PRAYING_ROOM" -> CommuteIcons.PrayingRoom to Green700
        "PARKING" -> CommuteIcons.Parking to Blue700
        "WIFI" -> CommuteIcons.Wifi to null
        "BIKE_PARKING" -> CommuteIcons.BikeParking to null
        "LOCKERS" -> CommuteIcons.Lockers to null
        "NURSING_ROOM" -> CommuteIcons.NursingRoom to null
        // Keeps the labels in one column when a type arrives that has no glyph yet.
        else -> null to null
    }
    Box(modifier = Modifier.size(24.dp)) {
        if (icon != null) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(24.dp),
                tint = tint ?: MaterialTheme.colorScheme.onBackground,
            )
        }
        if (type == "TOILET_ACCESSIBLE") {
            // The web badges the toilet with a wheelchair in a blue disc at its corner.
            Icon(
                imageVector = CommuteIcons.Wheelchair,
                contentDescription = null,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .offset(x = 2.dp, y = 2.dp)
                    .size(16.dp)
                    .background(Blue500, CircleShape)
                    .padding(1.dp),
                tint = Color.White,
            )
        }
    }
}

/** Opens the station's coordinates in Google Maps, the web's slate button. */
@Composable
fun OpenInMapsButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    CommuteButton(onClick = onClick, modifier = modifier.fillMaxWidth(), variant = CommuteButtonVariant.Secondary) {
        CommuteButtonText(stringResource(R.string.station_open_maps))
        CommuteButtonIcon(CommuteIcons.ExternalLink, contentDescription = stringResource(R.string.station_open_maps_description))
    }
}

/**
 * In memoriam, Stasiun Bekasi Timur. On 27 April 2026 a KRL struck a car on level crossing JPL 85
 * and the Argo Bromo Anggrek behind it could not stop; sixteen people were killed, every one of them
 * a woman, and around ninety injured.
 *
 * Ported from the web's `BekasiTimurMemorial` and deliberately as restrained: no icon, no colour, no
 * card. Its copy is plain and factual rather than the house voice; see the strings.
 */
@Composable
fun BekasiTimurMemorial(modifier: Modifier = Modifier) {
    Column(modifier = modifier.fillMaxWidth()) {
        HorizontalDivider(color = Slate200)
        Column(modifier = Modifier.padding(top = 24.dp)) {
            SectionHeading(stringResource(R.string.station_memorial_title))
            Text(
                text = stringResource(R.string.station_memorial_body),
                modifier = Modifier.padding(start = 16.dp, top = 12.dp, end = 16.dp),
                style = MaterialTheme.typography.bodyLarge,
                color = Gray700,
            )
            Text(
                text = stringResource(R.string.station_memorial_closing),
                modifier = Modifier.padding(start = 16.dp, top = 12.dp, end = 16.dp),
                style = MaterialTheme.typography.bodyLarge,
                color = Gray700,
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun AmenityListPreview() {
    CommutePreviewScaffold {
        AmenityList(
            amenities = listOf(
                Amenity("TOILET_ACCESSIBLE", null),
                Amenity("PRAYING_ROOM", null),
                Amenity("ESCALATOR_UNPAID", "Kedua sisi pintu masuk"),
                Amenity("PARKING", null),
                Amenity("SOMETHING_ADDED_LATER", null),
            ),
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun OpenInMapsButtonPreview() {
    CommutePreviewScaffold {
        OpenInMapsButton(onClick = {}, modifier = Modifier.padding(16.dp))
    }
}
