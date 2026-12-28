package id.shiorilabs.commute.feature.journey.presentation.trip

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.LineBreak
import id.shiorilabs.commute.core.ui.color.lineStroke
import id.shiorilabs.commute.core.ui.components.ConfirmUnpinDialog
import id.shiorilabs.commute.core.ui.ext.arrowAura
import id.shiorilabs.commute.core.ui.ext.textScaled
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.feature.journey.domain.LINE_COLOR_FALLBACK
import id.shiorilabs.commute.feature.journey.domain.rides
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.remember
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import id.shiorilabs.commute.core.ui.components.ConnectedButtonGroup
import id.shiorilabs.commute.core.ui.components.connectedApart
import id.shiorilabs.commute.core.ui.components.connectedShape
import id.shiorilabs.commute.core.ui.ext.insetRing
import id.shiorilabs.commute.core.ui.ext.shadowSm
import id.shiorilabs.commute.core.ui.theme.Paper
import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import id.shiorilabs.commute.core.location.LocationPermissions
import id.shiorilabs.commute.core.location.rememberLocationPermissionRequest
import id.shiorilabs.commute.core.notification.rememberNotificationPermissionRequest
import id.shiorilabs.commute.core.time.formatClock
import id.shiorilabs.commute.core.ui.theme.Slate200
import id.shiorilabs.commute.feature.journey.domain.TRIP_START_LEAD
import id.shiorilabs.commute.feature.journey.domain.TripStart
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.theme.Slate600
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.chrisbanes.haze.hazeSource
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.components.CommuteCloseButton
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.NoticeBanner
import id.shiorilabs.commute.core.ui.components.ReportIssueLink
import id.shiorilabs.commute.core.ui.frost.FrostedHeaderPage
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.time.rememberNow
import id.shiorilabs.commute.core.ui.time.updatedAgoText
import id.shiorilabs.commute.feature.card.api.CardFareCheck
import id.shiorilabs.commute.feature.journey.R
import id.shiorilabs.commute.feature.journey.domain.FareSegment
import id.shiorilabs.commute.feature.journey.domain.ChangeStep
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyLabel
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.ServiceLine
import id.shiorilabs.commute.feature.journey.presentation.Problem
import id.shiorilabs.commute.feature.journey.presentation.FareResultSkeleton
import id.shiorilabs.commute.feature.journey.presentation.components.JourneyDetail
import id.shiorilabs.commute.feature.journey.presentation.components.JourneySummary
import id.shiorilabs.commute.feature.station.domain.LineInfo
import java.time.Instant

/**
 * One journey in full: the timeline, the recap and the fare breakdown, under a pinned header that
 * names the trip by its route bar, clock and fare, frosted once the page scrolls under it.
 */
@Composable
fun TripScreen(
    route: Route.Trip,
    innerPadding: PaddingValues,
    cardFareCheck: CardFareCheck,
    viewModel: TripViewModel = hiltViewModel<TripViewModel, TripViewModel.Factory>(
        creationCallback = { factory -> factory.create(route) },
    ),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val routeSaved by viewModel.routeSaved.collectAsStateWithLifecycle()
    val tripStart by viewModel.tripStart.collectAsStateWithLifecycle()
    val tripAsksLocation by viewModel.tripAsksLocation.collectAsStateWithLifecycle()
    val cardFare by viewModel.cardFare.collectAsStateWithLifecycle()
    val navigator = LocalNavigator.current
    val context = LocalContext.current
    val shareTitle = stringResource(R.string.journey_share_title)
    val unpinAsked by viewModel.unpinAsked.collectAsStateWithLifecycle()

    ConfirmUnpinDialog(unpinAsked, onConfirm = viewModel::onConfirmUnpin, onDismiss = viewModel::onDismissUnpin)
    TripContent(
        state = state,
        innerPadding = innerPadding,
        routeSaved = routeSaved,
        onToggleSaveRoute = viewModel::onToggleSaveRoute,
        tripStart = tripStart,
        tripAsksLocation = tripAsksLocation,
        cardFare = cardFare,
        cardFareCheck = cardFareCheck,
        onStartTrip = {
            viewModel.startTrip()
            navigator.goTo(Route.ActiveTrip)
        },
        onOpenTrip = { navigator.goTo(Route.ActiveTrip) },
        onPickDeparture = viewModel::onPickDeparture,
        onOpenMap = { navigator.goTo(Route.Map(route.fromId, route.toId, route.journeyKey, route.boardingClock)) },
        onRetry = viewModel::retry,
        onClose = navigator::pop,
        // Back to the options this was picked from when they sit right behind; otherwise (a saved
        // pair's row on home, a shared link) the OTW tab takes this page's place.
        onSeeOptions = {
            val behind = navigator.backStack.getOrNull(navigator.backStack.lastIndex - 1)
            if (behind is Route.Search || behind is Route.Otw) {
                navigator.pop()
            } else {
                navigator.replace(viewModel.optionsRoute())
            }
        },
        onShare = { url ->
            val send = Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, url)
                .putExtra(Intent.EXTRA_TITLE, shareTitle)
            context.startActivity(Intent.createChooser(send, shareTitle))
        },
    )
}

