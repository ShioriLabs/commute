package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.ExitBadge
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.ExitYellow
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.SignageNavy
import id.shiorilabs.commute.feature.station.R
import id.shiorilabs.commute.feature.station.domain.ExitSign
import id.shiorilabs.commute.feature.station.domain.SignKind
import id.shiorilabs.commute.feature.station.domain.StationExit
import id.shiorilabs.commute.feature.station.domain.groupExitSigns

/**
 * The station's exits, each as its board is printed: yellow, dark text, the signed code up front in
 * the board's inverse badge. Then the lines grouped as a rider reads them ([groupExitSigns]):
 * streets, nearby places, and connections as pills, the only tappable lines on a sign. A connection
 * that names a station or halte opens it. The web's `StationExits`.
 *
 * Draws nothing for a station with no exits recorded, which is most of them: the list is backfilled
 * station by station, so an empty one is "not yet", and a section saying so would only advertise
 * the gap.
 */
@Composable
fun StationExits(
    exits: List<StationExit>,
    modifier: Modifier = Modifier,
    onOpenStation: (stationId: String) -> Unit = {},
    onOpenAttributions: () -> Unit = {},
) {
    if (exits.isEmpty()) {
        return
    }
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeading(stringResource(R.string.station_exits_title))
        Column(
            modifier = Modifier.padding(top = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            exits.forEach { exit -> ExitSignCard(exit, onOpenStation) }
        }
        // OpenStreetMap's data is ODbL: credited wherever it is shown.
        if (exits.any { it.fromOsm }) {
            Column(modifier = Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp)) {
                Text(
                    text = stringResource(R.string.station_exits_osm_note),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = Gray600,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = stringResource(R.string.station_exits_osm_copyright),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = Gray600,
                    )
                    Text(
                        text = stringResource(R.string.station_exits_osm_link),
                        modifier = Modifier.clickable(role = Role.Button, onClick = onOpenAttributions),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
        }
    }
}

/** The body text of a sign: text-base, 16 over 24. */
private val SignText: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp, color = SignageNavy)

/** One exit's board: p-4 rounded-xl bg-exit text-signage, its lines gap-2 apart. A physical sign, so the same in the dark. */
@Composable
private fun ExitSignCard(exit: StationExit, onOpenStation: (String) -> Unit) {
    val groups = remember(exit.signs) { groupExitSigns(exit.signs) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(ExitYellow)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // Centred on the name's first line (h-lh), however the name wraps.
            Box(modifier = Modifier.height(24.dp.textScaled()), contentAlignment = Alignment.Center) {
                // Its own size whatever the line's: a small font's line is shorter than the badge.
                ExitBadge(code = exit.ref, inverse = true, modifier = Modifier.wrapContentHeight(unbounded = true))
            }
            Text(
                text = exit.name ?: stringResource(R.string.station_exit_default_name, exit.ref),
                modifier = Modifier.weight(1f),
                style = SignText,
                fontWeight = FontWeight.Bold,
            )
        }
        if (groups.streets.isNotEmpty()) {
            Text(text = groups.streets.joinToString { it.text }, style = SignText, fontWeight = FontWeight.SemiBold)
        }
        if (groups.landmarks.isNotEmpty()) {
            Text(
                text = groups.landmarks.joinToString { it.text },
                style = SignText.copy(color = SignageNavy.copy(alpha = 0.75f)),
            )
        }
        if (groups.connections.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                groups.connections.forEach { sign -> Connection(sign, onOpenStation) }
            }
        }
    }
}

/**
 * A connection on the sign, the board's own icon and text as a pill: px-2.5 py-1 rounded-lg
 * bg-white/70, text-sm semibold. A station id is `OPERATOR-CODE`, split at the first dash, which
 * opens that station; one without a station to open is still drawn as a pill, just not as a link.
 */
@Composable
private fun Connection(sign: ExitSign, onOpenStation: (String) -> Unit) {
    val target = sign.stationId?.takeIf { it.indexOf('-') > 0 }
    val shape = RoundedCornerShape(8.dp)
    Row(
        modifier = Modifier
            .clip(shape)
            .background(Color.White.copy(alpha = 0.7f), shape)
            .then(if (target != null) Modifier.clickable(role = Role.Button) { onOpenStation(target) } else Modifier)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // On the first line (h-lh), however the text wraps.
        Box(modifier = Modifier.height(20.dp.textScaled()), contentAlignment = Alignment.Center) {
            Icon(
                imageVector = if (sign.kind == SignKind.BUS) CommuteIcons.Bus else CommuteIcons.Train,
                contentDescription = null,
                modifier = Modifier.size(16.dp.textScaled()),
                tint = SignageNavy,
            )
        }
        Text(
            text = sign.text,
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp, color = SignageNavy),
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun StationExitsPreview() {
    CommutePreviewScaffold {
        StationExits(
            exits = listOf(
                StationExit(
                    id = "MRTJ-IST:B",
                    ref = "B",
                    name = "Jl. Pintu Satu Senayan",
                    signs = listOf(
                        ExitSign("Jl. Pintu Satu Senayan", kind = null, stationId = null),
                        ExitSign("Stasiun Palmerah", kind = SignKind.RAIL, stationId = "KCI-PLM"),
                        ExitSign("Halte Gelora Bung Karno", kind = SignKind.BUS, stationId = "TJ-H00201P"),
                    ),
                    fromOsm = false,
                ),
                StationExit(id = "MRTJ-IST:Utara", ref = "Utara", name = null, signs = emptyList(), fromOsm = true),
            ),
        )
    }
}
