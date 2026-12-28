package id.shiorilabs.commute.core.ui.icons

import androidx.compose.ui.graphics.vector.ImageVector
import com.adamglin.PhosphorIcons
import com.adamglin.phosphoricons.Bold
import com.adamglin.phosphoricons.Duotone
import com.adamglin.phosphoricons.Fill
import com.adamglin.phosphoricons.bold.Alarm
import com.adamglin.phosphoricons.bold.ArrowBendDownRight
import com.adamglin.phosphoricons.bold.ArrowDown
import com.adamglin.phosphoricons.bold.ArrowLeft
import com.adamglin.phosphoricons.bold.ArrowRight
import com.adamglin.phosphoricons.bold.ArrowSquareOut
import com.adamglin.phosphoricons.bold.ArrowUp
import com.adamglin.phosphoricons.bold.ArrowsDownUp
import com.adamglin.phosphoricons.bold.ArrowsLeftRight
import com.adamglin.phosphoricons.bold.BellSimple
import com.adamglin.phosphoricons.bold.BellSimpleRinging
import com.adamglin.phosphoricons.bold.BellSimpleSlash
import com.adamglin.phosphoricons.bold.Bug
import com.adamglin.phosphoricons.bold.Bus
import com.adamglin.phosphoricons.bold.CalendarDots
import com.adamglin.phosphoricons.bold.CaretDown
import com.adamglin.phosphoricons.bold.CaretLeft
import com.adamglin.phosphoricons.bold.CaretRight
import com.adamglin.phosphoricons.bold.CaretUp
import com.adamglin.phosphoricons.bold.ClockCounterClockwise
import com.adamglin.phosphoricons.bold.Check
import com.adamglin.phosphoricons.bold.Clock
import com.adamglin.phosphoricons.bold.CornersIn
import com.adamglin.phosphoricons.bold.CreditCard
import com.adamglin.phosphoricons.bold.Info
import com.adamglin.phosphoricons.bold.MagnifyingGlass
import com.adamglin.phosphoricons.bold.NavigationArrow
import com.adamglin.phosphoricons.bold.PencilSimple
import com.adamglin.phosphoricons.bold.PersonSimpleRun
import com.adamglin.phosphoricons.bold.PersonSimpleWalk
import com.adamglin.phosphoricons.bold.Prohibit
import com.adamglin.phosphoricons.bold.PushPin
import com.adamglin.phosphoricons.bold.PushPinSlash
import com.adamglin.phosphoricons.bold.Receipt
import com.adamglin.phosphoricons.bold.ShareNetwork
import com.adamglin.phosphoricons.bold.SignIn
import com.adamglin.phosphoricons.bold.SignOut
import com.adamglin.phosphoricons.bold.SlidersHorizontal
import com.adamglin.phosphoricons.bold.Stack
import com.adamglin.phosphoricons.bold.TrainSimple
import com.adamglin.phosphoricons.bold.UploadSimple
import com.adamglin.phosphoricons.bold.Wheelchair
import com.adamglin.phosphoricons.bold.X
import com.adamglin.phosphoricons.duotone.Baby
import com.adamglin.phosphoricons.duotone.Bicycle
import com.adamglin.phosphoricons.duotone.Broadcast
import com.adamglin.phosphoricons.duotone.Elevator
import com.adamglin.phosphoricons.duotone.EscalatorUp
import com.adamglin.phosphoricons.duotone.LetterCircleP
import com.adamglin.phosphoricons.duotone.Lockers
import com.adamglin.phosphoricons.duotone.MapPin
import com.adamglin.phosphoricons.duotone.Plug
import com.adamglin.phosphoricons.duotone.StarAndCrescent
import com.adamglin.phosphoricons.duotone.Toilet
import com.adamglin.phosphoricons.duotone.Warning
import com.adamglin.phosphoricons.fill.Airplane
import com.adamglin.phosphoricons.fill.Archive
import com.adamglin.phosphoricons.fill.Armchair
import com.adamglin.phosphoricons.fill.ArrowCircleRight
import com.adamglin.phosphoricons.fill.Bus
import com.adamglin.phosphoricons.fill.CheckCircle
import com.adamglin.phosphoricons.fill.Coins
import com.adamglin.phosphoricons.fill.Database
import com.adamglin.phosphoricons.fill.Files
import com.adamglin.phosphoricons.fill.Flask
import com.adamglin.phosphoricons.fill.GearSix
import com.adamglin.phosphoricons.fill.HandHeart
import com.adamglin.phosphoricons.fill.House
import com.adamglin.phosphoricons.fill.Info
import com.adamglin.phosphoricons.fill.Lightning
import com.adamglin.phosphoricons.fill.LockSimple
import com.adamglin.phosphoricons.fill.MapPin
import com.adamglin.phosphoricons.fill.MapTrifold
import com.adamglin.phosphoricons.fill.MinusCircle
import com.adamglin.phosphoricons.fill.Moon
import com.adamglin.phosphoricons.fill.NavigationArrow as FillNavigationArrow
import com.adamglin.phosphoricons.fill.Palette
import com.adamglin.phosphoricons.fill.PersonSimpleWalk
import com.adamglin.phosphoricons.fill.PushPin
import com.adamglin.phosphoricons.fill.PushPinSimple
import com.adamglin.phosphoricons.fill.Subway
import com.adamglin.phosphoricons.fill.Ticket
import com.adamglin.phosphoricons.fill.Train
import com.adamglin.phosphoricons.fill.TrainRegional
import com.adamglin.phosphoricons.fill.TrainSimple
import com.adamglin.phosphoricons.fill.Tram
import com.adamglin.phosphoricons.fill.Trash
import com.adamglin.phosphoricons.fill.WarningCircle
import com.adamglin.phosphoricons.fill.XCircle

