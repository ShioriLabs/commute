package id.shiorilabs.commute.core.ui.components

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import id.shiorilabs.commute.core.ui.R
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold

/** "Hapus" or "Batal" before clearing something that is slow or impossible to get back. */
@Composable
fun ConfirmClearDialog(message: String, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        text = { Text(message) },
        confirmButton = {
            TextButton(
                onClick = {
                    // Confirm first: dismissing forgets what was being asked about.
                    onConfirm()
                    onDismiss()
                },
            ) {
                Text(stringResource(R.string.core_ui_confirm_clear))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.core_ui_confirm_cancel))
            }
        },
    )
}

@Preview
@Composable
private fun ConfirmClearDialogPreview() {
    CommutePreviewScaffold {
        ConfirmClearDialog(message = "Hapus semua jadwal yang tersimpan?", onConfirm = {}, onDismiss = {})
    }
}
