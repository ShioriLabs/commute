package id.shiorilabs.commute.feature.station.domain

/*
 * An exit board's lines sorted the way a rider reads one (the web's `utils/exit-signs.ts`): the
 * streets this exit opens onto, what stands near it, then what it connects to. Connections are
 * explicit in the data (`kind`); streets are told apart by their printed prefix, "Jl." or "Gg.";
 * anything else is a landmark. Within each group the printed order holds.
 */

data class ExitSignGroups(val streets: List<ExitSign>, val landmarks: List<ExitSign>, val connections: List<ExitSign>)

private val STREET_PREFIX = Regex("^(Jl|Gg)\\.\\s")

fun isStreetSign(sign: ExitSign): Boolean = sign.kind == null && STREET_PREFIX.containsMatchIn(sign.text.trim())

fun groupExitSigns(signs: List<ExitSign>): ExitSignGroups {
    val streets = mutableListOf<ExitSign>()
    val landmarks = mutableListOf<ExitSign>()
    val connections = mutableListOf<ExitSign>()
    for (sign in signs) {
        when {
            sign.kind != null -> connections += sign
            isStreetSign(sign) -> streets += sign
            else -> landmarks += sign
        }
    }
    return ExitSignGroups(streets, landmarks, connections)
}