/**
 * The single place UI icons are resolved. Reference `CommuteIcons.<SemanticName>` at call sites —
 * never `PhosphorIcons.*` directly — so the icon library stays swappable from one file.
 */
object CommuteIcons {

    val Search: ImageVector = PhosphorIcons.Bold.MagnifyingGlass
    val Settings: ImageVector = PhosphorIcons.Fill.GearSix

    /** Opens the integration map, as the web's map card does. */
    val Map: ImageVector = PhosphorIcons.Fill.MapTrifold

    /** On the map: back to the whole of it, its attribution, and OTW's way in, as the web's. */
    val MapRecenter: ImageVector = PhosphorIcons.Bold.CornersIn
    val MapInfo: ImageVector = PhosphorIcons.Bold.Info

    /** The map's layer picker: the FDTJ artwork or the streets, as Google Maps' layers button. */
    val MapLayers: ImageVector = PhosphorIcons.Bold.Stack

    /** The map's debug panel, Experimental "Panel Debug Peta". */
    val MapDebug: ImageVector = PhosphorIcons.Bold.Bug
    val Fare: ImageVector = PhosphorIcons.Bold.Receipt
    val Close: ImageVector = PhosphorIcons.Bold.X

    /** Clears a text field. */
    val ClearField: ImageVector = PhosphorIcons.Fill.XCircle

    /** A station pinned to the home screen; [Pin] unpinned. */
    val Pinned: ImageVector = PhosphorIcons.Fill.PushPin
    val Pin: ImageVector = PhosphorIcons.Bold.PushPin

    /** Takes a pinned station off the home screen. */
    val Unpin: ImageVector = PhosphorIcons.Bold.PushPinSlash

    /** Opens the screen where pins are reordered. */
    val Edit: ImageVector = PhosphorIcons.Bold.PencilSimple

    /** Opens the debug frost tuner. */
    val Tune: ImageVector = PhosphorIcons.Bold.SlidersHorizontal

    /** Heads an amber notice: offline, or a station no train calls at any more. */
    val Warning: ImageVector = PhosphorIcons.Duotone.Warning

    /** Between a pair's two stations: Dari → Ke. */
    val ArrowRight: ImageVector = PhosphorIcons.Bold.ArrowRight

    /** Between a saved pair's two stations on Disimpan, in the web's pink. */
    val ArrowCircleRight: ImageVector = PhosphorIcons.Fill.ArrowCircleRight