private object NoCardFareCheck : CardFareCheck {
    @Composable
    override fun Content(fare: Int, modifier: Modifier) = Unit
}

/** White like the OTW tab it opens from. */
private val TripBackground: Color
    @Composable get() = MaterialTheme.colorScheme.surfaceContainerLowest

/** How often the countdown to departure is looked at again. */
private const val CLOCK_TICK_MILLIS = 30_000L

/** Between the header and the page: the summary card brings its own `mt-2`. */
private val BodyTop = 8.dp

/** The trip page itself, for [TripScreen] and the map's route sheet ([MapRouteSheetImpl]). */
@Composable
internal fun TripContent(
    state: TripUiState,
    innerPadding: PaddingValues,
    onClose: () -> Unit,
    onShare: (String) -> Unit,
    onRetry: () -> Unit,
    onSeeOptions: () -> Unit,
    routeSaved: Boolean? = null,
    onToggleSaveRoute: () -> Unit = {},
    tripStart: TripStart? = null,
    tripAsksLocation: Boolean = true,
    cardFare: Int? = null,
    cardFareCheck: CardFareCheck = NoCardFareCheck,
    onStartTrip: () -> Unit = {},
    onOpenTrip: () -> Unit = {},
    onPickDeparture: (legIndex: Int, tripId: String) -> Unit = { _, _ -> },
    /** In the map's sheet: back to the options this was opened from. */
    onBack: (() -> Unit)? = null,
    /** The journey drawn on the map; none in the map's own sheet. */
    onOpenMap: (() -> Unit)? = null,
) {
    FrostedHeaderPage(
        surfaceColor = TripBackground,
        header = { TripHeader(innerPadding = innerPadding, state = state, onClose = onClose, onBack = onBack ?: onSeeOptions) },
    ) { headerHeight, listState, hazeState ->
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .hazeSource(hazeState),
            contentPadding = PaddingValues(
                start = 16.dp,
                top = headerHeight,
                end = 16.dp,
                bottom = innerPadding.calculateBottomPadding() + 32.dp,
            ),
        ) {
            // One item: the page is a single journey, not a list.
            item(key = "trip") {
                when (val trip = state.trip) {
                    TripPageState.Loading -> FareResultSkeleton()

                    TripPageState.Gone -> Problem(
                        text = stringResource(R.string.journey_trip_gone),
                        onRetry = onSeeOptions,
                        actionLabel = stringResource(R.string.journey_trip_see_options),
                        top = BodyTop,
                    )

                    TripPageState.NotFound -> Problem(text = stringResource(R.string.journey_not_found), top = BodyTop)

                    TripPageState.Failed -> Problem(text = stringResource(R.string.journey_failed), onRetry = onRetry, top = BodyTop)

                    is TripPageState.Loaded -> Column {
                        // No ride, no trip to start, pin or share: a walk alone has nothing to keep.
                        val hasRide = trip.journey.legs.any { it is JourneyLeg.Ride }
                        TripActions(
                            tripStart = tripStart,
                            asksLocation = tripAsksLocation,
                            routeSaved = routeSaved.takeIf { hasRide },
                            shareUrl = state.shareUrl.takeIf { hasRide },
                            onStartTrip = onStartTrip,
                            onOpenTrip = onOpenTrip,
                            onToggleSaveRoute = onToggleSaveRoute,
                            onShare = onShare,
                            onOpenMap = onOpenMap.takeIf { hasRide },
                            modifier = Modifier.padding(bottom = 24.dp),
                        )
                        cardFare?.let { cardFareCheck.Content(fare = it, modifier = Modifier.padding(bottom = 24.dp)) }
                        // From an old answer kept when a fresh one couldn't be had: its times may
                        // have moved on, so say how old it is.
                        if (trip.isOutdated) {
                            NoticeBanner(
                                message = stringResource(R.string.journey_outdated_banner),
                                detail = trip.updatedAt?.let { updatedAgoText(it) },
                                modifier = Modifier.padding(bottom = 24.dp),
                            )
                        }
                        // A minute-granular countdown, so a page left open keeps counting.
                        val now = rememberNow(CLOCK_TICK_MILLIS)
                        JourneySummary(journey = trip.journey, lines = state.lines, now = now)
                        JourneyDetail(
                            journey = trip.journey,
                            timed = trip.timed,
                            lines = state.lines,
                            now = now,
                            onPick = onPickDeparture,
                        )
                        ReportIssueLink(page = state.shareUrl, modifier = Modifier.padding(start = 16.dp, top = 32.dp, end = 16.dp))
                    }
                }
            }
        }
    }
}

