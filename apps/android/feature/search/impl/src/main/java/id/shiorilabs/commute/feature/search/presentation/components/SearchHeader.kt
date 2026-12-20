package id.shiorilabs.commute.feature.search.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Slate500
import id.shiorilabs.commute.core.ui.theme.Slate600
import id.shiorilabs.commute.feature.search.R

/**
 * "Temukan" and the close button: the title row over the search bar or the Dari/Ke card. Text, so
 * it sits another 16dp in from the boxes under it.
 */
@Composable
fun SearchTitleRow(onClose: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.Start),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = stringResource(R.string.search_title),
            modifier = Modifier
                .weight(1f)
                .semantics { heading() },
            fontSize = 24.sp,
            lineHeight = 30.sp,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
        )
        CommuteIconButton(onClick = onClose, modifier = Modifier.size(32.dp)) {
            Icon(
                imageVector = CommuteIcons.Close,
                contentDescription = stringResource(R.string.search_close_description),
                modifier = Modifier.size(24.dp),
                tint = MaterialTheme.colorScheme.onBackground,
            )
        }
    }
}

/**
 * The search field with the OTW pill beside it, Google Maps style: the field is where a trip starts
 * either way, and a second box beside it read as a separate control.
 */
@Composable
fun SearchBar(
    query: String,
    onQueryChange: (String) -> Unit,
    onStartRoute: () -> Unit,
    focusRequester: FocusRequester,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        SearchField(query = query, onQueryChange = onQueryChange, focusRequester = focusRequester, modifier = Modifier.weight(1f))
        OtwPill(onClick = onStartRoute, modifier = Modifier.fillMaxHeight())
    }
}

@Composable
private fun SearchField(
    query: String,
    onQueryChange: (String) -> Unit,
    focusRequester: FocusRequester,
    modifier: Modifier = Modifier,
) {
    val fieldDescription = stringResource(R.string.search_field_description)
    val textStyle = MaterialTheme.typography.bodyLarge.copy(
        fontSize = 16.sp,
        lineHeight = 24.sp,
        color = MaterialTheme.colorScheme.onBackground,
    )

    BasicTextField(
        value = query,
        onValueChange = onQueryChange,
        modifier = modifier
            .focusRequester(focusRequester)
            .semantics { contentDescription = fieldDescription },
        textStyle = textStyle,
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        decorationBox = { innerTextField ->
            Row(
                modifier = Modifier
                    .background(BoxFill, CircleShape)
                    .border(2.dp, BoxOutline, CircleShape)
                    .padding(2.dp)
                    // The magnifier at left-4, and the text at ps-11 inside the 2dp border; pe-4,
                    // or the clear button at right-1.
                    .padding(start = 14.dp, end = if (query.isEmpty()) 16.dp else 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(imageVector = CommuteIcons.Search, contentDescription = null, modifier = Modifier.size(20.dp), tint = Slate500)
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .padding(start = 10.dp, top = 10.dp, bottom = 10.dp),
                ) {
                    if (query.isEmpty()) {
                        Text(text = stringResource(R.string.search_field_placeholder), style = textStyle, color = Slate500, maxLines = 1)
                    }
                    innerTextField()
                }
                if (query.isNotEmpty()) {
                    CommuteIconButton(
                        onClick = {
                            onQueryChange("")
                            focusRequester.requestFocus()
                        },
                        modifier = Modifier.size(36.dp),
                    ) {
                        Icon(
                            imageVector = CommuteIcons.ClearField,
                            contentDescription = stringResource(R.string.search_field_clear),
                            modifier = Modifier.size(24.dp),
                            tint = Slate600,
                        )
                    }
                }
            }
        },
    )
}

/** "OTW": turns the search bar into the Dari/Ke pair. Shrinks a touch while pressed. */
@Composable
private fun OtwPill(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.95f else 1f, tween(150), label = "otw-press")
    val description = stringResource(R.string.search_otw_description)
    Row(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .background(MaterialTheme.colorScheme.primary, CircleShape)
            .clickable(interactionSource = interaction, indication = null, role = Role.Button, onClick = onClick)
            .clearAndSetSemantics {
                contentDescription = description
                role = Role.Button
                onClick { onClick(); true }
            }
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = CommuteIcons.NavigationArrowFilled,
            contentDescription = null,
            modifier = Modifier
                .size(16.dp)
                .scale(scaleX = -1f, scaleY = 1f),
            tint = MaterialTheme.colorScheme.onPrimary,
        )
        Text(
            text = stringResource(R.string.search_otw),
            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp, lineHeight = 24.sp),
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onPrimary,
        )
    }
}

@Preview(showBackground = true, backgroundColor = 0xFFFFFFFF)
@Composable
private fun SearchHeaderPreview() {
    CommutePreviewScaffold {
        androidx.compose.foundation.layout.Column(Modifier.padding(16.dp)) {
            SearchTitleRow(onClose = {})
            SearchBar(query = "", onQueryChange = {}, onStartRoute = {}, focusRequester = remember { FocusRequester() }, modifier = Modifier.padding(top = 16.dp))
        }
    }
}
