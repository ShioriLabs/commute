import clsx from 'clsx'

// `flush`: the desktop station page's left panel, whose sections sit on the panel's own edges.
export const sectionTitle = (flush?: boolean) => clsx('font-semibold', flush ? 'text-base' : 'text-lg px-4')