/**
 * The route as the page's title: back to the options at the start, the pair's two ends at the
 * page-title size with the arrow in the first ride's colour (the folded pair's look, grown), and the
 * page's close at the end. Only the buttons while the journey loads.
 */
@Composable
private fun TripHeader(innerPadding: PaddingValues, state: TripUiState, onClose: () -> Unit, onBack: () -> Unit) {
    val journey = (state.trip as? TripPageState.Loaded)?.journey
    Row(
        modifier = Modifier
            .fillMaxWidth()
            // The status bar's height inside the header, so the frost reaches up behind it.
            .padding(top = innerPadding.calculateTopPadding())
            .padding(start = 12.dp, top = 16.dp, end = 24.dp, bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val backDescription = stringResource(R.string.journey_back_description)
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(CircleShape)
                .clickable(role = Role.Button, onClick = onBack)
                .clearAndSetSemantics {
                    contentDescription = backDescription
                    role = Role.Button
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(imageVector = CommuteIcons.Back, contentDescription = null, modifier = Modifier.size(24.dp), tint = MaterialTheme.colorScheme.onBackground)
        }
        Box(modifier = Modifier.weight(1f).padding(top = 5.dp)) {
            journey?.let { RouteTitle(it, state.lines) }
        }
        CommuteCloseButton(
            onClick = onClose,
            contentDescription = stringResource(R.string.journey_close_description),
        )
    }
}

/** `text-2xl leading-tight font-bold`, the Cek Tarif title's size. */
private val RouteTitleStyle: TextStyle
    @Composable get() = MaterialTheme.typography.headlineSmall.copy(
        fontSize = 24.sp,
        lineHeight = 30.sp,
        fontWeight = FontWeight.Bold,
        lineBreak = LineBreak.Heading,
    )

/** The journey's two ends, origin over the destination behind an arrow; names wrap, never truncate. */
@Composable
private fun RouteTitle(journey: Journey, lines: Map<String, LineInfo>) {
    val from = journey.legs.firstOrNull()?.from?.name ?: return
    val to = journey.legs.lastOrNull()?.to?.name ?: return
    val ride = journey.rides.firstOrNull()
    val accent = parseHexColor(ride?.let { lines[it.line]?.colorCode } ?: LINE_COLOR_FALLBACK)
    val spoken = "$from ${stringResource(R.string.journey_toward_spoken)} $to"
    Column(
        modifier = Modifier.clearAndSetSemantics {
            contentDescription = spoken
            heading()
        },
    ) {
        Text(text = from, style = RouteTitleStyle, color = MaterialTheme.colorScheme.onBackground)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            // The arrow centred on the name's first line.
            Box(modifier = Modifier.height(30.dp.textScaled()), contentAlignment = Alignment.Center) {
                Icon(imageVector = CommuteIcons.ArrowCircleRight, contentDescription = null, modifier = Modifier.size(24.dp.textScaled()).arrowAura(), tint = accent.lineStroke())
            }
            Text(text = to, style = RouteTitleStyle, color = MaterialTheme.colorScheme.onBackground)
        }
    }
}

/**
 * The page's one row of actions as the station page's connected group: "OTW!" filling it, then the
 * map and sharing, and last the pin, which stands apart as a full circle once the pair is saved.
 * TalkBack reads each in full.
 */
