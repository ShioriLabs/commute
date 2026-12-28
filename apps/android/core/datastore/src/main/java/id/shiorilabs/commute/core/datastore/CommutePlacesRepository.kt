package id.shiorilabs.commute.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import id.shiorilabs.commute.core.datastore.qualifier.CommutePlacesDataStore
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import java.time.DayOfWeek
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.roundToInt

/** A station near one of the rider's places. */
data class CommutePlace(
    /** `OPERATOR-CODE`. */
    val stationId: String,
    /** From the door to the platform. */
    val minutes: Int = DEFAULT_PLACE_MINUTES,
)

/** Where the rider lives and goes, and when (Pengaturan → Rumah & Tujuan). The web's `CommutePlaces`. */
data class CommutePlaces(
    val home: CommutePlace? = null,
    val other: CommutePlace? = null,
    val back: CommuteBack = CommuteBack(),
    /** When to be at the other place, as a minute of the day. */
    val startsAt: Int = 9 * 60,
    /** When they can leave it. Before [startsAt] on a night shift. */
    val endsAt: Int = 17 * 60,
    /** The weekdays [startsAt] falls on. */
    val days: Set<DayOfWeek> = WORKDAYS,
    /** Go on public holidays too. */
    val holidays: Boolean = false,
    /** Remind them when to leave home for the other place. Android only, as [remindHome]. */
    val remindOut: Boolean = false,
    /** Remind them when to leave the other place for home. */
    val remindHome: Boolean = false,
    /** The saved pairs the commute added itself. Null when set up before it did. */
    val added: Set<SavedEntry.Route>? = null,
)

const val DEFAULT_PLACE_MINUTES = 10
const val MAX_PLACE_MINUTES = 90
private const val DAY_MINUTES = 24 * 60

private val WORKDAYS = setOf(DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY)

/**
 * The rider's [CommutePlaces]. Home and work together identify a person, so they stay on the
 * device: never put them in a link, a report or a log, and the store is left out of Android's
 * backup and device transfer (`backup_rules.xml`, `data_extraction_rules.xml`).
 *
 * Each direction's pair is also a saved route ([SavedRepository]), and only counts while it is in
 * that list.
 */
@Singleton
class CommutePlacesRepository @Inject constructor(
    @CommutePlacesDataStore private val dataStore: DataStore<Preferences>,
    private val saved: SavedRepository,
) {

    /** Held over a change to both stores, so two never mix. */
    private val mutex = Mutex()

    val places: Flow<CommutePlaces> = dataStore.data.map { prefs -> parseCommutePlaces(prefs[PLACES_KEY]) }.distinctUntilChanged()

    /** [places] while both directions are set and saved: there is a commute to show. Null otherwise. */
    val commute: Flow<CommutePlaces?> = combine(places, saved.entries) { places, entries -> places.takeIf { isCommuteSaved(it, entries) } }
        .distinctUntilChanged()

    /** The commutes last reminded of, one each way as `DIRECTION:when`, so none is twice. */
    val reminded: Flow<Set<String>> = dataStore.data.map { prefs -> prefs[REMINDED_KEY].orEmpty() }.distinctUntilChanged()

    suspend fun setReminded(commute: String) {
        dataStore.edit { prefs ->
            val otherWay = prefs[REMINDED_KEY].orEmpty().filter { it.substringBefore(':') != commute.substringBefore(':') }
            prefs[REMINDED_KEY] = (otherWay + commute).toSet()
        }
    }

    /** Changes what isn't a route: the days, the reminders. */
    suspend fun update(change: (CommutePlaces) -> CommutePlaces) {
        dataStore.edit { prefs -> prefs[PLACES_KEY] = change(parseCommutePlaces(prefs[PLACES_KEY])).toJson() }
    }

    /** Changes the commute, with its pairs in the saved list. */
    suspend fun save(change: (CommutePlaces) -> CommutePlaces) = changeBoth { store(change) }

    /** Saves the pairs of a commute set up before it did so. Once, or a pair deleted later comes back. */
    suspend fun backOnce() = changeBoth {
        val places = places.first()
        if (places.added == null && commuteRoutesOf(places).isNotEmpty()) store { it }
    }

    /** Forgets the commute and the pairs it saved. The rider's own stay. */
    suspend fun clear() = changeBoth {
        val added = places.first().added.orEmpty()
        if (added.isNotEmpty()) saved.edit { entries -> entries.filterNot { it in added } }
        dataStore.edit {
            it.remove(PLACES_KEY)
            it.remove(REMINDED_KEY)
        }
    }

    private suspend fun store(change: (CommutePlaces) -> CommutePlaces) {
        val before = places.first()
        var added = emptySet<SavedEntry.Route>()
        saved.edit { entries -> syncCommuteRoutes(entries, before, change(before)).also { added = it.added }.entries }
        update { change(it).copy(added = added) }
    }

    /** Not cancelled halfway: the pairs would be saved without the commute knowing it added them. */
    private suspend fun changeBoth(change: suspend () -> Unit) = withContext(NonCancellable) { mutex.withLock { change() } }

    private companion object {

        val PLACES_KEY = stringPreferencesKey("commute_places")
        val REMINDED_KEY = stringSetPreferencesKey("reminded")
    }
}

