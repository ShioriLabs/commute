package id.shiorilabs.commute.feature.journey.presentation

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.ConfirmUnpinDialog
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.time.rememberJakartaNow
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.fareShareUrl
import id.shiorilabs.commute.feature.journey.domain.journeyKey
import id.shiorilabs.commute.feature.journey.presentation.trip.tripRoute

/**
 * Cek Tarif, [Route.Otw]'s page: the web's `/fare` (fare-sheet/index.tsx). Where a station's OTW, a
 * saved pair on home and a shared link land; Temukan's route mode is the other way in.
 */
@Composable
internal fun FareScreen(
    route: Route.Otw,
    innerPadding: PaddingValues,
) {
    val viewModel = hiltViewModel<JourneyViewModel, JourneyViewModel.Factory>(
        creationCallback = { factory -> factory.create(route) },
    )
    val state by viewModel.state.collectAsStateWithLifecycle()
    val picker by viewModel.picker.collectAsStateWithLifecycle()
    val pickerText by viewModel.pickerText.collectAsStateWithLifecycle()
    val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    val shareTitle = stringResource(R.string.journey_share_title)

    LifecycleResumeEffect(viewModel) {
        viewModel.onResume()
        onPauseOrDispose { }
    }

    // A link carries the route being looked at; with no option open, that is the first.
    val firstJourney = (state.trip as? TripState.Loaded)?.answer?.journeys?.firstOrNull()
    val shareUrl = fareShareUrl(state.pair.fromId, state.pair.toId, state.criteria, firstJourney?.let(::journeyKey))
    val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()
    ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)

    // Boxes sit at 16dp and the panel insets its own text by another 16, so the title row, being
    // text, takes both.
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(PageGround)
            .verticalScroll(rememberScrollState())
            .padding(top = innerPadding.calculateTopPadding())
            .padding(start = 16.dp, top = 32.dp, end = 16.dp)
            .padding(bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 16.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.journey_fare_title),
                modifier = Modifier
                    .weight(1f)
                    .semantics { heading() },
                fontSize = 24.sp,
                lineHeight = 30.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
            routeSaved?.let { saved -> SaveRouteButton(saved = saved, onClick = viewModel::onToggleSaveRoute) }
            shareUrl?.let { url ->
                HeaderButton(
                    icon = CommuteIcons.Share,
                    description = stringResource(R.string.journey_share_description),
                    onClick = {
                        val send = Intent(Intent.ACTION_SEND)
                            .setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, url)
                            .putExtra(Intent.EXTRA_TITLE, shareTitle)
                        context.startActivity(Intent.createChooser(send, shareTitle))
                    },
                )
            }
            HeaderButton(
                icon = CommuteIcons.Close,
                description = stringResource(R.string.journey_fare_close),
                onClick = navigator::pop,
            )
        }

        FarePanel(
            state = state,
            picker = picker,
            pickerText = pickerText,
            now = rememberJakartaNow().atZone(JAKARTA).toInstant(),
            actions = viewModel.panelActions(
                onSelectJourney = { journey ->
                    val fromId = state.pair.fromId
                    val toId = state.pair.toId
                    if (fromId != null && toId != null) {
                        navigator.goTo(tripRoute(fromId, toId, journey, state.criteria))
                    }
                },
            ),
        )
    }
}

/** The pin beside share: the web's `SaveRouteButton`, round, 32dp. */
@Composable
internal fun SaveRouteButton(saved: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val haptics = LocalHapticFeedback.current
    HeaderButton(
        icon = if (saved) CommuteIcons.Pinned else CommuteIcons.Pin,
        description = stringResource(if (saved) R.string.journey_unsave_route else R.string.journey_save_route),
        onClick = {
            haptics.performHapticFeedback(if (saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
            onClick()
        },
        modifier = modifier,
    )
}

@Composable
private fun HeaderButton(icon: androidx.compose.ui.graphics.vector.ImageVector, description: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    CommuteIconButton(onClick = onClick, modifier = modifier.size(32.dp)) {
        Icon(imageVector = icon, contentDescription = description, modifier = Modifier.size(24.dp), tint = MaterialTheme.colorScheme.onBackground)
    }
}
