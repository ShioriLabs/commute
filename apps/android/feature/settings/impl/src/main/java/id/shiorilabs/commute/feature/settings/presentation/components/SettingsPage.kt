package id.shiorilabs.commute.feature.settings.presentation.components

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.components.CollapsingTitlePage
import id.shiorilabs.commute.core.ui.components.CommuteCloseButton
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.settings.R

/** The settings pages are white on the light theme, not the app's tinted background, as on web. */
internal val SettingsBackground: Color
    @Composable get() = PageGround

/** The web's px-8: the side margin a settings page's own text lines up on. */
internal val SettingsGutter = 32.dp

/**
 * A settings page as the web draws one: a large title that scrolls up into the bar beside the back
 * chevron, and [content] below it. The root page, which the web shows as a sheet, [closes] instead:
 * no chevron, and a close X at the bar's end.
 */
@Composable
internal fun SettingsPage(
    title: String,
    innerPadding: PaddingValues,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    closes: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    CollapsingTitlePage(
        title = title,
        onBack = onBack.takeUnless { closes },
        backDescription = stringResource(R.string.settings_back_description),
        contentPadding = PaddingValues(
            top = innerPadding.calculateTopPadding(),
            // The web's pb-8.
            bottom = 32.dp + innerPadding.calculateBottomPadding(),
        ),
        trailing = if (closes) {
            {
                CommuteCloseButton(
                    onClick = onBack,
                    contentDescription = stringResource(R.string.settings_close_description),
                    tint = MaterialTheme.colorScheme.onBackground,
                )
            }
        } else {
            null
        },
        background = SettingsBackground,
        modifier = modifier,
        content = content,
    )
}

/**
 * The version line under the settings list (the web's text-xs) and on About (body size), in the
 * web's slate monospace.
 */
@Composable
internal fun VersionText(
    text: String,
    modifier: Modifier = Modifier,
    style: TextStyle = MaterialTheme.typography.bodySmall,
) {
    Text(
        text = text,
        modifier = modifier,
        style = style,
        fontFamily = FontFamily.Monospace,
        color = Slate600,
    )
}

@Preview(showBackground = true)
@Composable
private fun SettingsPagePreview() {
    CommutePreviewScaffold {
        SettingsPage(title = "Atur Data", innerPadding = PaddingValues(), onBack = {}) {
            Text("Isi halaman", modifier = Modifier.padding(horizontal = SettingsGutter))
        }
    }
}
