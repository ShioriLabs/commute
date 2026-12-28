package id.shiorilabs.commute.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import id.shiorilabs.commute.core.datastore.qualifier.CommutePlacesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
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

/** What the rider calls the place they go to. */
enum class PlaceLabel { KANTOR, SEKOLAH, KAMPUS }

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
    val label: PlaceLabel = PlaceLabel.KANTOR,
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
) {
    /** Both ends set to one station: there is no trip between them. */
    val isSameStation: Boolean get() = home != null && home.stationId == other?.stationId
}

const val DEFAULT_PLACE_MINUTES = 10
const val MAX_PLACE_MINUTES = 90
private const val DAY_MINUTES = 24 * 60

private val WORKDAYS = setOf(DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY)

/**
 * The rider's [CommutePlaces]. Home and work together identify a person, so they stay on the
 * device: never put them in a link, a report or a log, and the store is left out of Android's
 * backup and device transfer (`backup_rules.xml`, `data_extraction_rules.xml`).
 */
@Singleton
class CommutePlacesRepository @Inject constructor(
    @CommutePlacesDataStore private val dataStore: DataStore<Preferences>,
) {

    val places: Flow<CommutePlaces> = dataStore.data.map { prefs -> parseCommutePlaces(prefs[PLACES_KEY]) }.distinctUntilChanged()

    /** The commutes last reminded of, one each way as `DIRECTION:when`, so none is twice. */
    val reminded: Flow<Set<String>> = dataStore.data.map { prefs -> prefs[REMINDED_KEY].orEmpty() }.distinctUntilChanged()

    suspend fun setReminded(commute: String) {
        dataStore.edit { prefs ->
            val otherWay = prefs[REMINDED_KEY].orEmpty().filter { it.substringBefore(':') != commute.substringBefore(':') }
            prefs[REMINDED_KEY] = (otherWay + commute).toSet()
        }
    }

    suspend fun update(change: (CommutePlaces) -> CommutePlaces) {
        dataStore.edit { prefs -> prefs[PLACES_KEY] = change(parseCommutePlaces(prefs[PLACES_KEY])).toJson() }
    }

    suspend fun clear() {
        dataStore.edit {
            it.remove(PLACES_KEY)
            it.remove(REMINDED_KEY)
        }
    }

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
        label = PlaceLabel.entries.firstOrNull { it.name == stored["label"].text() } ?: default.label,
        startsAt = stored["startsAt"].minuteOfDay() ?: default.startsAt,
        endsAt = stored["endsAt"].minuteOfDay() ?: default.endsAt,
        days = (stored["days"] as? JsonArray)
            ?.mapNotNullTo(mutableSetOf()) { day -> (day as? JsonPrimitive)?.intOrNull?.takeIf { it in 1..7 }?.let(DayOfWeek::of) }
            ?: default.days,
        holidays = stored["holidays"].flag() ?: default.holidays,
        remindOut = stored["remindOut"].flag() ?: default.remindOut,
        remindHome = stored["remindHome"].flag() ?: default.remindHome,
    )
}

private fun CommutePlaces.toJson(): String = buildJsonObject {
    put("home", home.toJson())
    put("other", other.toJson())
    put("label", label.name)
    put("startsAt", startsAt)
    put("endsAt", endsAt)
    put("days", JsonArray(days.sorted().map { JsonPrimitive(it.value) }))
    put("holidays", holidays)
    put("remindOut", remindOut)
    put("remindHome", remindHome)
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
    val minutes = (place["minutes"] as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() }?.roundToInt()
    return CommutePlace(stationId, minutes?.coerceIn(0, MAX_PLACE_MINUTES) ?: DEFAULT_PLACE_MINUTES)
}
