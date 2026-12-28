package id.shiorilabs.commute.core.ui.components

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.CommuteUnpin
import id.shiorilabs.commute.core.ui.R

/** "Berangkat" or "Pulang", as the web's `DIRECTION_LABELS`. */
@get:StringRes
val CommuteDirection.label: Int
    get() = when (this) {
        CommuteDirection.OUT -> R.string.core_ui_commute_out
        CommuteDirection.HOME -> R.string.core_ui_commute_home
    }

/** Asks before unpinning a pair the commute uses. Nothing while there is nothing to ask. */
@Composable
fun ConfirmUnpinDialog(asking: CommuteUnpin?, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    if (asking == null) return
    ConfirmClearDialog(
        message = stringResource(R.string.core_ui_commute_unpin, stringResource(asking.direction.label)),
        onConfirm = onConfirm,
        onDismiss = onDismiss,
    )
}
