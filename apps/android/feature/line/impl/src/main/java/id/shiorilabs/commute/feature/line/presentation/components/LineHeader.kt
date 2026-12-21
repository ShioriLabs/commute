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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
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
import id.shiorilabs.commute.core.ui.color.lineInk
import id.shiorilabs.commute.core.ui.color.toColor
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.CompactTitle
import id.shiorilabs.commute.core.ui.components.LineRoundel
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderClose
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderCompact
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.line.R
import id.shiorilabs.commute.feature.line.domain.LineDetail
import id.shiorilabs.commute.feature.line.domain.lineSummary
import id.shiorilabs.commute.feature.line.domain.lineTitle

/*
 * A line's header floating over the phone map (the web's `LinePaneHeader`, `docked`): the line's
 * roundel beside its name in the line's ink, with the operator under it, its ends below,
 * and the close. No open-page button: the sheet rising becomes the page in place. Opened from a
 * station's sheet, a back leads there, sliding 8 dp in as the sheet rises. While the line loads, the
 * name and colour its opener passed ([placeholderTitle], [placeholderColor]) stand in, or a
 * skeleton without them.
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
    onBack: (() -> Unit)? = null,
) {
    val loaded = (line as? UIState.Success)?.data
    val placeholder = line !is UIState.Error
    val title = (loaded?.name ?: placeholderTitle?.takeIf { placeholder })?.let { lineTitle(operator, it, lineCode) }
    val color = loaded?.colorCode ?: placeholderColor?.takeIf { placeholder }
    val code = loaded?.lineCode ?: lineCode
    val summary = remember(loaded) { loaded?.let(::lineSummary) }
    val tints = remember(color) { listOfNotNull(color) }
    val plain = MaterialTheme.colorScheme.onBackground
    val ink = remember(tints) { lineInk(tints)?.toColor() } ?: plain

    // flex flex-col gap-3
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.fillMaxWidth()) {
            // relative flex justify-between gap-3 items-start
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Top,
            ) {
                if (onBack != null) {
                    // w-9 h-9 -ml-2, sliding 8 dp in with the rise (floating-header-lead).
                    CommuteIconButton(
                        onClick = onBack,
                        modifier = Modifier
                            .pullStart(8.dp)
                            .leadSlide()
                            .size(36.dp),
                    ) {
                        Icon(
                            imageVector = CommuteIcons.Back,
                            contentDescription = stringResource(R.string.line_back_description),
                            modifier = Modifier.size(20.dp),
                            tint = Slate700,
                        )
                    }
                }
                Box(Modifier.weight(1f)) {
                    if (title == null) {
                        if (placeholder) SheetTitleSkeletonBeside()
                    } else {
                        // flex items-start gap-2: the roundel beside the name, the operator under it.
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                            if (color != null) {
                                LineRoundel(
                                    code = code,
                                    color = color,
                                    operator = operator,
                                    size = RoundelSize.MD,
                                    modifier = Modifier.sheetMorph("roundel"),
                                )
                            }
                            Column {
                                // floating-name-ink font-bold text-xl truncate, at line-height 1.25.
                                Text(
                                    text = title,
                                    modifier = Modifier
                                        .sheetMorph("name", 20.sp)
                                        .semantics { heading() },
                                    style = MaterialTheme.typography.titleLarge.copy(
                                        fontSize = 20.sp,
                                        lineHeight = 25.sp,
                                    ),
                                    fontWeight = FontWeight.Bold,
                                    color = ink,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = loaded?.operatorName ?: OPERATOR_NAMES[operator] ?: operator,
                                    modifier = Modifier.sheetMorph("operator"),
                                    style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                                    fontWeight = FontWeight.SemiBold,
                                    color = Gray600,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                // The X, page-sized so it lands on the page's X at full.
                CommuteIconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .sheetHeaderClose()
                        .size(32.dp),
                ) {
                    Icon(
                        imageVector = CommuteIcons.Close,
                        contentDescription = stringResource(R.string.line_sheet_close_description),
                        modifier = Modifier.size(24.dp),
                        tint = Slate700,
                    )
                }
            }
            // absolute top-0 right-14, left-12 beside a back, else left-2
            CompactTitle(
                tints = tints,
                title = title,
                modifier = Modifier
                    .padding(start = if (onBack != null) 48.dp else 8.dp, end = 56.dp)
                    .fillMaxWidth()
                    .sheetHeaderCompact(),
                extra = color?.let { { LineRoundel(code = code, color = it, operator = operator, size = RoundelSize.SM) } },
            )
        }
        if (summary != null) {
            Text(
                text = summary,
                modifier = Modifier.sheetMorph("summary"),
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
                fontWeight = FontWeight.SemiBold,
                color = Slate700,
            )
        }
    }
}

/** A negative start margin (the web's `-ml-2`): the row lays out [amount] tighter. */
private fun Modifier.pullStart(amount: Dp): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    val px = amount.roundToPx()
    layout(placeable.width - px, placeable.height) { placeable.place(-px, 0) }
}

/** `.floating-header-back`: slides 8 dp in as the sheet rises, onto the page's text column. */
@Composable
private fun Modifier.leadSlide(): Modifier {
    val chrome = LocalSheetChrome.current ?: return this
    return graphicsLayer { translationX = chrome.progress() * 8.dp.toPx() }
}

/**
 * The web's `SheetTitleSkeleton beside` with one roundel and a line: a w-9 roundel beside a text-xl
 * name bar (h-5 w-44) over a text-sm row (h-3 w-28), gap-2.
 */
@Composable
private fun SheetTitleSkeletonBeside() {
    Row(
        modifier = Modifier
            .sheetMorph("skeleton")
            .clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        SkeletonBlock(Modifier.size(36.dp), CircleShape)
        Column {
            Box(Modifier.height(28.dp), contentAlignment = Alignment.CenterStart) {
                SkeletonBlock(Modifier.width(176.dp).height(20.dp), RoundedCornerShape(6.dp))
            }
            Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) {
                SkeletonBlock(Modifier.width(112.dp).height(12.dp), RoundedCornerShape(4.dp))
            }
        }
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
