package id.shiorilabs.commute.feature.trip

/** The tunes a trip plays, for the rider to hear them before a ride. */
enum class PreviewTune { TRAIN, BUS, DOORS }

/** Plays a trip's tunes from settings: as media, once, the way a trip's reminder does. */
interface TunePreview {

    /** [tune] from the top, in place of whatever still plays. */
    fun play(tune: PreviewTune)

    /** Whatever plays stops where it is. */
    fun stop()
}