    /** A link that leaves the app. */
    val ExternalLink: ImageVector = PhosphorIcons.Bold.ArrowSquareOut

    /** Back one page; [Chevron] trails a row that opens another. */
    val Back: ImageVector = PhosphorIcons.Bold.CaretLeft
    val Chevron: ImageVector = PhosphorIcons.Bold.CaretRight

    /** A pair asked for before: the OTW sheet's "Terakhir dicari". */
    val History: ImageVector = PhosphorIcons.Bold.ClockCounterClockwise

    /** A line's branch peeling off the way it isn't shown: tapping it shows that way instead. */
    val Branch: ImageVector = PhosphorIcons.Bold.ArrowBendDownRight

    /** Moves an entry one place up or down a list the rider orders. */
    val MoveUp: ImageVector = PhosphorIcons.Bold.CaretUp
    val MoveDown: ImageVector = PhosphorIcons.Bold.CaretDown

    /** Heading somewhere: the station page's OTW. The web mirrors it to point right. */
    val NavigationArrow: ImageVector = PhosphorIcons.Bold.NavigationArrow

    /** [NavigationArrow] filled: the OTW pill, and a station row's OTW once open. */
    val NavigationArrowFilled: ImageVector = PhosphorIcons.Fill.FillNavigationArrow

    /** A folded box that opens downwards: Temukan's folded Dari/Ke summary. */
    val Unfold: ImageVector = PhosphorIcons.Bold.CaretDown

    /** A station's full day: its "Jadwal". */
    val CalendarDots: ImageVector = PhosphorIcons.Bold.CalendarDots

    /** A walk between stations, beside its distance. */
    val Walk: ImageVector = PhosphorIcons.Bold.PersonSimpleWalk

    /* OTW, as the web's fare sheet draws it. */

    /** Swaps the trip's two ends. */
    val Swap: ImageVector = PhosphorIcons.Bold.ArrowsDownUp

    /** Turns the commute card the other way. */
    val Flip: ImageVector = PhosphorIcons.Bold.ArrowsLeftRight

    /** The OTW panel before a pair is chosen. */
    val Pair: ImageVector = PhosphorIcons.Duotone.MapPin

    /** A paid corridor transfer. */
    val Ticket: ImageVector = PhosphorIcons.Fill.Ticket

    /** The settings chip: payment, which networks, walking speed, and when. */
    val Payment: ImageVector = PhosphorIcons.Bold.CreditCard
    val Bus: ImageVector = PhosphorIcons.Bold.Bus
    val Train: ImageVector = PhosphorIcons.Bold.TrainSimple
    val Check: ImageVector = PhosphorIcons.Bold.Check
    val Excluded: ImageVector = PhosphorIcons.Bold.Prohibit
    val Run: ImageVector = PhosphorIcons.Bold.PersonSimpleRun
    val Clock: ImageVector = PhosphorIcons.Bold.Clock

    /** A walk's way out of one station and in at the next, on the OTW detail. */
    val ExitOut: ImageVector = PhosphorIcons.Bold.SignOut
    val ExitIn: ImageVector = PhosphorIcons.Bold.SignIn

    /** The walker on the OTW detail's rail. */
    val WalkFilled: ImageVector = PhosphorIcons.Fill.PersonSimpleWalk

    // The "why" tokens on a journey option (the web's LABEL_TOKENS and LAST_TRAIN_TOKEN).
    val TokenCheapest: ImageVector = PhosphorIcons.Fill.Coins
    val TokenFewestChanges: ImageVector = PhosphorIcons.Fill.Armchair
    val TokenLeastWalking: ImageVector = PhosphorIcons.Fill.PersonSimpleWalk
    val TokenShortestWait: ImageVector = PhosphorIcons.Fill.Lightning
    val TokenLastTrain: ImageVector = PhosphorIcons.Fill.Moon

    /** A trip's reminders: "Tambah Pengingat", "Ingatkan Aku", "Bangunkan Aku", none. */
    val Reminder: ImageVector = PhosphorIcons.Bold.BellSimple
    val ReminderPing: ImageVector = PhosphorIcons.Bold.BellSimpleRinging
    val ReminderWake: ImageVector = PhosphorIcons.Bold.Alarm
    val ReminderNone: ImageVector = PhosphorIcons.Bold.BellSimpleSlash

