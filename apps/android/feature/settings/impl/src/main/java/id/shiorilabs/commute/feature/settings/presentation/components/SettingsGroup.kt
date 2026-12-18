package id.shiorilabs.commute.feature.settings.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Stone100

/** The web's mx-4: a group's box sits this far in from the page's edges. */
internal val SettingsGroupInset = 16.dp

/** Space between two groups, the web's gap-4: the boxes stand in for section titles. */
internal val SettingsGroupGap = 16.dp

private val GroupShape = RoundedCornerShape(16.dp)

/** Collects a [SettingsGroup]'s rows, so the group can draw its dividers between them. */
internal class SettingsGroupScope {
    internal val rows = mutableListOf<Pair<Any?, @Composable () -> Unit>>()

    /** One row of the group. A [key] keeps a row's state with it when the rows are reordered. */
    fun row(key: Any? = null, content: @Composable () -> Unit) {
        rows += key to content
    }
}

/**
 * A box of settings rows, the web's `SettingsGroup`: stone, rounded, with a hairline of the page
 * between rows. A group with no rows draws nothing.
 */
@Composable
internal fun SettingsGroup(
    modifier: Modifier = Modifier,
    rows: SettingsGroupScope.() -> Unit,
) {
    val scope = SettingsGroupScope().apply(rows)
    if (scope.rows.isEmpty()) return
    Column(
        modifier = modifier
            .padding(horizontal = SettingsGroupInset)
            .fillMaxWidth()
            .clip(GroupShape)
            .background(Stone100),
    ) {
        scope.rows.forEachIndexed { index, (rowKey, row) ->
            key(rowKey ?: index) {
                if (index > 0) {
                    HorizontalDivider(thickness = 1.dp, color = PageGround)
                }
                row()
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun SettingsGroupPreview() {
    CommutePreviewScaffold {
        Column {
            SettingsGroup {
                row { Text("Disimpan", modifier = Modifier.padding(16.dp)) }
                row { Text("Atur Data", modifier = Modifier.padding(16.dp)) }
            }
        }
    }
}
