package id.shiorilabs.commute.core.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate300
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.core.ui.theme.Stone100
import id.shiorilabs.commute.core.ui.theme.themed
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The web's `bg-slate-950/25` scrim. */
private val SheetScrim = Color(0x400F172A)

/** On the dark themes slate doesn't darken a page, so black, and enough of it to set the sheet off. */
private val SheetScrimDark = Color(0x99000000)

/**
 * The surface a choice slides up on: a white sheet with a title and a close button, the web's
 * `CriteriaSheetShell`. Every sheet a rider can open from one surface looks like this, so tapping
 * from a settings list into one setting brings the same kind of object up, not a second visual
 * language.
 *
 * Content-sized unless [fullHeight]: a few rows in a full-screen panel read as a navigation rather
 * than a setting. [content] is handed `hide`, which slides the sheet away before [onDismiss] runs,
 * for a row that closes it on tap.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CommuteBottomSheet(
    title: String,
    closeDescription: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    fullHeight: Boolean = false,
    content: @Composable ColumnScope.(hide: () -> Unit) -> Unit,
) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val hide: () -> Unit = {
        scope.launch { state.hide() }.invokeOnCompletion {
            if (!state.isVisible) {
                onDismiss()
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        modifier = modifier,
        sheetState = state,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        // White on the web; a step above the page on the dark themes, where a shadow gives it no edge.
        containerColor = themed(PageGround, MaterialTheme.colorScheme.surfaceContainerLow),
        contentColor = MaterialTheme.colorScheme.onBackground,
        scrimColor = themed(SheetScrim, SheetScrimDark),
        dragHandle = null,
    ) {
        Column(modifier = if (fullHeight) Modifier.fillMaxHeight() else Modifier) {
            // The web's grabber: pt-2, a 40 × 4 slate-300 bar.
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .size(width = 40.dp, height = 4.dp)
                        .clip(CircleShape)
                        .background(Slate300),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 24.dp, top = 12.dp, end = 24.dp, bottom = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    modifier = Modifier.weight(1f),
                    fontSize = 20.sp,
                    lineHeight = 28.sp,
                    fontWeight = FontWeight.Bold,
                )
                SheetCloseButton(onClick = hide, contentDescription = closeDescription)
            }
            content(hide)
        }
    }
}

/** `w-8 h-8 rounded-full bg-stone-100 text-slate-600`, a bold X at 16: the sheets' close. */
@Composable
fun SheetCloseButton(onClick: () -> Unit, contentDescription: String, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .size(32.dp)
            .clip(CircleShape)
            .background(Stone100)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        Icon(imageVector = CommuteIcons.Close, contentDescription = null, modifier = Modifier.size(16.dp), tint = Slate600)
    }
}