    /** The chosen row in a single-choice list. */
    val Selected: ImageVector = PhosphorIcons.Fill.CheckCircle

    /** Clears stored data. */
    val Delete: ImageVector = PhosphorIcons.Fill.Trash

    /** Takes one entry out of a list the rider edits, undoable until they leave. */
    val Remove: ImageVector = PhosphorIcons.Fill.MinusCircle
    val Share: ImageVector = PhosphorIcons.Bold.ShareNetwork

    /** Sends something of the rider's to Commute, as a trip's log. */
    val Upload: ImageVector = PhosphorIcons.Bold.UploadSimple

    /** "Laporkan masalah", under a detail page and in settings. */
    val ReportIssue: ImageVector = PhosphorIcons.Fill.WarningCircle

    /* The settings page's rows, as the web's settings sheet draws them. */
    val SavedStations: ImageVector = PhosphorIcons.Fill.PushPinSimple
    val CommutePlaces: ImageVector = PhosphorIcons.Fill.House

    /** Kept on this device. */
    val Private: ImageVector = PhosphorIcons.Fill.LockSimple
    val ManageData: ImageVector = PhosphorIcons.Fill.Archive
    val Location: ImageVector = PhosphorIcons.Fill.MapPin
    val Otw: ImageVector = PhosphorIcons.Fill.TrainSimple
    val Legal: ImageVector = PhosphorIcons.Fill.Files
    val DataPlatform: ImageVector = PhosphorIcons.Fill.Database
    val Support: ImageVector = PhosphorIcons.Fill.HandHeart
    val About: ImageVector = PhosphorIcons.Fill.Info
    val Experimental: ImageVector = PhosphorIcons.Fill.Flask
    val Appearance: ImageVector = PhosphorIcons.Fill.Palette

    /** The Kalayang's roundel: an aircraft in place of a line code. */
    val Airplane: ImageVector = PhosphorIcons.Fill.Airplane

    /*
     * Station facilities, as the web's station page draws them. Both escalators share one glyph
     * and both lifts another: Jak Lingko's up and down escalator marks mean direction of travel,
     * not which side of the gates it is, and the label already says that.
     */
    val Toilet: ImageVector = PhosphorIcons.Duotone.Toilet

    /** Badged onto [Toilet] for the accessible one. */
    val Wheelchair: ImageVector = PhosphorIcons.Bold.Wheelchair
    val ChargingStation: ImageVector = PhosphorIcons.Duotone.Plug
    val Escalator: ImageVector = PhosphorIcons.Duotone.EscalatorUp
    val Elevator: ImageVector = PhosphorIcons.Duotone.Elevator
    val PrayingRoom: ImageVector = PhosphorIcons.Duotone.StarAndCrescent
    val Parking: ImageVector = PhosphorIcons.Duotone.LetterCircleP
    val Wifi: ImageVector = PhosphorIcons.Duotone.Broadcast
    val BikeParking: ImageVector = PhosphorIcons.Duotone.Bicycle
    val Lockers: ImageVector = PhosphorIcons.Duotone.Lockers
    val NursingRoom: ImageVector = PhosphorIcons.Duotone.Baby

    // A hub's operator tiles, as filled mode glyphs, and its sides' arrows.
    val ModeRail: ImageVector = PhosphorIcons.Fill.Train
    val ModeAirportRail: ImageVector = PhosphorIcons.Fill.TrainRegional
    val ModeSubway: ImageVector = PhosphorIcons.Fill.Subway
    val ModeTram: ImageVector = PhosphorIcons.Fill.Tram
    val ModeBus: ImageVector = PhosphorIcons.Fill.Bus
    val ArrowUp: ImageVector = PhosphorIcons.Bold.ArrowUp
    val ArrowDown: ImageVector = PhosphorIcons.Bold.ArrowDown
    val ArrowLeft: ImageVector = PhosphorIcons.Bold.ArrowLeft
}
