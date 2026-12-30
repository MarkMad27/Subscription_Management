import { type ItemInput } from './types'

/**
 * Rent and utilities are turned away for now. Set to false to let them in again.
 * Nothing that is already stored is ever removed.
 */
export const BLOCK_RENT_AND_UTILITIES = true

const BLOCKED: string[] = ['Housing', 'Utilities']
/** Offered again only when the block is lifted. */
export const EXTRA_CATEGORIES = BLOCK_RENT_AND_UTILITIES ? [] : BLOCKED

/** The same costs filed under another category. Whole names only, so "Rent the Runway" is fine. */
const NAMES = /^(my |our |monthly |weekly |annual |house |home |apartment |flat )*(rent|utilities|electric(ity)?|power|natural gas|gas|water|heating|sewage|sewer|trash|garbage|waste collection)( (bill|payment|fee))?$/i

export const BLOCKED_MESSAGE = 'Rent and utilities are left out of this tracker for now.'

export const isBlocked = ({ name, category }: Pick<ItemInput, 'name' | 'category'>, fileCategory = '') =>
  BLOCK_RENT_AND_UTILITIES && !/insurance/i.test(category) && (BLOCKED.includes(category) || [name, fileCategory].some((text) => NAMES.test(text.trim())))
