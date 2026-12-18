import { useLayoutEffect, useRef, type ReactNode } from 'react'
import clsx from 'clsx'

/*
 * Masonry that keeps reading order across rows: each child goes into whichever
 * column is shortest so far, in order, unlike CSS columns (which fill top to
 * bottom, so saved order would run down the first column). Children stay put
 * in the DOM and are only positioned, so nothing remounts as heights change.
 * Positioned with left/top, not transform: children may animate transform.
 */
export default function Masonry({ columns, gap, className, children, ...rest }: {
  'columns': number
  'gap': number
  'className'?: string
  'children': ReactNode
  'aria-label'?: string
}) {
  const ref = useRef<HTMLUListElement>(null)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const items = () => [...root.children] as HTMLElement[]
    const layout = () => {
      const width = root.clientWidth
      const columnWidth = (width - gap * (columns - 1)) / columns
      const heights: number[] = Array.from({ length: columns }, () => 0)
      for (const item of items()) {
        item.style.position = 'absolute'
        item.style.width = `${columnWidth}px`
        const column = heights.indexOf(Math.min(...heights))
        item.style.left = `${column * (columnWidth + gap)}px`
        item.style.top = `${heights[column]}px`
        heights[column]! += item.getBoundingClientRect().height + gap
      }
      root.style.height = `${Math.max(0, Math.max(...heights) - gap)}px`
    }
    const resize = new ResizeObserver(layout)
    const watch = () => {
      resize.disconnect()
      resize.observe(root)
      for (const item of items()) resize.observe(item)
    }
    const added = new MutationObserver(() => {
      watch()
      layout()
    })
    added.observe(root, { childList: true })
    watch()
    layout()
    return () => {
      resize.disconnect()
      added.disconnect()
    }
  }, [columns, gap])

  return <ul ref={ref} className={clsx('relative', className)} {...rest}>{children}</ul>
}