@Composable
private fun TripActions(
    tripStart: TripStart?,
    asksLocation: Boolean,
    routeSaved: Boolean?,
    shareUrl: String?,
    onStartTrip: () -> Unit,
    onOpenTrip: () -> Unit,
    onToggleSaveRoute: () -> Unit,
    onShare: (String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenMap: (() -> Unit)? = null,
) {
    if (tripStart == null && routeSaved == null && shareUrl == null && onOpenMap == null) return
    val haptics = LocalHapticFeedback.current
    // A button rounds its end when nothing follows, or only a saved pin, which stands apart.
    val pinJoins = routeSaved == false
    ConnectedButtonGroup(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
    ) {
        tripStart?.let {
            TripStartButton(
                start = it,
                asksLocation = asksLocation,
                onStart = onStartTrip,
                onOpen = onOpenTrip,
                last = onOpenMap == null && shareUrl == null && !pinJoins,
            )
        }
        onOpenMap?.let { open ->
            TripIconButton(
                description = stringResource(R.string.journey_open_map),
                icon = CommuteIcons.Map,
                first = tripStart == null,
                last = shareUrl == null && !pinJoins,
                onClick = open,
            )
        }
        shareUrl?.let { url ->
            TripIconButton(
                description = stringResource(R.string.journey_share_description),
                icon = CommuteIcons.Share,
                first = tripStart == null && onOpenMap == null,
                last = !pinJoins,
                onClick = { onShare(url) },
            )
        }
        routeSaved?.let { saved ->
            PinButton(
                saved = saved,
                first = tripStart == null && onOpenMap == null && shareUrl == null,
                onClick = {
                    haptics.performHapticFeedback(if (saved) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn)
                    onToggleSaveRoute()
                },
            )
        }
    }
}

/**
 * Trip mode's way in: "OTW!", or "Lihat perjalanan" while this journey is the one being followed.
 * The permissions it uses are asked for here, on the tap, and a refusal still starts the trip:
 * without location it runs on the clock, without notifications it only shows in the app.
 */
@Composable
private fun RowScope.TripStartButton(
    start: TripStart,
    asksLocation: Boolean,
    onStart: () -> Unit,
    onOpen: () -> Unit,
    last: Boolean,
) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val askLocation = rememberLocationPermissionRequest { onStart() }
    val askNotifications = rememberNotificationPermissionRequest {
        if (!asksLocation || locationGranted(context)) onStart() else askLocation()
    }
    val begin = {
        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
        when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !granted(context, Manifest.permission.POST_NOTIFICATIONS) ->
                askNotifications()
            asksLocation && !locationGranted(context) -> askLocation()
            else -> onStart()
        }
    }
    val enabled = start !is TripStart.TooEarly
    val label = when (start) {
        TripStart.Ready -> stringResource(R.string.journey_trip_start)
        TripStart.Running -> stringResource(R.string.journey_trip_open)
        is TripStart.TooEarly -> stringResource(R.string.journey_trip_too_early, formatClock(start.boardsAt.minus(TRIP_START_LEAD)))
    }
    val description = if (start == TripStart.Ready) stringResource(R.string.journey_trip_start_description) else label
    val onClick = if (start == TripStart.Running) onOpen else begin
    val interaction = remember { MutableInteractionSource() }
    val shape = connectedShape(first = true, last = last, interactionSource = interaction)
    val ink = MaterialTheme.colorScheme.onPrimary
    ActionPill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = MaterialTheme.colorScheme.primary,
        modifier = Modifier
            .weight(1f)
            .shadowSm(shape)
            .clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                if (enabled) onClick { onClick(); true }
            },
        horizontalPadding = 16.dp,
    ) {
        // Mirrored to point right, as the station page's OTW draws it.
        Icon(
            imageVector = CommuteIcons.NavigationArrow,
            contentDescription = null,
            modifier = Modifier
                .size(20.dp)
                .scale(scaleX = -1f, scaleY = 1f),
            tint = ink,
        )
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private fun granted(context: Context, permission: String) =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

private fun locationGranted(context: Context) = LocationPermissions.any { granted(context, it) }

/** A secondary action in the group: white, ringed, the icon in brand, as the station page's. */
@Composable
private fun TripIconButton(description: String, icon: ImageVector, first: Boolean, last: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val shape = connectedShape(first = first, last = last, interactionSource = interaction)
    ActionPill(
        onClick = onClick,
        enabled = true,
        shape = shape,
        interaction = interaction,
        container = Paper,
        ring = true,
        modifier = Modifier
            .shadowSm(shape)
            .clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                onClick { onClick(); true }
            },
        horizontalPadding = 12.dp,
    ) {
        Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(24.dp), tint = MaterialTheme.colorScheme.primary)
    }
}

