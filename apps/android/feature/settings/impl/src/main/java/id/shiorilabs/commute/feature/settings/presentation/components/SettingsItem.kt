package id.shiorilabs.commute.feature.settings.presentation.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.Badge
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Slate700

/** The web's red-500, on a row's button that clears or removes something. */
internal val SettingsRemoveRed = Color(0xFFEF4444)

/** A row's px-4 inside its group's box. */
internal val SettingsRowSide = 16.dp

/** A row with a line under its label is at least the web's min-h-16. */
internal val SettingsRowMinHeight = 64.dp

/** A row's label: the web's text-base font-semibold. */
internal val SettingsRowLabel: TextStyle
    @Composable get() = MaterialTheme.typography.bodyLarge.copy(
        fontSize = 16.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onBackground,
    )

/** The line under a row's label: the web's text-xs font-semibold slate-600. */
internal val SettingsRowDetail: TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.SemiBold,
        color = Slate600,
    )

/**
 * A row of a [SettingsGroup], the web's `SettingsItem`: an optional [icon], the [label] (with a line
 * of [detail] under it, and a [badge] such as "BETA" beside it), and a chevron, or with [external]
 * the external-link mark for a row that leaves the app.
 */
@Composable
internal fun SettingsItem(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    detail: String? = null,
    external: Boolean = false,
    badge: String? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = if (detail != null) SettingsRowMinHeight else 0.dp)
            .clickable(role = Role.Button, onClick = onClick)
            // The web's px-4 py-3.5.
            .padding(horizontal = SettingsRowSide, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (icon != null) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
                tint = Slate700,
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(text = label, style = SettingsRowLabel)
                badge?.let { Badge(text = it) }
            }
            detail?.let { Text(text = it, style = SettingsRowDetail) }
        }
        Icon(
            imageVector = if (external) CommuteIcons.ExternalLink else CommuteIcons.Chevron,
            contentDescription = null,
            modifier = Modifier.size(16.dp),
            tint = Slate500,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun SettingsItemPreview() {
    CommutePreviewScaffold {
        Column {
            SettingsGroup {
                row { SettingsItem(label = "Atur Data", onClick = {}, icon = CommuteIcons.ManageData) }
                row { SettingsItem(label = "Tampilan", onClick = {}, icon = CommuteIcons.Appearance, badge = "BETA") }
                row { SettingsItem(label = "Data Platform", onClick = {}, icon = CommuteIcons.DataPlatform, external = true) }
            }
        }
    }
}
