package id.shiorilabs.commute.core.ui.ext

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp

/**
 * This size at the reader's font scale, for a mark set in a line of text (and the line-tall box it
 * is centred in): in plain dp it outgrows small text and sits off its line. The web's rem sizes.
 */
@Composable
fun Dp.textScaled(): Dp = with(LocalDensity.current) { value.sp.toDp() }
