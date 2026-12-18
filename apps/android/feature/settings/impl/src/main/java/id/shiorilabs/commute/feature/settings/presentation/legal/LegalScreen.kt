package id.shiorilabs.commute.feature.settings.presentation.legal

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import id.shiorilabs.commute.core.navigation.LocalNavigator
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.feature.settings.R
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroup
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsGroupGap
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsItem
import id.shiorilabs.commute.feature.settings.presentation.components.SettingsPage

/** Legal & attributions: the legal documents, then the attributions, each its own page. */
@Composable
fun LegalScreen(innerPadding: PaddingValues) {
    val navigator = LocalNavigator.current

    LegalContent(
        innerPadding = innerPadding,
        onBack = { navigator.pop() },
        onOpen = navigator::goTo,
    )
}

@Composable
private fun LegalContent(
    innerPadding: PaddingValues,
    onBack: () -> Unit = {},
    onOpen: (Route) -> Unit = {},
) {
    SettingsPage(
        title = stringResource(R.string.settings_legal_title),
        innerPadding = innerPadding,
        onBack = onBack,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(SettingsGroupGap)) {
            SettingsGroup {
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_legal_item_privacy),
                        onClick = { onOpen(Route.SettingsPrivacyPolicy) },
                    )
                }
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_legal_item_terms),
                        onClick = { onOpen(Route.SettingsTerms) },
                    )
                }
            }
            SettingsGroup {
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_legal_item_data),
                        onClick = { onOpen(Route.SettingsDataAttributions) },
                    )
                }
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_legal_item_oss),
                        onClick = { onOpen(Route.SettingsOssAttributions) },
                    )
                }
                row {
                    SettingsItem(
                        label = stringResource(R.string.settings_legal_item_creative),
                        onClick = { onOpen(Route.SettingsCreativeAssets) },
                    )
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun LegalContentPreview() {
    CommutePreviewScaffold {
        LegalContent(innerPadding = PaddingValues())
    }
}
