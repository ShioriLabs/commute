package id.shiorilabs.commute.feature.settings.presentation.legal

import id.shiorilabs.commute.core.ui.theme.themed
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.DocumentBody
import id.shiorilabs.commute.feature.settings.presentation.components.HtmlText
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage

/** The web's blue-800 on the library links. */
private val LibraryLinkColor: Color
    @Composable get() = themed(Color(0xFF1E40AF), Color(0xFF60A5FA))

@Composable
fun OssAttributionsScreen(innerPadding: PaddingValues) {
    val navigator = LocalNavigator.current
    OssAttributionsContent(innerPadding = innerPadding, onBack = { navigator.pop() })
}

@Composable
private fun OssAttributionsContent(
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
) {
    SettingsPage(
        title = stringResource(R.string.settings_oss_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        DocumentBody {
            HtmlText(stringResource(R.string.settings_oss_intro))
            Column {
                Text(
                    text = "@commute/android",
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.bodyLarge,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                // The web's one list under it (mt-4 gap-2): both groups' labels and entries 8 dp apart.
                Column(
                    modifier = Modifier.padding(top = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    LibraryGroup(stringResource(R.string.settings_oss_runtime), OSS_RUNTIME_LIBRARIES)
                    LibraryGroup(stringResource(R.string.settings_oss_build), OSS_BUILD_LIBRARIES)
                }
            }
        }
    }
}

/** A group's label and its libraries, laid straight into the list around them, as the web's <li>s. */
@Composable
private fun LibraryGroup(
    title: String,
    libraries: List<OssLibrary>,
) {
    val uriHandler = LocalUriHandler.current
    Text(
        text = title,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onBackground,
    )
    libraries.forEach { library ->
        Column {
            Text(
                text = library.name,
                style = MaterialTheme.typography.bodyMedium,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onBackground,
            )
            // The licence's id in the web's font-mono font-semibold.
            val license = stringResource(R.string.settings_oss_license, library.license)
            val at = license.lastIndexOf(library.license)
            Text(
                text = buildAnnotatedString {
                    append(license)
                    if (at >= 0) {
                        addStyle(
                            SpanStyle(fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold),
                            at,
                            at + library.license.length,
                        )
                    }
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Text(
                text = library.url,
                modifier = Modifier.clickable(role = Role.Button) { uriHandler.openUri(library.url) },
                style = MaterialTheme.typography.bodyMedium,
                fontFamily = FontFamily.Monospace,
                color = LibraryLinkColor,
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun OssAttributionsContentPreview() {
    CommutePreviewScaffold {
        OssAttributionsContent(innerPadding = PaddingValues())
    }
}
