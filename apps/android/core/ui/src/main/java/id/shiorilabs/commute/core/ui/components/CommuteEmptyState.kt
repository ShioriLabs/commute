package id.shiorilabs.commute.core.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.R
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate600

/** Side of the square the illustration is fitted into, matching the web's empty states. */
private val IllustrationSize = 192.dp
private val SmallIllustrationSize = 144.dp

/**
 * The app-wide "there's nothing here" state: an [illustration], then [title], then [body] — stacked
 * in a centered column, in that order.
 *
 * The column sizes itself to its content — the caller supplies the surrounding box through
 * [modifier] (`fillMaxSize()` for a screen-level state).
 *
 * [body] is an [AnnotatedString] so copy can point at a control by name in bold.
 *
 * @param illustrationDescription what the illustration shows, for screen readers.
 * @param small home's empty feed since the web's rework: a w-36 illustration, a text-xl title
 *   16 dp under it and a text-sm slate-600 body.
 */
@Composable
fun CommuteEmptyState(
    illustration: Painter,
    illustrationDescription: String,
    title: String,
    body: AnnotatedString,
    modifier: Modifier = Modifier,
    small: Boolean = false,
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Image(
            painter = illustration,
            contentDescription = illustrationDescription,
            modifier = Modifier.size(if (small) SmallIllustrationSize else IllustrationSize),
            contentScale = ContentScale.Fit,
        )
        if (small) VerticalSpacer(16.dp)
        Text(
            text = title,
            // Home's no-saved title is the page's h1 on the web.
            modifier = if (small) Modifier.semantics { heading() } else Modifier,
            style = if (small) {
                MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, lineHeight = 25.sp)
            } else {
                MaterialTheme.typography.headlineSmall
            },
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
            textAlign = TextAlign.Center,
        )
        VerticalSpacer(8.dp)
        Text(
            text = body,
            style = if (small) MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp) else MaterialTheme.typography.bodyLarge,
            color = if (small) Slate600 else MaterialTheme.colorScheme.onBackground,
            textAlign = TextAlign.Center,
        )
    }
}

@Preview(showBackground = true)
@Composable
private fun CommuteEmptyStatePreview() {
    CommutePreviewScaffold {
        CommuteEmptyState(
            illustration = painterResource(R.drawable.img_no_schedule),
            illustrationDescription = "",
            title = "Belum ada jadwal",
            body = AnnotatedString("Tidak ada kereta yang berangkat dalam waktu dekat."),
            modifier = Modifier.fillMaxWidth().padding(16.dp),
        )
    }
}
