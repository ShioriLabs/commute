package id.shiorilabs.commute.feature.line.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.constants.OPERATOR_NAMES
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.ui.components.CommuteCloseButton
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.line.R
import id.shiorilabs.commute.feature.line.domain.LineDetail
import id.shiorilabs.commute.feature.line.domain.lineSummary
import id.shiorilabs.commute.feature.line.domain.lineTitle

/** The operator under the name, the web's `text-gray-600`. */
private val OperatorColor: Color
    @Composable get() = Gray600

/**
 * The map sheet's header, the web's `LinePaneHeader` (line-sheet.tsx): the line's roundel beside its
 * name with the operator under it, its ends below, and the close button. While the line loads, the
 * name and colour its opener passed ([placeholderTitle], [placeholderColor]) stand in, or a skeleton
 * without them; once it has failed, only the close button is left.
 *
 * [topInset] is the status bar's height, carried inside the header so the frost reaches up behind
 * the clock. [onBack] leads back to the station it was opened from and [onOpenPage], beside close,
 * opens the full page. The standalone page has `PageHeaderScaffold` instead.
 */
@Composable
fun LineHeader(
    line: UIState<LineDetail>,
    operator: String,
    lineCode: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    placeholderTitle: String? = null,
    placeholderColor: String? = null,
    topInset: Dp = 0.dp,
    onBack: (() -> Unit)? = null,
    onOpenPage: (() -> Unit)? = null,
) {
    val loaded = (line as? UIState.Success)?.data
    val placeholder = line !is UIState.Error
    val title = (loaded?.name ?: placeholderTitle?.takeIf { placeholder })?.let { lineTitle(operator, it, lineCode) }
    val color = loaded?.colorCode ?: placeholderColor?.takeIf { placeholder }
    val summary = remember(loaded) { loaded?.let(::lineSummary) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = topInset)
            // The web's p-8 pb-4, as on the station page.
            // The web's -ml-2 on a back button.
            .padding(start = if (onBack != null) 24.dp else 32.dp, top = 32.dp, end = 32.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                HeaderIconButton(CommuteIcons.Back, stringResource(R.string.line_back_description), onBack)
            }
            Row(
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Top,
            ) {
                if (title != null && color != null) {
                    LineRoundel(code = lineCode, color = color, operator = operator, size = RoundelSize.MD)
                } else if (placeholder) {
                    SkeletonBlock(modifier = Modifier.size(36.dp), shape = CircleShape)
                }
                Column {
                    if (title != null) {
                        Text(
                            text = title,
                            style = MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, lineHeight = 28.sp),
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(
                            text = loaded?.operatorName ?: OPERATOR_NAMES[operator] ?: operator,
                            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                            fontWeight = FontWeight.SemiBold,
                            color = OperatorColor,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    } else if (placeholder) {
                        Box(Modifier.height(28.dp), contentAlignment = Alignment.CenterStart) {
                            SkeletonBlock(
                                modifier = Modifier
                                    .width(176.dp)
                                    .height(20.dp),
                                shape = RoundedCornerShape(6.dp),
                            )
                        }
                    }
                }
            }
            if (onOpenPage != null) {
                HeaderIconButton(CommuteIcons.ExternalLink, stringResource(R.string.line_open_page_description), onOpenPage)
            }
            CommuteCloseButton(
                onClick = onClose,
                contentDescription = stringResource(R.string.line_close_description),
                tint = MaterialTheme.colorScheme.onBackground,
            )
        }
        if (summary != null) {
            Text(
                text = summary,
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate700,
            )
        }
    }
}

/** A button the size of close, as the hub's header draws its own. */
@Composable
private fun HeaderIconButton(icon: ImageVector, description: String, onClick: () -> Unit) {
    CommuteIconButton(onClick = onClick, modifier = Modifier.size(32.dp)) {
        Icon(
            imageVector = icon,
            contentDescription = description,
            modifier = Modifier.size(24.dp),
            tint = MaterialTheme.colorScheme.onBackground,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun LineHeaderPreview() {
    CommutePreviewScaffold {
        LineHeader(
            line = UIState.Loading,
            operator = "KCI",
            lineCode = "B",
            onClose = {},
            placeholderTitle = "Lin Bogor",
            placeholderColor = "#EE3D43",
        )
    }
}
