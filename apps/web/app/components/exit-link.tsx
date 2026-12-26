import { Link, type LinkProps } from 'react-router'
import { resolveExit } from '~/lib/exit-links'

/**
 * A <Link> that also works in the lite build, where some targets are outside it. Use it wherever
 * that can happen.
 */
export default function ExitLink({ to, children, ...rest }: Omit<LinkProps, 'to' | 'children'> & { to: string, children?: React.ReactNode }) {
  const target = resolveExit(to)

  if (target.kind === 'internal') {
    return <Link to={target.to} {...rest}>{children}</Link>
  }

  return (
    <a
      href={target.href}
      // A new tab, so the map stays.
      target="_blank"
      // Only noopener; noreferrer hides the referral.
      rel="noopener"
      {...rest}
    >
      {children}
    </a>
  )
}
