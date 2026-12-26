import { createElement, type ComponentProps } from 'react'
import { usePane } from './desktop-pane'

/** A page's `<main>`, except inside home's pane, which has one. */
export default function PageMain(props: ComponentProps<'main'>) {
  const pane = usePane()
  return createElement(pane ? 'div' : 'main', props)
}
