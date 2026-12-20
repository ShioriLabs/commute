package id.shiorilabs.commute.feature.search.presentation.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.StoneLineDark
import id.shiorilabs.commute.core.ui.theme.themed
import id.shiorilabs.commute.feature.search.R
import id.shiorilabs.commute.feature.search.domain.SearchLine
import id.shiorilabs.commute.feature.search.domain.Searchable
import id.shiorilabs.commute.feature.search.presentation.highlightMatch
import id.shiorilabs.commute.feature.station.domain.sortMixedLinesForDisplay
import id.shiorilabs.commute.feature.station.presentation.components.RoundelList
import id.shiorilabs.commute.feature.station.presentation.sharedLineRoundel
import id.shiorilabs.commute.feature.station.presentation.sharedStationName

/** `border-stone-200/60`, the open row's two buttons. */
private val ChoiceOutline: Color
    @Composable get() = themed(Color(0x99E7E5E4), StoneLineDark)

/** `font-bold leading-tight` at the base size: 16/20. */
private val TitleStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold)

/** The stations, hubs and lines a row's marks are, in the station page's order. */
internal fun Searchable.marks(): List<SearchLine> = when (this) {
    is Searchable.Line -> listOf(line)
    is Searchable.Station -> sortMixedLinesForDisplay(lines, { it.operator }, { it.lineCode })
    is Searchable.Hub -> sortMixedLinesForDisplay(lines, { it.operator }, { it.lineCode })
}

/**
 * One search result or history row: the web's `SearchableItem`. The title with the matched part in
 * the brand colour, the roundels of the lines serving it with the subtitle beside them, and for a
 * station an OTW button that opens the row onto "Dari Sini" / "Ke Sini", and a pin that saves it.
 *
 * Picking a route end ([onPick]), the row fills it instead of opening the page, and OTW is gone.
 *
 * @param shared whether this is the row the rider opened, whose name and roundels fly into the
 *   station page and back. Only one row on screen may be, as the same station can be listed twice.
 */
@Composable
fun SearchResultItem(
    searchable: Searchable,
    query: String,
    onClick: () -> Unit,
    pinned: Boolean,
    onTogglePin: (stationId: String) -> Unit,
    modifier: Modifier = Modifier,
    onPick: (() -> Unit)? = null,
    onOtw: ((stationId: String) -> Unit)? = null,
    otwOpen: Boolean = false,
    onOtwChoose: (stationId: String, toHere: Boolean) -> Unit = { _, _ -> },
    shared: Boolean = false,
) {
    val highlight = MaterialTheme.colorScheme.primary
    val title = remember(searchable, query, highlight) { searchable.title.highlightMatch(query, highlight) }
    val stationId = (searchable as? Searchable.Station)?.stationId
    val sharedStationId = stationId?.takeIf { shared }
    val haptics = LocalHapticFeedback.current

    Column(modifier = modifier.padding(start = 16.dp, end = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 56.dp)
                    .clickable(role = Role.Button, onClick = onPick ?: onClick)
                    .padding(vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
            ) {
                Text(
                    text = title,
                    // The title alone flies into the station page's header.
                    modifier = sharedStationId?.let { Modifier.sharedStationName(it) } ?: Modifier,
                    style = TitleStyle,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                // Marks sit under the name rather than beside it: a hub can carry a dozen lines.
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    val marks = searchable.marks()
                    if (marks.isNotEmpty()) {
                        RoundelList(count = marks.size, size = RoundelSize.SM) { index, itemModifier ->
                            val line = marks[index]
                            LineRoundel(
                                code = line.lineCode,
                                color = line.colorCode,
                                // Read off the line itself, not the entry: a hub spans operators.
                                operator = line.operator,
                                size = RoundelSize.SM,
                                modifier = itemModifier
                                    .then(sharedStationId?.let { Modifier.sharedLineRoundel(it, line.key) } ?: Modifier)
                                    .clearAndSetSemantics { contentDescription = line.name },
                            )
                        }
                    }
                    searchable.subtitle?.let { subtitle ->
                        Text(text = subtitle, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, color = Slate600)
                    }
                }
            }
            if (stationId != null && onOtw != null) {
                val description = stringResource(R.string.search_row_otw, searchable.title)
                CommuteIconButton(
                    onClick = {
                        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                        onOtw(stationId)
                    },
                    modifier = Modifier.size(44.dp),
                ) {
                    Icon(
                        imageVector = if (otwOpen) CommuteIcons.NavigationArrowFilled else CommuteIcons.NavigationArrow,
                        contentDescription = description,
                        // Mirrored to point right.
                        modifier = Modifier
                            .size(24.dp)
                            .scale(scaleX = -1f, scaleY = 1f),
                        tint = if (otwOpen) MaterialTheme.colorScheme.primary else Slate500,
                    )
                }
            }
            if (stationId != null) {
                CommuteIconButton(
                    onClick = {
                        haptics.performHapticFeedback(if (pinned) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
                        onTogglePin(stationId)
                    },
                    modifier = Modifier.size(44.dp),
                ) {
                    Icon(
                        imageVector = if (pinned) CommuteIcons.Pinned else CommuteIcons.Pin,
                        contentDescription = stringResource(if (pinned) R.string.search_unpin else R.string.search_pin, searchable.title),
                        modifier = Modifier.size(24.dp),
                        tint = if (pinned) MaterialTheme.colorScheme.primary else Slate500,
                    )
                }
            }
        }
        if (stationId != null) {
            AnimatedVisibility(
                visible = otwOpen,
                enter = fadeIn(tween(250)) + slideInVertically(tween(250)) { 8 },
                exit = androidx.compose.animation.ExitTransition.None,
            ) {
                Row(
                    modifier = Modifier.padding(end = 8.dp, bottom = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OtwChoice(stringResource(R.string.search_row_from_here), Modifier.weight(1f)) {
                        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                        onOtwChoose(stationId, false)
                    }
                    OtwChoice(stringResource(R.string.search_row_to_here), Modifier.weight(1f)) {
                        haptics.performHapticFeedback(HapticFeedbackType.ContextClick)
                        onOtwChoose(stationId, true)
                    }
                }
            }
        }
    }
}

@Composable
private fun OtwChoice(text: String, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Text(
        text = text,
        modifier = modifier
            .background(Paper, shape)
            .border(2.dp, ChoiceOutline, shape)
            .clip(shape)
            .clickable(role = Role.Button, onClick = onClick)
            // py-2.5 inside a 2px border, which on web adds to the height.
            .padding(vertical = 12.dp),
        style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp),
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onBackground,
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
    )
}

@Preview(showBackground = true, backgroundColor = 0xFFFFFFFF)
@Composable
private fun SearchResultItemPreview() {
    CommutePreviewScaffold {
        SearchResultItem(
            searchable = Searchable.Station(
                title = "Manggarai",
                to = "/stations/KCI/MRI",
                keywords = listOf("manggarai", "mri"),
                subtitle = "Commuter Line",
                score = 95.0,
                stationId = "KCI-MRI",
                operator = "KCI",
                lines = listOf(
                    SearchLine("Lin Bogor", "B", "#EE3D43", "KCI"),
                    SearchLine("Lin Cikarang", "C", "#25B8EB", "KCI"),
                ),
            ),
            query = "mangga",
            onClick = {},
            pinned = true,
            onTogglePin = {},
            onOtw = {},
            otwOpen = true,
            modifier = Modifier.fillMaxWidth().searchBoxRow(first = true, last = true),
        )
    }
}
