import { describe, expect, it } from 'vitest'

import {
  createClientDriveStructureJob,
  deleteExpiredIdentityDocsJob,
  processTipSmsJob,
  sendTipRemindersJob,
} from '../../jobs'
import { registeredInngestFunctions } from '../inngest'

describe('Inngest route registration', () => {
  it('registers the identity document retention deletion cron', () => {
    expect(registeredInngestFunctions).toContain(deleteExpiredIdentityDocsJob)
  })

  it('registers the asynchronous client Drive structure job', () => {
    expect(registeredInngestFunctions).toContain(createClientDriveStructureJob)
  })

  it('registers the tip log jobs', () => {
    expect(registeredInngestFunctions).toContain(processTipSmsJob)
    expect(registeredInngestFunctions).toContain(sendTipRemindersJob)
  })
})
