import { useIsDesktop } from '~/hooks/is-desktop'
import BottomSheet, { type BottomSheetProps } from './bottom-sheet'
import SidePane from './side-pane'

/**
 * The map's detail: a bottom sheet on phones, a card on desktop. Crossing the breakpoint keeps the
 * selection.
 */
export default function DetailSurface(props: BottomSheetProps) {
  const isDesktop = useIsDesktop()
  return isDesktop ? <SidePane {...props} /> : <BottomSheet {...props} />
}
