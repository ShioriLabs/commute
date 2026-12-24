/*
 * @commute/schemas: shared Valibot definitions for Commute API response shapes.
 *
 * apps/api feeds these into /openapi.json and apps/web imports the inferred
 * types so both sides stay in sync.
 *
 * Use type-only imports unless you need runtime validation:
 *
 *   import type { Station } from '@commute/schemas'          // type-only
 *   import { StationSchema } from '@commute/schemas'         // bundles valibot
 */

export * from './common'
export * from './station'
export * from './hub'
export * from './line'
export * from './fare'
export * from './otw'
export * from './searchable'
export * from './track-shapes'
