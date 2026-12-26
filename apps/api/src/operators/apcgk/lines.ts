import { Line } from 'models/line'

/** Airport grey, from FDTJ's roundel. */
export const KALAYANG_LINE: Line = {
  name: 'Lin Kalayang Bandara',
  colorCode: '#6D6E71',
  lineCode: 'KLB'
} as const

export const LINES = [KALAYANG_LINE] as const
