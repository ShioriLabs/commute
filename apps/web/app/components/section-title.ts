import clsx from 'clsx'

/** `flush`: in the station page's desktop panel. */
export const sectionTitle = (flush?: boolean) => clsx('font-semibold', flush ? 'text-base' : 'text-lg px-4')
