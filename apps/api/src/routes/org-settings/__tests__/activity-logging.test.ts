import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import type { AuthVariables } from '../../../middleware/auth'

vi.mock('../../../lib/db', () => ({
  prisma: {
    organization: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock('../../../lib/clerk-client', () => ({
  clerkClient: {
    organizations: {
      updateOrganization: vi.fn(),
    },
  },
}))

vi.mock('../../../lib/config', () => ({
  config: {
    twilio: {
      phoneNumber: '+15550001111',
    },
  },
}))

vi.mock('../../../services/sms', () => ({
  formatPhoneToE164: vi.fn((phone: string) => {
    const digits = phone.replace(/\D/g, '')
    return digits.length === 10 ? `+1${digits}` : phone.replace(/[^\d+]/g, '')
  }),
  isValidPhoneNumber: vi.fn((phone: string) => /^\+[1-9]\d{9,14}$/.test(phone)),
}))

vi.mock('../../../services/activity-log', () => ({
  getAuditRequestContext: vi.fn(() => ({
    ipAddress: '127.0.0.1',
    userAgent: 'vitest',
    route: '/org-settings',
    method: 'PATCH',
  })),
  getChangedFieldNames: vi.fn((input: Record<string, unknown>) =>
    Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key)
  ),
  logStaffActivity: vi.fn(),
}))

import { prisma } from '../../../lib/db'
import { logStaffActivity } from '../../../services/activity-log'
import { orgSettingsRoute } from '../index'
import { formatPhoneToE164 } from '../../../services/sms'
import { Prisma } from '@ella/db'

function createApp(role: 'ADMIN' | 'MANAGER' | 'STAFF' = 'ADMIN') {
  const app = new Hono<{ Variables: AuthVariables }>()
  app.use('*', async (c, next) => {
    c.set('user', {
      id: `clerk_user_${role.toLowerCase()}`,
      organizationId: 'org_1',
      staffId: `staff_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@example.com`,
      name: `${role} User`,
      role,
      clerkOrgId: 'clerk_org_1',
      orgRole: role === 'ADMIN' ? 'org:admin' : 'org:member',
    })
    await next()
  })
  app.route('/org-settings', orgSettingsRoute)
  return app
}

describe('org settings activity logging', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      name: 'Firm',
      registrationHeaderMode: 'DEFAULT',
      registrationTitle: null,
      registrationSubtitle: null,
      smsLanguage: 'EN',
      missedCallTextBack: true,
      autoSendFormClientUploadLink: false,
      calculatorAgreementPaymentMode: 'AUTO_SEND',
      defaultUploadLinkTemplateId: null,
      defaultUploadLinkLanguage: 'EN',
      slug: 'firm',
      address: null,
      city: null,
      state: null,
      zip: null,
      governingState: null,
      governingCounty: null,
      firmPhone: '+18786780999',
      firmEmail: 'private@example.com',
      firmWebsite: null,
    } as never)
    vi.mocked(prisma.organization.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.organization.count).mockResolvedValue(0)
    vi.mocked(prisma.organization.update).mockResolvedValue({
      name: 'Firm',
      smsLanguage: 'EN',
      missedCallTextBack: true,
      autoSendFormClientUploadLink: false,
      calculatorAgreementPaymentMode: 'AUTO_SEND',
      defaultUploadLinkTemplateId: null,
      defaultUploadLinkLanguage: 'EN',
      slug: 'firm',
      clerkOrgId: 'clerk_org_1',
      address: null,
      city: null,
      state: null,
      zip: null,
      governingState: null,
      governingCounty: null,
      firmPhone: null,
      firmEmail: 'private@example.com',
      firmWebsite: null,
    } as never)
  })

  it('returns configured Twilio inbound number instead of the stored firm phone', async () => {
    const res = await createApp().request('/org-settings')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expect.objectContaining({
      firmPhone: '+18786780999',
      twilioInboundNumber: '+15550001111',
    }))
  })

  it('returns calculator agreement payment mode from GET', async () => {
    const res = await createApp().request('/org-settings')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expect.objectContaining({
      calculatorAgreementPaymentMode: 'AUTO_SEND',
    }))
  })

  it('updates calculator agreement payment mode as an admin-only setting', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({
      name: 'Firm',
      registrationHeaderMode: 'DEFAULT',
      registrationTitle: null,
      registrationSubtitle: null,
      smsLanguage: 'EN',
      missedCallTextBack: true,
      autoSendFormClientUploadLink: false,
      calculatorAgreementPaymentMode: 'STAFF_REVIEW',
      defaultUploadLinkTemplateId: null,
      defaultUploadLinkLanguage: 'EN',
      slug: 'firm',
      clerkOrgId: 'clerk_org_1',
      address: null,
      city: null,
      state: null,
      zip: null,
      governingState: null,
      governingCounty: null,
      firmPhone: null,
      firmEmail: 'private@example.com',
      firmWebsite: null,
    } as never)

    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ calculatorAgreementPaymentMode: 'STAFF_REVIEW' }),
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expect.objectContaining({
      calculatorAgreementPaymentMode: 'STAFF_REVIEW',
    }))
    expect(prisma.organization.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ calculatorAgreementPaymentMode: 'STAFF_REVIEW' }),
    }))
    expect(logStaffActivity).toHaveBeenCalledWith(expect.objectContaining({
      metadata: { changedFields: ['calculatorAgreementPaymentMode'] },
    }))
  })

  it('rejects invalid calculator agreement payment modes', async () => {
    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ calculatorAgreementPaymentMode: 'NONE' }),
    })

    expect(res.status).toBe(400)
    expect(prisma.organization.update).not.toHaveBeenCalled()
  })

  it('denies non-admin calculator agreement payment mode updates', async () => {
    const res = await createApp('MANAGER').request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ calculatorAgreementPaymentMode: 'STAFF_REVIEW' }),
    })

    expect(res.status).toBe(403)
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(logStaffActivity).toHaveBeenCalledWith(expect.objectContaining({
      actorStaffId: 'staff_manager',
      riskLevel: 'HIGH',
      metadata: {
        result: 'denied',
        reason: 'non_admin_org_settings_update',
        changedFields: ['calculatorAgreementPaymentMode'],
      },
    }))
  })

  it('logs changed field names without raw setting values', async () => {
    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Firm',
        firmEmail: 'private@example.com',
        smsLanguage: 'EN',
      }),
    })

    expect(res.status).toBe(200)
    expect(logStaffActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org_1',
        actorStaffId: 'staff_admin',
        action: 'settings.organization_updated',
        metadata: {
          changedFields: ['name', 'smsLanguage', 'firmEmail'],
        },
      })
    )
    const metadata = vi.mocked(logStaffActivity).mock.calls[0][0].metadata as Record<string, unknown>
    expect(JSON.stringify(metadata)).not.toContain('private@example.com')
    expect(JSON.stringify(metadata)).not.toContain('Firm')
  })

  it.each(['MANAGER', 'STAFF'] as const)('denies %s organization settings updates with audit log', async (role) => {
    const res = await createApp(role).request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Private Firm',
        smsLanguage: 'EN',
      }),
    })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Admin access required' })
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(logStaffActivity).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: 'org_1',
      actorStaffId: `staff_${role.toLowerCase()}`,
      action: 'settings.organization_updated',
      riskLevel: 'HIGH',
      metadata: {
        result: 'denied',
        reason: 'non_admin_org_settings_update',
        changedFields: ['name', 'smsLanguage'],
      },
    }))
  })

  it('denies non-admin organization settings updates before body validation', async () => {
    const res = await createApp('MANAGER').request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 123,
      }),
    })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Admin access required' })
    expect(prisma.organization.update).not.toHaveBeenCalled()
    expect(logStaffActivity).toHaveBeenCalledWith(expect.objectContaining({
      actorStaffId: 'staff_manager',
      riskLevel: 'HIGH',
      metadata: {
        result: 'denied',
        reason: 'non_admin_org_settings_update',
        changedFields: ['name'],
      },
    }))
  })

  it('rejects duplicate active firm phone numbers', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ id: 'org_2' } as never)

    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firmPhone: '+15550001111',
      }),
    })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'FIRM_PHONE_TAKEN' })
    expect(vi.mocked(prisma.organization.update)).not.toHaveBeenCalled()
  })

  it('normalizes firm phone before duplicate check and update', async () => {
    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firmPhone: '(555) 000-1111',
      }),
    })

    expect(res.status).toBe(200)
    expect(formatPhoneToE164).toHaveBeenCalledWith('(555) 000-1111')
    expect(prisma.organization.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ firmPhone: '+15550001111' }),
    }))
    expect(prisma.organization.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ firmPhone: '+15550001111' }),
    }))
  })

  it('rejects invalid normalized firm phone numbers', async () => {
    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firmPhone: '555',
      }),
    })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'INVALID_FIRM_PHONE' })
    expect(prisma.organization.update).not.toHaveBeenCalled()
  })

  it('rejects firm phone changes that do not match the configured Twilio number', async () => {
    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firmPhone: '(555) 222-3333',
      }),
    })

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'FIRM_PHONE_LOCKED_TO_TWILIO_NUMBER' })
    expect(prisma.organization.update).not.toHaveBeenCalled()
  })

  it('maps database firm phone unique conflicts to FIRM_PHONE_TAKEN', async () => {
    vi.mocked(prisma.organization.update).mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['firmPhone'] },
      })
    )

    const res = await createApp().request('/org-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firmPhone: '+15550001111',
      }),
    })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'FIRM_PHONE_TAKEN' })
  })

  describe('tip phone number', () => {
    const save = (tipPhoneNumber: string | null, role?: 'MANAGER' | 'STAFF') =>
      createApp(role).request('/org-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipPhoneNumber }),
      })

    it.each([
      ['(878) 678-9996', '+18786789996'],
      ['  ', null],
      [null, null],
    ])('saves %j as %j', async (typed, saved) => {
      expect((await save(typed)).status).toBe(200)
      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ tipPhoneNumber: saved }) })
      )
      expect(JSON.stringify(vi.mocked(logStaffActivity).mock.calls)).not.toContain('6789996')
    })

    it('can be changed by administrators only', async () => {
      expect((await save('(878) 678-9996', 'MANAGER')).status).toBe(403)
      expect((await save('(878) 678-9996', 'STAFF')).status).toBe(403)
      expect(prisma.organization.update).not.toHaveBeenCalled()
    })

    it('refuses numbers on which tip texts cannot work', async () => {
      const problem = async (phone: string) => {
        const response = await save(phone)
        return [response.status, ((await response.json()) as { error: string }).error]
      }
      expect(await problem('12345')).toEqual([400, 'INVALID_TIP_PHONE'])
      expect(await problem('+447911123456')).toEqual([400, 'INVALID_TIP_PHONE'])
      // The number all client texts go out from
      expect(await problem('(555) 000-1111')).toEqual([400, 'TIP_PHONE_IS_OFFICE_NUMBER'])
      vi.mocked(prisma.organization.count).mockResolvedValueOnce(1)
      expect(await problem('(878) 678-9996')).toEqual([400, 'TIP_PHONE_IS_OFFICE_NUMBER'])
      vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ id: 'org_2' } as never)
      expect(await problem('(878) 678-9996')).toEqual([409, 'TIP_PHONE_TAKEN'])
      expect(prisma.organization.update).not.toHaveBeenCalled()

      vi.mocked(prisma.organization.update).mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
          meta: { target: ['tipPhoneNumber'] },
        })
      )
      expect(await problem('(878) 678-9996')).toEqual([409, 'TIP_PHONE_TAKEN'])
    })
  })
})
