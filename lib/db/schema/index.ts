import { adsSchema } from './ads'
import { coreSchema } from './core'
import { creativesSchema } from './creatives'
import { integrationsSchema } from './integrations'
import { launchSchema } from './launch'
import { offersSchema } from './offers'
import { ordersSchema } from './orders'
import { recoverySchema } from './recovery'
import { rulesSchema } from './rules'
import { trackingSchema } from './tracking'

export { addColumns, postStatements, rebuildAdCountry } from './alters'

export const SCHEMA = [
  ...coreSchema, ...ordersSchema, ...adsSchema, ...trackingSchema, ...integrationsSchema, ...offersSchema,
  ...rulesSchema, ...launchSchema, ...creativesSchema, ...recoverySchema,
]