/** Reads each field alone, so one bad value never resets the others. */
internal fun parseCommutePlaces(raw: String?): CommutePlaces {
    val default = CommutePlaces()
    val stored = raw?.let { runCatching { Json.parseToJsonElement(it) }.getOrNull() } as? JsonObject ?: return default
    return CommutePlaces(
        home = stored["home"].toPlace(),
        other = stored["other"].toPlace(),
        back = stored["back"].toBack(),
        startsAt = stored["startsAt"].minuteOfDay() ?: default.startsAt,
        endsAt = stored["endsAt"].minuteOfDay() ?: default.endsAt,
        days = (stored["days"] as? JsonArray)
            ?.mapNotNullTo(mutableSetOf()) { day -> (day as? JsonPrimitive)?.intOrNull?.takeIf { it in 1..7 }?.let(DayOfWeek::of) }
            ?: default.days,
        holidays = stored["holidays"].flag() ?: default.holidays,
        remindOut = stored["remindOut"].flag() ?: default.remindOut,
        remindHome = stored["remindHome"].flag() ?: default.remindHome,
        added = (stored["added"] as? JsonArray)?.mapNotNullTo(linkedSetOf()) { it.toRoute() },
    )
}

private fun CommutePlaces.toJson(): String = buildJsonObject {
    put("home", home.toJson())
    put("other", other.toJson())
    put(
        "back",
        buildJsonObject {
            put("from", back.fromId)
            put("to", back.toId)
            put("minutes", back.minutes)
        },
    )
    put("startsAt", startsAt)
    put("endsAt", endsAt)
    put("days", JsonArray(days.sorted().map { JsonPrimitive(it.value) }))
    put("holidays", holidays)
    put("remindOut", remindOut)
    put("remindHome", remindHome)
    added?.let { routes -> put("added", JsonArray(routes.map { JsonPrimitive("${it.fromId}>${it.toId}") })) }
}.toString()

private fun CommutePlace?.toJson(): JsonElement =
    if (this == null) JsonNull else buildJsonObject {
        put("stationId", stationId)
        put("minutes", minutes)
    }

private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonElement?.flag(): Boolean? = (this as? JsonPrimitive)?.booleanOrNull

private fun JsonElement?.minuteOfDay(): Int? = (this as? JsonPrimitive)?.intOrNull?.takeIf { it in 0 until DAY_MINUTES }

private fun JsonElement?.toPlace(): CommutePlace? {
    val place = this as? JsonObject ?: return null
    val stationId = place["stationId"].text()?.takeIf { it.isNotEmpty() } ?: return null
    return CommutePlace(stationId, place["minutes"].minutes() ?: DEFAULT_PLACE_MINUTES)
}

private fun JsonElement?.minutes(): Int? =
    (this as? JsonPrimitive)?.takeUnless { it.isString }?.doubleOrNull?.takeIf { it.isFinite() }?.roundToInt()?.coerceIn(0, MAX_PLACE_MINUTES)

private fun JsonElement?.toBack(): CommuteBack {
    val back = this as? JsonObject ?: return CommuteBack()
    return CommuteBack(
        fromId = back["from"].text()?.takeIf { it.isNotEmpty() },
        toId = back["to"].text()?.takeIf { it.isNotEmpty() },
        minutes = back["minutes"].minutes(),
    )
}

/** As `FROM>TO`. */
private fun JsonElement?.toRoute(): SavedEntry.Route? =
    text()?.split('>')?.takeIf { ends -> ends.size == 2 && ends.none { it.isEmpty() } }?.let { (from, to) -> SavedEntry.Route(from, to) }