/** The pin: brand on white, or white on brand once saved, when it stands apart as a full circle. */
@Composable
private fun PinButton(saved: Boolean, first: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val shape = connectedShape(first = first, last = true, saved = saved, interactionSource = interaction)
    val brand = MaterialTheme.colorScheme.primary
    val description = stringResource(if (saved) R.string.journey_unsave_route else R.string.journey_save_route)
    ActionPill(
        onClick = onClick,
        enabled = true,
        shape = shape,
        interaction = interaction,
        container = if (saved) brand else Paper,
        ring = true,
        modifier = Modifier
            .padding(start = connectedApart(saved))
            .shadowSm(shape)
            .clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                onClick { onClick(); true }
            },
        horizontalPadding = 12.dp,
    ) {
        Icon(
            imageVector = if (saved) CommuteIcons.Unpin else CommuteIcons.Pin,
            contentDescription = null,
            modifier = Modifier.size(24.dp),
            tint = if (saved) MaterialTheme.colorScheme.onPrimary else brand,
        )
    }
}

/** A button of the group: its fill, an optional inset ring, centred content with gap-2, py-3. */
@Composable
private fun ActionPill(
    onClick: () -> Unit,
    enabled: Boolean,
    shape: Shape,
    interaction: MutableInteractionSource,
    container: Color,
    modifier: Modifier,
    horizontalPadding: Dp,
    ring: Boolean = false,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = modifier
            .fillMaxHeight()
            .clip(shape)
            .background(container, shape)
            .then(if (ring) Modifier.insetRing(shape, 0.1f) else Modifier)
            .alpha(if (enabled) 1f else 0.5f)
            .clickable(
                interactionSource = interaction,
                indication = LocalIndication.current,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = horizontalPadding, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

private val previewJourney = run {
    val sudirman = JourneyStop("KCI-SUD", "Sudirman")
    val dukuhAtas = JourneyStop("MRTJ-DKA", "Dukuh Atas BNI")
    val lebakBulus = JourneyStop("MRTJ-LBB", "Lebak Bulus Grab")
    Journey(
        legs = listOf(
            JourneyLeg.Transfer(
                sudirman, dukuhAtas, distanceM = 90, fare = null, corridorLabel = null,
                steps = listOf(ChangeStep.Walk(sudirman, dukuhAtas, distanceM = 90, durationS = 209), ChangeStep.Gate(out = false, tap = true)),
            ),
            JourneyLeg.Ride(
                line = "MRTJ:M",
                operator = "MRTJ",
                from = dukuhAtas,
                to = lebakBulus,
                stationCount = 13,
                stops = listOf(dukuhAtas, JourneyStop("MRTJ-BLM", "Blok M BCA"), lebakBulus),
                headsign = "Lebak Bulus Grab",
                distanceM = 15_700,
                serviceLines = listOf(ServiceLine("MRTJ:M", "Lebak Bulus Grab")),
                departureAt = Instant.parse("2026-10-05T02:23:20Z"),
                arrivalAt = Instant.parse("2026-10-05T02:49:50Z"),
                lastService = false,
                platformCode = null,
            ),
        ),
        segments = listOf(FareSegment("MRTJ", dukuhAtas, lebakBulus, 14_000)),
        totalFare = 14_000,
        totalDistanceM = 15_790,
        transferCount = 0,
        labels = listOf(JourneyLabel.LEAST_WALKING),
        boardings = 1,
        walkDistanceM = 90,
        arrivalAt = Instant.parse("2026-10-05T02:49:50Z"),
    )
}

@Preview(showBackground = true, heightDp = 1200)
@Composable
private fun TripLoadedPreview() {
    CommutePreviewScaffold {
        TripContent(
            state = TripUiState(
                trip = TripPageState.Loaded(previewJourney),
                lines = mapOf("MRTJ:M" to LineInfo("MRT Lin Utara-Selatan", "M", "#DD0067", "MRTJ")),
                shareUrl = "https://commute.shiorilabs.id/fare?from=KCI-SUD&to=MRTJ-LBB",
            ),
            innerPadding = PaddingValues(),
            routeSaved = false,
            onClose = {},
            onShare = {},
            onRetry = {},
            onSeeOptions = {},
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun TripGonePreview() {
    CommutePreviewScaffold {
        TripContent(
            state = TripUiState(trip = TripPageState.Gone),
            innerPadding = PaddingValues(),
            onClose = {},
            onShare = {},
            onRetry = {},
            onSeeOptions = {},
        )
    }
}
