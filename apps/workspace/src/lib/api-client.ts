/**
 * API client for Ella Workspace
 * Centralized HTTP client with type-safe request handling
 * Features: timeout, retry logic, env validation
 */
import type {
  ClientDriveStructureCreateInput,
  ClientDriveStructureOptionsDto,
  ClientDriveStructureResponseDto,
  GoogleDriveConnectionDto,
  MessageReaction,
} from '@ella/shared'
import { BULK_SMS_MAX_RECIPIENTS } from '@ella/shared/constants'
import type { PricingCalculatorInput } from '@ella/shared/pricing'

export { BULK_SMS_MAX_RECIPIENTS }

// Environment validation
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3002'

// Validate API URL format
if (typeof API_BASE_URL !== 'string' || !API_BASE_URL.startsWith('http')) {
  console.error('[API Client] Invalid VITE_API_URL. Using default: http://localhost:3002')
}

// Configuration
const DEFAULT_TIMEOUT = 30000 // 30 seconds
const MAX_RETRIES = 3
const RETRY_DELAY_BASE = 1000 // 1 second base delay for exponential backoff

// Auth token getter (set by ClerkAuthProvider)
let getAuthToken: (() => Promise<string | null>) | null = null

/**
 * Set the auth token getter function (called by ClerkAuthProvider)
 */
export function setAuthTokenGetter(getter: () => Promise<string | null>) {
  getAuthToken = getter
}

export interface UploadedPdfResult {
  key: string
  pageCount: number
  previewUrl: string | null
}

/**
 * Multipart upload of an agreement source PDF. Bypasses the JSON `request<>`
 * helper because the body is FormData (browser sets the multipart boundary).
 * Shared by `api.clients.agreements.uploadPdf` and `api.leads.agreements.uploadPdf`.
 */
async function uploadAgreementPdf(basePath: string, file: File): Promise<UploadedPdfResult> {
  const headers: Record<string, string> = {}
  if (getAuthToken) {
    const token = await getAuthToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  const formData = new FormData()
  formData.append('file', file)
  const response = await fetch(`${API_BASE_URL}${basePath}/upload-pdf`, {
    method: 'POST',
    headers,
    body: formData,
  })
  if (!response.ok) {
    let message = `Upload failed (${response.status})`
    try {
      const data = (await response.json()) as { error?: string; message?: string }
      if (data?.message || data?.error) message = data.message || data.error || message
    } catch {
      // Body wasn't JSON — keep generic message
    }
    throw new ApiError(response.status, 'UPLOAD_FAILED', message)
  }
  const json = (await response.json()) as { success: boolean; data: UploadedPdfResult }
  return json.data
}

// API error class for consistent error handling
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public payload?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

let disabledAccountHandler: (() => void) | null = null

export function setDisabledAccountHandler(handler: (() => void) | null) {
  disabledAccountHandler = handler
}

export function isDisabledAccountError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status !== 403) return false

  const payload = error.payload as { message?: unknown; error?: unknown; code?: unknown } | undefined
  const payloadMessage = typeof payload?.message === 'string' ? payload.message : ''
  const payloadError = typeof payload?.error === 'string' ? payload.error : ''
  const payloadCode = typeof payload?.code === 'string' ? payload.code : ''

  return (
    error.message === 'Account has been disabled' ||
    payloadMessage === 'Account has been disabled' ||
    payloadError === 'ACCOUNT_DISABLED' ||
    payloadCode === 'ACCOUNT_DISABLED'
  )
}

function notifyDisabledAccount(error: ApiError) {
  if (isDisabledAccountError(error)) {
    disabledAccountHandler?.()
  }
}

// Generic response type for paginated lists
export interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface CreateCheckoutSessionInput {
  pricingInput: PricingCalculatorInput
  draftId?: string
  draftUpdatedAt?: string
  customerEmail?: string
  customerName?: string
  businessName?: string
  quoteNotes?: string
}

export interface PricingQuoteDraftCleanupResult {
  draftConsumed?: boolean
  draftCleanupStatus?: PricingQuoteDraftCleanupStatus
}

export interface CheckoutSessionResponse extends PricingQuoteDraftCleanupResult {
  quoteId: string
  checkoutUrl: string
  sessionId: string
}

export interface SendQuoteRecipient {
  type: 'client' | 'lead'
  id: string
}

export interface SendQuoteInput {
  pricingInput: PricingCalculatorInput
  draftId?: string
  draftUpdatedAt?: string
  recipient: SendQuoteRecipient
  customerEmail?: string
  customerName?: string
  businessName?: string
}

export interface SendQuoteResponse extends PricingQuoteDraftCleanupResult {
  quoteId: string
  payToken: string
  payUrl: string
  smsSent: boolean
  /** Set only when `smsSent` is false, so the UI can offer a copy-link fallback. */
  smsSkippedReason?: 'no_phone' | 'send_failed'
}

export type PricingQuoteDraftCleanupStatus =
  | 'consumed'
  | 'already_absent'
  | 'version_conflict'
  | 'failed'

export interface RecipientResult {
  id: string
  type: 'client' | 'lead'
  firstName: string | null
  lastName: string | null
  businessName: string | null
  /** Last 4 digits of the phone, or null — full numbers never leave the API. */
  phoneLast4: string | null
}

export interface RecipientSearchResponse {
  clients: RecipientResult[]
  leads: RecipientResult[]
}

export type RecipientSearchType = 'all' | 'client' | 'lead'

export interface RecipientSearchOptions {
  type?: RecipientSearchType
}

export interface CompanyVaultCredential {
  id: string
  toolName: string
  username: string | null
  password: string | null
  note: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface CompanyVaultListResponse {
  credentials: CompanyVaultCredential[]
}

export interface CompanyVaultInput {
  toolName: string
  username?: string | null
  password?: string | null
  note?: string | null
}

export interface WebPushVapidPublicKeyResponse {
  configured: boolean
  publicKey: string | null
}

export interface WebPushSubscriptionSummary {
  id: string
  deviceLabel: string | null
  userAgent: string | null
  createdAt: string
  lastSeenAt: string
  lastSentAt: string | null
}

export interface WebPushSubscriptionListResponse {
  data: WebPushSubscriptionSummary[]
}

export interface WebPushCurrentSubscriptionResponse {
  current: boolean
  data: WebPushSubscriptionSummary | null
}

export interface WebPushSubscribeInput {
  endpoint: string
  expirationTime?: number | null
  keys: {
    p256dh: string
    auth: string
  }
  deviceLabel?: string
}

export interface WebPushSubscribeResponse {
  data: WebPushSubscriptionSummary
}

export interface WebPushUnsubscribeResponse {
  success: boolean
  disabled: boolean
}

export interface WebPushDeliveryResult {
  configured: boolean
  attempted: number
  sent: number
  failed: number
  disabled: number
  skippedReason?:
    | 'not_configured'
    | 'configuration_error'
    | 'query_failed'
    | 'no_staff'
    | 'no_subscriptions'
  failures: Array<{
    subscriptionId: string
    statusCode?: number
  }>
}

export interface WebPushTestResponse {
  success: boolean
  result: WebPushDeliveryResult
}

// --- Custom (free-form) payment links --------------------------------------
// Staff type arbitrary line items instead of driving the pricing calculator.
// Shapes mirror the API `createCustomCheckoutSchema` / `sendCustomQuoteSchema`.

export interface CustomLineItemInput {
  label: string
  description?: string
  unitAmountCents: number
  quantity: number
}

export interface CreateCustomCheckoutInput {
  billingInterval: 'one_time' | 'month' | 'year'
  items: CustomLineItemInput[]
  /** One-time add-on items; only valid for recurring (month/year) links. */
  oneTimeItems?: CustomLineItemInput[]
  customerEmail?: string
  customerName?: string
  businessName?: string
  /** Owner-attached coupon (`Coupon.id`). Mutually exclusive with allowPromotionCodes. */
  couponId?: string
  /** Let the client type a promo code at Stripe checkout. Mutually exclusive with couponId. */
  allowPromotionCodes?: boolean
}

export interface SendCustomQuoteInput extends CreateCustomCheckoutInput {
  recipient: SendQuoteRecipient
}

export interface PricingQuoteDraftSummary {
  id: string
  name: string
  monthlyTotalCents: number
  setupTotalCents: number
  createdAt: string
  updatedAt: string
}

export interface PricingQuoteDraftDetail extends PricingQuoteDraftSummary {
  pricingInput: PricingCalculatorInput
}

export interface CreatePricingQuoteDraftInput {
  name: string
  pricingInput: PricingCalculatorInput
}

export interface UpdatePricingQuoteDraftInput {
  expectedUpdatedAt: string
  name?: string
  pricingInput?: PricingCalculatorInput
}

export type PaymentTemplatePayload = Pick<
  CreateCustomCheckoutInput,
  'billingInterval' | 'items' | 'oneTimeItems'
>

export interface PaymentTemplateSummary {
  id: string
  name: string
  description: string | null
  template: PaymentTemplatePayload
  itemCount: number
  totalCents: number
  createdAt: string
  updatedAt: string
}

export interface CreatePaymentTemplateInput {
  name: string
  description?: string
  template: PaymentTemplatePayload
}

export interface UpdatePaymentTemplateInput {
  name?: string
  description?: string | null
  template?: PaymentTemplatePayload
}

export interface ListPaymentTemplatesResponse {
  templates: PaymentTemplateSummary[]
}

/**
 * Coupon summary returned by `GET /coupons`. Used both by the custom-link
 * discount picker (active coupons) and the management panel (all fields).
 * `redeemBy`/`createdAt` arrive as ISO strings over JSON.
 */
export interface CouponSummary {
  id: string
  code: string
  name: string | null
  discountType: 'percent' | 'amount'
  percentOff: number | null
  amountOffCents: number | null
  currency: string
  duration: 'once' | 'forever' | 'repeating'
  durationInMonths: number | null
  maxRedemptions: number | null
  redeemBy: string | null
  timesRedeemed: number
  active: boolean
  createdAt: string
}

export interface ListCouponsResponse {
  coupons: CouponSummary[]
}

/** Create-coupon payload mirroring the API `createCouponSchema` (Phase 4). */
export interface CreateCouponInput {
  code: string
  name?: string
  discountType: 'percent' | 'amount'
  percentOff?: number
  amountOffCents?: number
  currency?: string
  duration: 'once' | 'forever' | 'repeating'
  durationInMonths?: number
  maxRedemptions?: number
  redeemBy?: string
}

// Request options type
interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>
  timeout?: number
  retries?: number // Number of retries (0 = no retry)
  responseType?: 'json' | 'blob' // 'blob' for an answer that is a file; errors are JSON either way
}

// Check if error is retryable (network errors, 5xx, 429)
function isRetryable(error: ApiError): boolean {
  if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') return true
  if (error.status >= 500 && error.status < 600) return true
  if (error.status === 429) return true // Rate limited
  return false
}

// Sleep helper for retry delay
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Build URL with query params
function buildUrl(path: string, params?: Record<string, string | number | boolean | undefined>): string {
  const url = new URL(`${API_BASE_URL}${path}`)
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        url.searchParams.append(key, String(value))
      }
    })
  }
  return url.toString()
}

// Single request attempt with timeout
async function attemptRequest<T>(
  url: string,
  fetchOptions: RequestInit,
  timeout: number,
  responseType: RequestOptions['responseType']
): Promise<T> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    // Skip Content-Type for FormData (browser sets multipart boundary automatically)
    const isFormData = fetchOptions.body instanceof FormData
    const headers = isFormData
      ? { ...fetchOptions.headers }
      : { 'Content-Type': 'application/json', ...fetchOptions.headers }

    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
      headers,
    })
    if (responseType === 'blob' && response.ok) return (await response.blob()) as T

    let data: unknown
    try {
      data = await response.json()
    } catch {
      throw new ApiError(response.status, 'PARSE_ERROR', 'Failed to parse response')
    }

    if (!response.ok) {
      const errorData = data as { code?: string; error?: string; message?: string }
      const apiError = new ApiError(
        response.status,
        errorData.code || errorData.error || 'UNKNOWN_ERROR',
        errorData.message || errorData.error || 'An unknown error occurred',
        errorData
      )
      notifyDisabledAccount(apiError)
      throw apiError
    }

    return data as T
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(408, 'TIMEOUT', 'Request timed out')
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Network error occurred')
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Fetch a media file with auth headers and return a Blob directly.
 * Used for bulk downloads where we need the raw blob data.
 * Includes a 30s timeout for larger files.
 */
export async function fetchMediaBlob(relativePath: string): Promise<Blob> {
  const url = `${API_BASE_URL}${relativePath}`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 30000) // 30s for larger files

  try {
    let authHeaders: Record<string, string> = {}
    if (getAuthToken) {
      const token = await getAuthToken()
      if (token) {
        authHeaders = { Authorization: `Bearer ${token}` }
      }
    }

    const response = await fetch(url, {
      headers: authHeaders,
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`Failed to fetch media: ${response.status}`)
    }

    return await response.blob()
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Fetch a media file with auth headers and return a blob URL for <img> rendering.
 * Used for attachment proxy endpoints that require authentication.
 * Includes a 15s timeout to prevent hanging requests from blocking the UI.
 */
export async function fetchMediaBlobUrl(relativePath: string): Promise<string> {
  const blob = await fetchMediaBlob(relativePath)
  return URL.createObjectURL(blob)
}

// Core fetch wrapper with error handling, timeout, and retry logic
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { params, timeout = DEFAULT_TIMEOUT, retries = MAX_RETRIES, responseType, ...fetchOptions } = options
  const url = buildUrl(path, params)

  // Get auth token if available
  let authHeaders: Record<string, string> = {}
  if (getAuthToken) {
    const token = await getAuthToken()
    if (token) {
      authHeaders = { Authorization: `Bearer ${token}` }
    }
  }

  // Merge auth headers with existing headers
  const headersWithAuth = {
    ...fetchOptions.headers,
    ...authHeaders,
  } as Record<string, string>

  let lastError: ApiError | null = null
  let hasRetriedAuth = false

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await attemptRequest<T>(url, { ...fetchOptions, headers: headersWithAuth }, timeout, responseType)
    } catch (error) {
      lastError = error instanceof ApiError ? error : new ApiError(0, 'UNKNOWN', 'Unknown error')

      // Don't retry if not retryable or last attempt
      if (!isRetryable(lastError) || attempt === retries) {
        break // exit loop, try auth refresh below
      }

      // Exponential backoff: 1s, 2s, 4s...
      const delay = RETRY_DELAY_BASE * Math.pow(2, attempt)
      await sleep(delay)
    }
  }

  // On 401, refresh token and retry once (works even with retries: 0)
  if (lastError?.status === 401 && !hasRetriedAuth && getAuthToken) {
    hasRetriedAuth = true
    const freshToken = await getAuthToken()
    if (freshToken) {
      headersWithAuth['Authorization'] = `Bearer ${freshToken}`
      return await attemptRequest<T>(url, { ...fetchOptions, headers: headersWithAuth }, timeout, responseType)
    }
  }

  throw lastError || new ApiError(0, 'UNKNOWN', 'Request failed')
}

// API methods organized by resource
export const api = {
  googleDrive: {
    status: () => request<{
      isConfigured: boolean
      isAdmin: boolean
      connected: boolean
      connection: GoogleDriveConnectionDto | null
    }>('/integrations/google-drive/status'),
    getOAuthUrl: (data: { rootFolderId?: string; adminGroupEmail?: string | null }) =>
      request<{ url: string }>('/integrations/google-drive/oauth-url', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),
    saveSettings: (data: { rootFolderId: string; adminGroupEmail?: string | null }) =>
      request<{ connection: GoogleDriveConnectionDto }>('/integrations/google-drive/settings', {
        method: 'PATCH',
        body: JSON.stringify(data),
        retries: 0,
      }),
  },

  billing: {
    createCheckoutSession: (data: CreateCheckoutSessionInput) =>
      request<CheckoutSessionResponse>('/billing/checkout-sessions', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    sendQuote: (data: SendQuoteInput) =>
      request<SendQuoteResponse>('/billing/quotes/send', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    // Custom (free-form) payment links — staff-typed line items, not calculator-driven.
    createCustomCheckoutSession: (data: CreateCustomCheckoutInput) =>
      request<CheckoutSessionResponse>('/billing/checkout-sessions/custom', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    sendCustomQuote: (data: SendCustomQuoteInput) =>
      request<SendQuoteResponse>('/billing/quotes/send/custom', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    listPricingQuoteDrafts: () =>
      request<{ drafts: PricingQuoteDraftSummary[] }>('/billing/quote-drafts'),

    getPricingQuoteDraft: async (id: string) => {
      const response = await request<{ draft: PricingQuoteDraftDetail }>(
        `/billing/quote-drafts/${encodeURIComponent(id)}`
      )
      return response.draft
    },

    createPricingQuoteDraft: async (data: CreatePricingQuoteDraftInput) => {
      const response = await request<{ draft: PricingQuoteDraftDetail }>('/billing/quote-drafts', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      })
      return response.draft
    },

    updatePricingQuoteDraft: async (id: string, data: UpdatePricingQuoteDraftInput) => {
      const response = await request<{ draft: PricingQuoteDraftDetail }>(
        `/billing/quote-drafts/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: JSON.stringify(data), retries: 0 }
      )
      return response.draft
    },

    deletePricingQuoteDraft: (id: string, expectedUpdatedAt?: string) => {
      const query = expectedUpdatedAt
        ? `?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`
        : ''
      return request<{ id: string; deleted: true }>(
        `/billing/quote-drafts/${encodeURIComponent(id)}${query}`,
        { method: 'DELETE', retries: 0 }
      )
    },

    listPaymentTemplates: () =>
      request<ListPaymentTemplatesResponse>('/billing/payment-templates'),

    createPaymentTemplate: async (data: CreatePaymentTemplateInput) => {
      const response = await request<{ template: PaymentTemplateSummary }>(
        '/billing/payment-templates',
        {
          method: 'POST',
          body: JSON.stringify(data),
          retries: 0,
        }
      )
      return response.template
    },

    updatePaymentTemplate: async (id: string, data: UpdatePaymentTemplateInput) => {
      const response = await request<{ template: PaymentTemplateSummary }>(
        `/billing/payment-templates/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(data),
          retries: 0,
        }
      )
      return response.template
    },

    archivePaymentTemplate: async (id: string) => {
      const response = await request<{ template: PaymentTemplateSummary }>(
        `/billing/payment-templates/${id}`,
        { method: 'DELETE', retries: 0 }
      )
      return response.template
    },
  },

  // Recipient search (combined Clients + Leads by default) for sending pricing quotes
  recipients: {
    search: (q: string, options?: RecipientSearchOptions) =>
      request<RecipientSearchResponse>('/recipients/search', {
        params: { q, type: options?.type },
      }),
  },

  push: {
    getVapidPublicKey: () =>
      request<WebPushVapidPublicKeyResponse>('/push/vapid-public-key', { retries: 0 }),

    listSubscriptions: () =>
      request<WebPushSubscriptionListResponse>('/push/subscriptions'),

    getCurrentSubscription: (endpoint: string) =>
      request<WebPushCurrentSubscriptionResponse>('/push/current', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
        retries: 0,
      }),

    subscribe: (data: WebPushSubscribeInput) =>
      request<WebPushSubscribeResponse>('/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    unsubscribe: (endpoint: string) =>
      request<WebPushUnsubscribeResponse>('/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
        retries: 0,
      }),

    sendTest: () =>
      request<WebPushTestResponse>('/push/test', {
        method: 'POST',
        retries: 0,
      }),
  },

  companyVault: {
    list: (params?: { search?: string }) =>
      request<CompanyVaultListResponse>('/company-vault', { params }),
    create: async (data: CompanyVaultInput) => {
      const response = await request<{ credential: CompanyVaultCredential }>(
        '/company-vault',
        {
          method: 'POST',
          body: JSON.stringify(data),
          retries: 0,
        }
      )
      return response.credential
    },
    update: async (id: string, data: Partial<CompanyVaultInput>) => {
      const response = await request<{ credential: CompanyVaultCredential }>(
        `/company-vault/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(data),
          retries: 0,
        }
      )
      return response.credential
    },
    reorder: (credentialIds: string[]) =>
      request<{ success: boolean }>('/company-vault/reorder', {
        method: 'POST',
        body: JSON.stringify({ credentialIds }),
        retries: 0,
      }),
    delete: (id: string) =>
      request<{ success: boolean }>(`/company-vault/${id}`, {
        method: 'DELETE',
        retries: 0,
      }),
  },

  // Coupons (Stripe-synced) — list/create/disable for picker + management panel
  coupons: {
    list: (params?: { active?: boolean }) =>
      request<ListCouponsResponse>('/coupons', {
        params: params?.active != null ? { active: String(params.active) } : undefined,
      }),

    create: (data: CreateCouponInput) =>
      request<CouponSummary>('/coupons', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    disable: (id: string) =>
      request<CouponSummary>(`/coupons/${id}/disable`, { method: 'PATCH' }),
  },

  // Clients
  clients: {
    list: (params?: { page?: number; limit?: number; search?: string; managedById?: string; attention?: 'newUploads' | 'needsVerification' | 'stale' | 'readyForEntry'; tag?: string; clientType?: ClientType }) =>
      request<PaginatedResponse<ClientWithActions> & { attentionSummary: { newUploads: number; needsVerification: number; stale: number; readyForEntry: number } }>('/clients', { params }),

    tags: () =>
      request<{ success: boolean; data: string[] }>('/clients/tags'),

    // Search for existing client by phone (for returning client detection)
    searchByPhone: async (phone: string) => {
      // Normalize phone by removing non-digits
      const normalizedPhone = phone.replace(/\D/g, '').slice(-10)
      if (normalizedPhone.length < 10) return null
      const result = await request<PaginatedResponse<ClientWithActions>>('/clients', {
        // Only a person with this very phone: not a company, not the owner of a
        // company that has it
        params: { search: normalizedPhone, phone: normalizedPhone, limit: 1, clientType: 'INDIVIDUAL' },
      })
      return result.data?.[0] ?? null
    },

    get: (id: string) => request<ClientDetail>(`/clients/${id}`),

    driveStructure: {
      get: (id: string) => request<ClientDriveStructureResponseDto>(`/clients/${id}/drive-structure`),
      options: (id: string) => request<ClientDriveStructureOptionsDto>(`/clients/${id}/drive-structure/options`),
      create: (id: string, data: ClientDriveStructureCreateInput) =>
        request<ClientDriveStructureResponseDto>(`/clients/${id}/drive-structure`, {
          method: 'POST',
          body: JSON.stringify(data),
          retries: 0,
        }),
    },

    create: (data: CreateClientInput) =>
      request<CreateClientResponse>('/clients', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    createWithBusiness: (data: CreateWithBusinessInput) =>
      request<CreateWithBusinessResponse>('/clients/create-with-business', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    linkBusiness: (clientId: string, data: LinkBusinessInput) =>
      request<LinkBusinessResponse>(`/clients/${clientId}/link-business`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: UpdateClientInput) =>
      request<Client>(`/clients/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      request<{ success: boolean; message: string }>(`/clients/${id}`, {
        method: 'DELETE',
      }),

    updateManagedBy: (clientId: string, staffIdOrIds: string | string[] | null) =>
      request<{ data: { managedBy: StaffManagerSummary | null; managedByStaff: StaffManagerSummary[] } }>(
        `/clients/${clientId}/managed-by`,
        {
          method: 'PATCH',
          body: JSON.stringify(Array.isArray(staffIdOrIds)
            ? { staffIds: staffIdOrIds }
            : { staffId: staffIdOrIds }),
        }
      ),

    resendSms: (id: string) =>
      request<{ success: boolean; error: string | null; smsEnabled: boolean }>(
        `/clients/${id}/resend-sms`,
        { method: 'POST' }
      ),

    sendUploadLink: (id: string, customMessage?: string, targetCaseId?: string) =>
      request<{ success: boolean; messageId?: string; targetCaseId?: string }>(
        `/clients/${id}/send-upload-link`,
        { method: 'POST', body: JSON.stringify({ customMessage, targetCaseId }) }
      ),

    // Cascade cleanup when parent answer changes to false
    cascadeCleanup: (id: string, data: { changedKey: string; caseId?: string }) =>
      request<{ success: boolean; deletedAnswers: string[]; deletedItems: number }>(
        `/clients/${id}/cascade-cleanup`,
        { method: 'POST', body: JSON.stringify(data) }
      ),

    // Update client profile (intakeAnswers + filingStatus)
    updateProfile: (id: string, data: UpdateProfileInput) =>
      request<UpdateProfileResponse>(`/clients/${id}/profile`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    // Get client stats for overview tab
    getStats: (id: string) =>
      request<ClientStats>(`/clients/${id}/stats`),

    // Get client activity timeline
    getActivity: (id: string) =>
      request<{ data: ClientActivity[] }>(`/clients/${id}/activity`),

    // Staff-safe read model of services proven by eligible settled quotes.
    paidServices: {
      list: (clientId: string) =>
        request<ClientPaidServicesResponse>(`/clients/${clientId}/paid-services`),
    },

    // Update client notes
    updateNotes: (id: string, notes: string) =>
      request<{ notes: string; notesUpdatedAt: string | null }>(`/clients/${id}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ notes }),
      }),

    // Avatar management
    getAvatarPresignedUrl: (id: string, data: { contentType: string; fileSize: number }) =>
      request<{ uploadUrl: string; r2Key: string }>(`/clients/${id}/avatar/presigned-url`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    confirmAvatarUpload: (id: string, r2Key: string) =>
      request<{ id: string; avatarUrl: string }>(`/clients/${id}/avatar`, {
        method: 'PATCH',
        body: JSON.stringify({ r2Key }),
      }),

    deleteAvatar: (id: string) =>
      request<{ id: string; avatarUrl: null }>(`/clients/${id}/avatar`, {
        method: 'DELETE',
      }),

    // Client agreements — listing is org-scoped (any staff with client access);
    // mutations require org-admin. Mirrors `api.leads.agreements` shape so the
    // shared frontend components can target either entity.
    agreements: {
      list: (clientId: string, params?: { type?: AgreementType }) =>
        request<{ success: boolean; data: Agreement[] }>(`/clients/${clientId}/agreements`, { params }),

      create: (clientId: string, body: CreateAgreementPayload) =>
        request<{ success: boolean; data: Agreement; url: string }>(
          `/clients/${clientId}/agreements`,
          { method: 'POST', body: JSON.stringify(body) },
        ),

      saveDraft: (clientId: string, body: SaveAgreementDraftPayload) =>
        request<{ success: boolean; data: Agreement }>(
          `/clients/${clientId}/agreements/drafts`,
          { method: 'POST', body: JSON.stringify(body) },
        ),

      updateDraft: (
        clientId: string,
        agreementId: string,
        body: UpdateAgreementDraftPayload,
      ) =>
        request<{ success: boolean; data: Agreement }>(
          `/clients/${clientId}/agreements/${agreementId}/draft`,
          { method: 'PATCH', body: JSON.stringify(body), retries: 0 },
        ),

      sendDraft: (
        clientId: string,
        agreementId: string,
        body: SendAgreementDraftPayload,
      ) =>
        request<{ success: boolean; data: Agreement; url: string }>(
          `/clients/${clientId}/agreements/${agreementId}/send`,
          { method: 'POST', body: JSON.stringify(body), retries: 0 },
        ),

      sendPaymentPortal: (clientId: string, agreementId: string) =>
        request<AgreementPaymentPortalSendResult>(
          `/clients/${clientId}/agreements/${agreementId}/send-payment-portal`,
          { method: 'POST', retries: 0 },
        ),

      discardDraft: (clientId: string, agreementId: string, body: DiscardAgreementDraftPayload) =>
        request<{ success: boolean; data: { id: string; status: 'DISCARDED' } }>(
          `/clients/${clientId}/agreements/${agreementId}/draft`,
          { method: 'DELETE', body: JSON.stringify(body), retries: 0 },
        ),

      resend: (clientId: string, agreementId: string) =>
        request<{ success: boolean; data: Agreement; url: string; rotated: boolean }>(
          `/clients/${clientId}/agreements/${agreementId}/resend`,
          { method: 'POST' },
        ),

      void: (clientId: string, agreementId: string, body: VoidAgreementPayload) =>
        request<{ success: boolean; data: Agreement }>(
          `/clients/${clientId}/agreements/${agreementId}/void`,
          { method: 'POST', body: JSON.stringify(body), retries: 0 },
        ),

      extend: (clientId: string, agreementId: string, body: { days?: number } = {}) =>
        request<{ success: boolean; data: Agreement }>(
          `/clients/${clientId}/agreements/${agreementId}/extend`,
          { method: 'POST', body: JSON.stringify(body) },
        ),

      updateDeposit: (
        clientId: string,
        agreementId: string,
        data: { depositStatus: NdaDepositStatus; depositNote?: string | null; depositPaidAt?: string | null },
      ) =>
        request<{ success: boolean; data: Agreement }>(
          `/clients/${clientId}/agreements/${agreementId}/deposit`,
          { method: 'PATCH', body: JSON.stringify(data) },
        ),

      getPdfUrl: (clientId: string, agreementId: string) =>
        request<{ success: boolean; url: string }>(`/clients/${clientId}/agreements/${agreementId}/pdf`),

      getDefaultHtml: (clientId: string, params?: { type?: AgreementTemplateType }) =>
        request<{ success: boolean; data: { contentHtml: string } }>(
          `/clients/${clientId}/agreements/default-html`,
          { params },
        ),

      // Streams `application/pdf` bytes — frontend renders inside an iframe via
      // a blob URL. Mirrors `api.leads.agreements.previewPdf` exactly.
      previewPdf: async (clientId: string, body: { type?: AgreementType; contentHtml?: string; title?: string } = {}): Promise<Blob> => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        const tokenGetter = getAuthToken
        if (tokenGetter) {
          const token = await tokenGetter()
          if (token) headers.Authorization = `Bearer ${token}`
        }
        const response = await fetch(`${API_BASE_URL}/clients/${clientId}/agreements/preview-pdf`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        })
        if (!response.ok) {
          let message = `Preview failed (${response.status})`
          try {
            const data = (await response.json()) as { error?: string; message?: string }
            if (data?.message || data?.error) message = data.message || data.error || message
          } catch {
            // Body wasn't JSON — keep generic message
          }
          throw new ApiError(response.status, 'PREVIEW_FAILED', message)
        }
        return response.blob()
      },

      // Multipart upload of a source PDF; returns the key passed to `create`.
      uploadPdf: (clientId: string, file: File): Promise<UploadedPdfResult> =>
        uploadAgreementPdf(`/clients/${clientId}/agreements`, file),

      // Re-SMS the portal pay link for the agreement's PENDING deposit Payment.
      resendPaymentLink: (clientId: string, agreementId: string) =>
        request<{ success: boolean; data: { payUrl: string } }>(
          `/clients/${clientId}/agreements/${agreementId}/resend-payment-link`,
          { method: 'POST', retries: 0 }, // no retry — avoid duplicate SMS
        ),
    },

    // Client payments — powers the client profile Payments tab + Overview card
    payments: {
      list: (clientId: string) =>
        request<ClientPaymentsResponse>(
          `/clients/${clientId}/payments`,
        ),
      reconcileReceipt: (clientId: string, paymentId: string) =>
        request<{ success: boolean; refreshed: boolean; data: ClientPayment }>(
          `/clients/${clientId}/payments/${paymentId}/reconcile`,
          { method: 'POST', retries: 0 },
        ),
    },

  },

  // Contractors (under clients)
  contractors: {
    list: (clientId: string) =>
      request<{ data: Contractor[] }>(`/clients/${clientId}/contractors`),

    create: (clientId: string, data: CreateContractorInput) =>
      request<{ data: Contractor }>(`/clients/${clientId}/contractors`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (clientId: string, id: string, data: UpdateContractorInput) =>
      request<{ data: Contractor }>(`/clients/${clientId}/contractors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    delete: (clientId: string, id: string) =>
      request<{ success: boolean }>(`/clients/${clientId}/contractors/${id}`, {
        method: 'DELETE',
      }),

    uploadExcel: (clientId: string, formData: FormData) =>
      request<{ success: boolean; data: ParseResult }>(`/clients/${clientId}/contractors/upload-excel`, {
        method: 'POST',
        body: formData,
        timeout: 120000, // 2 min — server does AI address parsing
        retries: 0, // Don't retry file uploads
      }),

    bulkSave: (clientId: string, data: BulkSaveContractorsInput) =>
      request<{ success: boolean; count: number }>(`/clients/${clientId}/contractors/bulk-save`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    deleteAll: (clientId: string) =>
      request<{ success: boolean; count: number }>(`/clients/${clientId}/contractors/all`, {
        method: 'DELETE',
      }),

    intakeToken: {
      get: (clientId: string) =>
        request<{ data: IntakeToken | null }>(`/clients/${clientId}/intake-token`),

      create: (clientId: string, taxYear?: number) =>
        request<{ data: IntakeToken }>(`/clients/${clientId}/intake-token`, {
          method: 'POST',
          body: JSON.stringify({ taxYear: taxYear ?? new Date().getFullYear() - 1 }),
        }),

      deactivate: (clientId: string) =>
        request<{ success: boolean }>(`/clients/${clientId}/intake-token`, {
          method: 'DELETE',
        }),
    },
  },

  // 1099-NEC Forms (under clients — entity separation)
  form1099nec: {
    status: (clientId: string) =>
      request<{ data: Form1099StatusCounts }>(`/clients/${clientId}/1099-nec/status`),

    create: (clientId: string) =>
      request<{ success: boolean; batchId: string; createdCount: number; errors?: Array<{ sequence: string; errors: string[] }> }>(`/clients/${clientId}/1099-nec/create`, {
        method: 'POST',
      }),

    fetchPdfs: (clientId: string) =>
      request<{ success: boolean; pdfCount: number }>(`/clients/${clientId}/1099-nec/fetch-pdfs`, {
        method: 'POST',
      }),

    prepare: (clientId: string) =>
      request<{ success: boolean; createdCount: number; pdfCount: number; batchId?: string; createErrors?: Array<{ sequence: string; errors: string[] }>; pdfErrors?: string[] }>(`/clients/${clientId}/1099-nec/prepare`, {
        method: 'POST',
        timeout: 120000,
      }),

    downloadPdf: (clientId: string, formId: string) =>
      request<{ url: string; filename: string }>(`/clients/${clientId}/1099-nec/${formId}/pdf`),

    downloadRecipientPdf: (clientId: string, formId: string) =>
      request<{ url: string; filename: string }>(`/clients/${clientId}/1099-nec/${formId}/pdf/recipient`),

    getAllPdfs: (clientId: string) =>
      request<{ data: Array<{ formId: string; url: string; filename: string }> }>(`/clients/${clientId}/1099-nec/pdfs`),

    fetchRecipientPdfs: (clientId: string) =>
      request<{ success: boolean; pdfCount: number; errors?: string[] }>(`/clients/${clientId}/1099-nec/fetch-recipient-pdfs`, {
        method: 'POST',
      }),

    getRecipientPdfs: (clientId: string) =>
      request<{ data: Array<{ formId: string; url: string; filename: string }> }>(`/clients/${clientId}/1099-nec/pdfs/recipient`),

    transmit: (clientId: string) =>
      request<TransmitResponse>(`/clients/${clientId}/1099-nec/transmit`, {
        method: 'POST',
      }),

    getBatches: (clientId: string) =>
      request<{ data: FilingBatch[] }>(`/clients/${clientId}/1099-nec/batches`),

    getBatch: (clientId: string, batchId: string) =>
      request<{ data: FilingBatchDetail }>(`/clients/${clientId}/1099-nec/batches/${batchId}`),

    refreshBatchStatus: (clientId: string, batchId: string) =>
      request<{ success: boolean; status: FilingStatusType }>(`/clients/${clientId}/1099-nec/batches/${batchId}/refresh`, {
        method: 'POST',
      }),
  },

  // Client Groups (entity separation)
  clientGroups: {
    list: (params?: { page?: number; limit?: number; search?: string }) =>
      request<PaginatedResponse<ClientGroup> & { success: boolean }>('/client-groups', { params }),

    get: (id: string) =>
      request<{ success: boolean; data: ClientGroup }>(`/client-groups/${id}`),

    create: (data: { name: string; clientIds?: string[] }) =>
      request<{ success: boolean; data: ClientGroup }>('/client-groups', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: { name?: string; addClientIds?: string[]; removeClientIds?: string[] }) =>
      request<{ success: boolean; data: ClientGroup }>(`/client-groups/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      request<{ success: boolean }>(`/client-groups/${id}`, {
        method: 'DELETE',
      }),

    getGroupImages: (groupId: string, taxYear?: number) =>
      request<GroupImagesResponse>(`/client-groups/${groupId}/images`, {
        params: { taxYear },
      }),
  },

  // Activity timeline
  activity: {
    recent: (params?: ActivityQueryParams) =>
      request<ActivityTimelineResponse>('/activity/recent', { params: params ? { ...params } : undefined }),

    client: (clientId: string, params?: Omit<ActivityQueryParams, 'actorStaffId'>) =>
      request<ActivityTimelineResponse>(`/activity/clients/${clientId}`, { params: params ? { ...params } : undefined }),
  },

  // Tax Cases
  cases: {
    list: (params?: { page?: number; limit?: number; status?: string; taxYear?: number; clientId?: string }) =>
      request<PaginatedResponse<TaxCase>>('/cases', { params }),

    get: (id: string) => request<TaxCaseDetail>(`/cases/${id}`),

    create: (data: CreateCaseInput) =>
      request<TaxCase>('/cases', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: UpdateCaseInput) =>
      request<TaxCase>(`/cases/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    getChecklist: (id: string) =>
      request<ChecklistResponse>(`/cases/${id}/checklist`),

    // Add manual checklist item
    addChecklistItem: (id: string, data: { docType: string; reason?: string; expectedCount?: number }) =>
      request<{ data: ChecklistItem }>(`/cases/${id}/checklist/items`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    // Skip checklist item
    skipChecklistItem: (caseId: string, itemId: string, reason: string) =>
      request<{ data: ChecklistItem }>(`/cases/${caseId}/checklist/items/${itemId}/skip`, {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      }),

    // Unskip checklist item (restore from NOT_REQUIRED)
    unskipChecklistItem: (caseId: string, itemId: string) =>
      request<{ data: ChecklistItem }>(`/cases/${caseId}/checklist/items/${itemId}/unskip`, {
        method: 'PATCH',
      }),

    // Update checklist item notes
    updateChecklistItemNotes: (caseId: string, itemId: string, notes: string) =>
      request<{ data: ChecklistItem }>(`/cases/${caseId}/checklist/items/${itemId}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ notes }),
      }),

    getImages: (id: string, params?: { status?: string }) =>
      request<ImagesResponse>(`/cases/${id}/images`, { params }),

    getDocs: (id: string) => request<DocsResponse>(`/cases/${id}/docs`),

    getImageSignedUrl: (imageId: string) =>
      request<SignedUrlResponse>(`/cases/images/${imageId}/signed-url`),

    // Status action endpoints (Computed Status System)
    sendToReview: (id: string) =>
      request<{ success: boolean }>(`/cases/${id}/send-to-review`, {
        method: 'POST',
      }),

    markFiled: (id: string) =>
      request<CaseFiledActionResponse>(`/cases/${id}/mark-filed`, {
        method: 'POST',
      }),

    reopen: (id: string) =>
      request<CaseReopenActionResponse>(`/cases/${id}/reopen`, {
        method: 'POST',
      }),

    extendIdentityRetention: (id: string, data: { days: IdentityRetentionExtensionDays }) =>
      request<IdentityRetentionExtensionResponse>(`/cases/${id}/identity-retention/extend`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    // Trigger batch document grouping (manual)
    groupDocuments: (id: string, data?: { forceRegroup?: boolean }) =>
      request<GroupDocumentsResponse>(`/cases/${id}/group-documents`, {
        method: 'POST',
        body: JSON.stringify(data ?? {}),
      }),

    // Check batch document grouping job status
    getGroupingStatus: (id: string) =>
      request<GroupingStatusResponse>(`/cases/${id}/grouping-status`),
  },

  // Actions
  actions: {
    list: (params?: { type?: string; priority?: string; assignedToId?: string; isCompleted?: boolean }) =>
      request<ActionsGroupedResponse>('/actions', { params }),

    complete: (id: string) =>
      request<Action>(`/actions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: true }),
      }),
  },

  // Documents
  docs: {
    get: (id: string) => request<DigitalDoc>(`/docs/${id}`),

    verifyAction: (id: string, data: { action: 'verify' | 'reject'; notes?: string }) =>
      request<{ success: boolean; message: string }>(`/docs/${id}/verify-action`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    // Trigger OCR extraction using Gemini AI
    triggerOcr: (id: string) =>
      request<OcrTriggerResponse>(`/docs/${id}/ocr`, {
        method: 'POST',
        timeout: 60000, // 60s timeout for AI processing
      }),

    // Phase 02: Field-level verification & entry tracking
    verifyField: (id: string, data: { field: string; status: FieldVerificationStatus; value?: string }) =>
      request<{ success: boolean; fieldVerifications: Record<string, string> }>(`/docs/${id}/verify-field`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    markCopied: (id: string, field: string) =>
      request<{ success: boolean; copiedFields: Record<string, boolean> }>(`/docs/${id}/mark-copied`, {
        method: 'POST',
        body: JSON.stringify({ field }),
      }),

    completeEntry: (id: string) =>
      request<{ success: boolean; message: string }>(`/docs/${id}/complete-entry`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
  },

  // Raw Images
  images: {
    // Update classification for an image (approve/reject/change type)
    updateClassification: (id: string, data: { docType: string; action: 'approve' | 'reject' }) =>
      request<{ success: boolean; status: string }>(`/images/${id}/classification`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    // Re-trigger AI classification for an image
    reclassify: (id: string) =>
      request<{ success: boolean; message: string; status: string }>(`/images/${id}/reclassify`, {
        method: 'POST',
      }),

    // Phase 02: Request document re-upload with optional SMS
    requestReupload: (id: string, data: { reason: string; fields: string[]; sendSms: boolean }) =>
      request<{ success: boolean; message: string; smsSent: boolean; smsError?: string }>(
        `/images/${id}/request-reupload`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        }
      ),

    // Rename image file (display name only)
    rename: (id: string, filename: string) =>
      request<{ success: boolean; id: string; filename: string }>(`/images/${id}/rename`, {
        method: 'PATCH',
        body: JSON.stringify({ filename }),
      }),

    // Delete a raw image (for duplicates)
    delete: (id: string) =>
      request<{ success: boolean }>(`/images/${id}`, {
        method: 'DELETE',
      }),

    // Force classification on duplicate image (bypass duplicate check)
    classifyAnyway: (id: string) =>
      request<{ success: boolean; message: string }>(`/images/${id}/classify-anyway`, {
        method: 'POST',
      }),

    // Change document category (for drag-drop between categories)
    changeCategory: (id: string, category: DocCategory) =>
      request<{ success: boolean; id: string; category: DocCategory }>(`/images/${id}/category`, {
        method: 'PATCH',
        body: JSON.stringify({ category }),
      }),

    // Batch change category for multiple images (for group drag-drop)
    changeCategoryBatch: (imageIds: string[], category: DocCategory) =>
      request<{ success: boolean; updated: number }>('/images/batch-category', {
        method: 'PATCH',
        body: JSON.stringify({ imageIds, category }),
      }),

    // Mark document as viewed by current staff (for NEW badge tracking)
    markViewed: (id: string) =>
      request<{ success: boolean }>(`/images/${id}/mark-viewed`, {
        method: 'POST',
        retries: 0, // Fire and forget - don't retry
      }),

    // Batch mark multiple documents as viewed (for "Mark all as read" feature)
    batchMarkViewed: (imageIds: string[]) =>
      request<{ success: boolean; marked: number }>('/images/batch-mark-viewed', {
        method: 'POST',
        body: JSON.stringify({ imageIds }),
        retries: 0,
      }),

    // Update image rotation (persist document orientation)
    updateRotation: (id: string, rotation: 0 | 90 | 180 | 270) =>
      request<{ success: boolean; id: string; rotation: number }>(`/images/${id}/rotation`, {
        method: 'PATCH',
        body: JSON.stringify({ rotation }),
        retries: 0, // Non-critical, don't retry
      }),

    // Reassign document to another entity within the same ClientGroup
    reassignEntity: (imageId: string, targetClientId: string) =>
      request<{ success: boolean; id: string; caseId: string; routedFromCaseId: string | null }>(`/images/${imageId}/reassign-entity`, {
        method: 'PATCH',
        body: JSON.stringify({ targetClientId }),
      }),

    // Move document to a specific TaxCase in the same ClientGroup (CPA cleanup tool)
    moveToCase: (imageId: string, targetCaseId: string) =>
      request<{ moved: boolean; rawImageId?: string; fromCaseId?: string; toCaseId?: string; reason?: string }>(`/images/${imageId}/move-to-case`, {
        method: 'POST',
        body: JSON.stringify({ targetCaseId }),
      }),
  },

  // Messages
  messages: {
    list: (caseId: string) => request<MessagesResponse>(`/messages/${caseId}`),

    send: (data: SendMessageInput) =>
      request<SendMessageResponse>('/messages/send', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    sendWithAttachments: (data: SendMessageWithAttachmentsInput) => {
      const formData = new FormData()
      formData.append('caseId', data.caseId)
      if (data.content) formData.append('content', data.content)
      if (data.templateName) formData.append('templateName', data.templateName)
      if (data.translation) {
        formData.append('staffAuthoredContent', data.translation.sourceContent)
        formData.append('staffAuthoredLanguage', data.translation.sourceLanguage)
        formData.append('contentLanguage', data.translation.targetLanguage)
        formData.append('translationEdited', String(data.translation.edited))
      }
      data.images.forEach((image) => formData.append('images', image))
      return request<SendMessageResponse>('/messages/send-with-attachments', {
        method: 'POST',
        body: formData,
        retries: 0,
      })
    },

    translate: (messageId: string, data: TranslateMessageInput = { targetLanguage: 'EN' }) =>
      request<TranslateMessageResponse>(`/messages/${messageId}/translate`, {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    translateCompose: (data: TranslateComposeInput) =>
      request<TranslateComposeResponse>('/messages/compose-translation', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    updateReplyMode: (caseId: string, data: UpdateReplyModeInput) =>
      request<UpdateReplyModeResponse>(`/messages/${caseId}/reply-mode`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        retries: 0,
      }),

    // Unified inbox - list all conversations
    listConversations: (params?: { page?: number; limit?: number; unreadOnly?: boolean }) =>
      request<ConversationsResponse>('/messages/conversations', { params }),

    // Get unread count for a specific case
    getUnreadCount: (caseId: string) =>
      request<{ caseId: string; unreadCount: number }>(`/messages/${caseId}/unread`),

    markRead: (caseId: string, data?: { upTo?: string }) =>
      request<{ caseId: string; unreadCount: number; readAt: string }>(`/messages/${caseId}/read`, {
        method: 'POST',
        body: JSON.stringify(data ?? {}),
      }),
  },

  // Voice Calls
  voice: {
    // Get voice token for Twilio SDK
    getToken: () =>
      request<VoiceTokenResponse>('/voice/token', {
        method: 'POST',
      }),

    // Check voice availability
    getStatus: () =>
      request<VoiceStatusResponse>('/voice/status'),

    // Create call record (before initiating call via SDK)
    createCall: (data: { caseId: string; toPhone: string }) =>
      request<CreateCallResponse>('/voice/calls', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    // Update call message with Twilio CallSid (after device.connect() succeeds)
    updateCallSid: (messageId: string, callSid: string) =>
      request<UpdateCallSidResponse>(`/voice/calls/${messageId}`, {
        method: 'PATCH',
        body: JSON.stringify({ callSid }),
      }),

    // Fetch recording audio as Blob (requires auth)
    fetchRecordingAudio: async (recordingSid: string): Promise<Blob> => {
      const url = `${API_BASE_URL}/voice/recordings/${recordingSid}/audio`
      const headers: Record<string, string> = {}

      if (getAuthToken) {
        const token = await getAuthToken()
        if (token) {
          headers['Authorization'] = `Bearer ${token}`
        }
      }

      const response = await fetch(url, { headers })

      if (!response.ok) {
        throw new ApiError(response.status, 'AUDIO_FETCH_FAILED', 'Failed to fetch recording')
      }

      return response.blob()
    },

    // Lookup caller info for incoming call UI
    lookupCaller: (phone: string) =>
      request<CallerLookupResponse>(`/voice/caller/${encodeURIComponent(phone)}`),

    // Register presence (called when Device.on('registered') fires)
    registerPresence: () =>
      request<PresenceResponse>('/voice/presence/register', {
        method: 'POST',
        retries: 0,
      }),

    // Unregister presence (called when Device.on('unregistered') fires or tab closes)
    unregisterPresence: () =>
      request<PresenceResponse>('/voice/presence/unregister', {
        method: 'POST',
        retries: 0, // Don't retry on tab close
      }),

    // Heartbeat to keep presence alive (called periodically)
    heartbeat: () =>
      request<HeartbeatResponse>('/voice/presence/heartbeat', {
        method: 'POST',
        retries: 0,
      }),
  },

  // Admin - Configuration management
  admin: {
    // Intake Questions
    intakeQuestions: {
      list: (params?: { taxType?: TaxType; section?: string; isActive?: boolean }) =>
        request<{ data: IntakeQuestion[] }>('/admin/intake-questions', { params }),

      get: (id: string) => request<IntakeQuestion>(`/admin/intake-questions/${id}`),

      create: (data: CreateIntakeQuestionInput) =>
        request<IntakeQuestion>('/admin/intake-questions', {
          method: 'POST',
          body: JSON.stringify(data),
        }),

      update: (id: string, data: UpdateIntakeQuestionInput) =>
        request<IntakeQuestion>(`/admin/intake-questions/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),

      delete: (id: string) =>
        request<{ success: boolean }>(`/admin/intake-questions/${id}`, {
          method: 'DELETE',
        }),
    },

    // Checklist Templates
    checklistTemplates: {
      list: (params?: { taxType?: TaxType; category?: string }) =>
        request<{ data: ChecklistTemplate[] }>('/admin/checklist-templates', { params }),

      get: (id: string) => request<ChecklistTemplate>(`/admin/checklist-templates/${id}`),

      create: (data: CreateChecklistTemplateInput) =>
        request<ChecklistTemplate>('/admin/checklist-templates', {
          method: 'POST',
          body: JSON.stringify(data),
        }),

      update: (id: string, data: UpdateChecklistTemplateInput) =>
        request<ChecklistTemplate>(`/admin/checklist-templates/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),

      delete: (id: string) =>
        request<{ success: boolean }>(`/admin/checklist-templates/${id}`, {
          method: 'DELETE',
        }),
    },

    // Doc Type Library
    docTypeLibrary: {
      list: (params?: { category?: string; isActive?: boolean; search?: string }) =>
        request<{ data: DocTypeLibraryItem[] }>('/admin/doc-type-library', { params }),

      get: (id: string) => request<DocTypeLibraryItem>(`/admin/doc-type-library/${id}`),

      create: (data: CreateDocTypeLibraryInput) =>
        request<DocTypeLibraryItem>('/admin/doc-type-library', {
          method: 'POST',
          body: JSON.stringify(data),
        }),

      update: (id: string, data: UpdateDocTypeLibraryInput) =>
        request<DocTypeLibraryItem>(`/admin/doc-type-library/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),

      delete: (id: string) =>
        request<{ success: boolean }>(`/admin/doc-type-library/${id}`, {
          method: 'DELETE',
        }),
    },

    // Message Templates
    messageTemplates: {
      list: (params?: { category?: MessageTemplateCategory; isActive?: boolean }) =>
        request<{ data: MessageTemplate[] }>('/admin/message-templates', { params }),

      get: (id: string) => request<MessageTemplate>(`/admin/message-templates/${id}`),

      create: (data: CreateMessageTemplateInput) =>
        request<MessageTemplate>('/admin/message-templates', {
          method: 'POST',
          body: JSON.stringify(data),
        }),

      update: (id: string, data: UpdateMessageTemplateInput) =>
        request<MessageTemplate>(`/admin/message-templates/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),

      delete: (id: string) =>
        request<{ success: boolean }>(`/admin/message-templates/${id}`, {
          method: 'DELETE',
        }),
    },

    // Utility endpoints
    getSections: () => request<{ data: string[] }>('/admin/sections'),
    getCategories: () => request<{ data: string[] }>('/admin/categories'),
  },

  // TaxEngagement - Multi-year client support
  engagements: {
    // List engagements with filters
    list: (params?: { clientId?: string; taxYear?: number; status?: EngagementStatus; page?: number; limit?: number }) =>
      request<PaginatedResponse<TaxEngagement>>('/engagements', { params }),

    // Get engagement details
    get: (id: string) =>
      request<{ data: TaxEngagementDetail }>(`/engagements/${id}`),

    // Create new engagement (with optional copy from previous)
    create: (data: CreateEngagementInput) =>
      request<{ data: TaxEngagement }>('/engagements', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    // Update engagement profile
    update: (id: string, data: UpdateEngagementInput) =>
      request<{ data: TaxEngagement }>(`/engagements/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    // Preview what would be copied from an engagement
    copyPreview: (id: string) =>
      request<{ data: EngagementCopyPreview }>(`/engagements/${id}/copy-preview`),

    // Delete engagement (only if no tax cases)
    delete: (id: string) =>
      request<{ success: boolean; message: string }>(`/engagements/${id}`, {
        method: 'DELETE',
      }),
  },

  // Client intake questions (public endpoint for forms)
  getIntakeQuestions: (taxTypes: TaxType[]) =>
    request<{ data: IntakeQuestion[] }>('/clients/intake-questions', {
      params: { taxTypes: taxTypes.join(',') },
    }),

  // Schedule C - Staff endpoints for expense form management
  scheduleC: {
    // Get Schedule C data for a case
    get: (caseId: string) =>
      request<ScheduleCResponse>(`/schedule-c/${caseId}`),

    // Send expense form to client with optional custom message
    // retries: 0 to prevent duplicate SMS if server error after SMS sent
    send: (caseId: string, customMessage?: string) =>
      request<ScheduleCSendResponse>(`/schedule-c/${caseId}/send`, {
        method: 'POST',
        body: customMessage ? JSON.stringify({ customMessage }) : undefined,
        retries: 0,
      }),

    // Lock form to prevent client edits
    lock: (caseId: string) =>
      request<ScheduleCLockResponse>(`/schedule-c/${caseId}/lock`, {
        method: 'PATCH',
      }),

    // Unlock a locked form
    unlock: (caseId: string) =>
      request<ScheduleCUnlockResponse>(`/schedule-c/${caseId}/unlock`, {
        method: 'PATCH',
      }),

    // Resend form link (extend TTL)
    // retries: 0 to prevent duplicate SMS if server error after SMS sent
    resend: (caseId: string) =>
      request<ScheduleCResendResponse>(`/schedule-c/${caseId}/resend`, {
        method: 'POST',
        retries: 0,
      }),

    // Reassign Schedule C from current TaxCase to targetCaseId (same group + taxYear).
    reassign: (scheduleCId: string, targetCaseId: string) =>
      request<ScheduleCReassignResponse>(`/schedule-c/by-id/${scheduleCId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ targetCaseId }),
      }),
  },

  // Schedule E - Staff endpoints for rental property form management
  scheduleE: {
    // Get Schedule E data for a case
    get: (caseId: string) =>
      request<ScheduleEResponse>(`/schedule-e/${caseId}`),

    // Send rental form to client with optional custom message
    // retries: 0 to prevent duplicate SMS if server error after SMS sent
    send: (caseId: string, customMessage?: string) =>
      request<ScheduleESendResponse>(`/schedule-e/${caseId}/send`, {
        method: 'POST',
        body: customMessage ? JSON.stringify({ customMessage }) : undefined,
        retries: 0,
      }),

    // Lock form to prevent client edits
    lock: (caseId: string) =>
      request<ScheduleELockResponse>(`/schedule-e/${caseId}/lock`, {
        method: 'PATCH',
      }),

    // Unlock a locked form
    unlock: (caseId: string) =>
      request<ScheduleEUnlockResponse>(`/schedule-e/${caseId}/unlock`, {
        method: 'PATCH',
      }),

    // Resend form link (extend TTL)
    // retries: 0 to prevent duplicate SMS if server error after SMS sent
    resend: (caseId: string) =>
      request<ScheduleEResendResponse>(`/schedule-e/${caseId}/resend`, {
        method: 'POST',
        retries: 0,
      }),
  },

  // Staff
  staff: {
    me: () =>
      request<{
        id: string
        name: string
        email: string
        role: StaffAppRole
        language: Language
        orgRole: string | null
        avatarUrl: string | null
        formSlug: string | null
        autoSendUploadLink: boolean
        defaultUploadLinkTemplateId: UploadLinkTemplateId | null
        useOrgUploadLinkDefaults: boolean
        defaultUploadLinkLanguage: Language | null
      }>('/staff/me'),

    listAssignable: () =>
      request<{ data: StaffAssignableMember[] }>('/staff/assignable'),

    updateLanguage: (language: Language) =>
      request<{ id: string; language: Language }>('/staff/me/language', {
        method: 'PATCH',
        body: JSON.stringify({ language }),
      }),

    updateIntakeLink: (staffId: string, data: StaffIntakeLinkUpdateInput) =>
      request<StaffIntakeLinkMutationResponse>(`/staff/${staffId}/intake-link`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    getSignature: () =>
      request<{ signaturePngKey: string | null; signedUrl: string | null; signatureUpdatedAt: string | null }>('/staff/me/signature'),

    uploadSignature: (signatureBase64: string) =>
      request<{ signaturePngKey: string; signedUrl: string | null }>('/staff/me/signature', {
        method: 'POST',
        body: JSON.stringify({ signatureBase64 }),
      }),

    deleteSignature: () =>
      request<{ success: boolean }>('/staff/me/signature', { method: 'DELETE' }),

    listAgreementFirmSigners: () =>
      request<{ data: AgreementFirmSigner[] }>('/staff/agreement-firm-signers'),

    getNdaReadiness: (params?: { type?: 'NDA' | 'ENGAGEMENT_LETTER' }) =>
      request<{
        ready: boolean
        missing: ('signature' | 'title' | 'orgAddress' | 'orgGoverningLaw' | 'orgContact')[]
      }>('/staff/me/nda-readiness', { params }),
  },

  // Team Management
  team: {
    listMembers: (opts?: { includeArchived?: boolean }) =>
      request<{ data: TeamMember[] }>('/team/members', {
        ...(opts?.includeArchived ? { params: { includeArchived: 'true' } } : {}),
      }),

    getReconciliation: () =>
      request<TeamReconciliationResponse>('/team/reconciliation'),

    invite: (data: { emailAddress: string; role?: AppRole }) =>
      request<{ success: boolean; invitation: { id: string; emailAddress: string; status: string } }>(
        '/team/invite', { method: 'POST', body: JSON.stringify(data) }
      ),

    updateRole: (staffId: string, role: AppRole) =>
      request<{ success: boolean }>(`/team/members/${staffId}/role`, {
        method: 'PATCH', body: JSON.stringify({ role }),
      }),

    updateContractorAgent: (staffId: string, isContractorAgent: boolean) =>
      request<{ success: boolean; staff: { id: string; isContractorAgent: boolean } }>(
        `/team/members/${staffId}/contractor-agent`,
        { method: 'PATCH', body: JSON.stringify({ isContractorAgent }) }
      ),

    deactivate: (staffId: string) =>
      request<{ success: boolean }>(`/team/members/${staffId}`, { method: 'DELETE' }),

    removeAccess: (staffId: string) =>
      request<{ success: boolean }>(`/team/members/${staffId}`, { method: 'DELETE' }),

    listInvitations: () =>
      request<{ data: TeamInvitation[] }>('/team/invitations'),

    revokeInvitation: (invitationId: string) =>
      request<{ success: boolean }>(`/team/invitations/${invitationId}`, { method: 'DELETE' }),

    // Profile endpoints
    getProfile: (staffId: string) =>
      request<ProfileResponse>(`/team/members/${staffId}/profile`),

    updateProfile: (staffId: string, data: UpdateStaffProfileInput) =>
      request<{ success: boolean; staff: StaffProfile }>(`/team/members/${staffId}/profile`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    upsertPaymentInfo: (staffId: string, country: StaffPaymentCountry, data: UpdateStaffPaymentInfoInput) =>
      request<{ success: boolean; paymentInfo: StaffPaymentInfoSummary }>(
        `/team/members/${staffId}/payment-info/${country}`,
        {
          method: 'PUT',
          body: JSON.stringify(data),
        }
      ),

    clearPaymentInfo: (staffId: string, country: StaffPaymentCountry) =>
      request<{ success: boolean; country: StaffPaymentCountry; deleted: boolean }>(
        `/team/members/${staffId}/payment-info/${country}`,
        { method: 'DELETE' }
      ),

    getNotificationSubscriptions: (staffId: string) =>
      request<NotificationSubscriptionsResponse>(`/team/members/${staffId}/notification-subscriptions`),

    updateNotificationSubscriptions: (staffId: string, targetStaffIds: string[], type: 'UPLOAD' | 'CHAT' = 'UPLOAD') =>
      request<{ success: boolean }>(`/team/members/${staffId}/notification-subscriptions`, {
        method: 'PUT',
        body: JSON.stringify({ targetStaffIds, type }),
      }),

    getAvatarPresignedUrl: (staffId: string, data: AvatarPresignedUrlInput) =>
      request<AvatarPresignedUrlResponse>(`/team/members/${staffId}/avatar/presigned-url`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    confirmAvatarUpload: (staffId: string, r2Key: string) =>
      request<{ success: boolean; avatarUrl: string }>(`/team/members/${staffId}/avatar`, {
        method: 'PATCH',
        body: JSON.stringify({ r2Key }),
      }),

    getStaffFiles: (staffId: string, params?: StaffFileListParams) =>
      request<{ data: StaffFileListItem[] }>(`/team/members/${staffId}/files`, { params }),

    getStaffFileUploadUrl: (staffId: string, data: StaffFilePresignedUrlInput) =>
      request<StaffFileUploadUrlResponse>(`/team/members/${staffId}/files/presigned-url`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    confirmStaffFileUpload: (staffId: string, data: StaffFileConfirmUploadInput) =>
      request<{ success: boolean; file: StaffFileListItem }>(`/team/members/${staffId}/files`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    getStaffFileDownloadUrl: (staffId: string, fileId: string) =>
      request<StaffFileDownloadUrlResponse>(`/team/members/${staffId}/files/${fileId}/download-url`),

    downloadStaffFile: (staffId: string, fileId: string) =>
      fetchMediaBlob(`/team/members/${staffId}/files/${fileId}/download`),

    deleteStaffFile: (staffId: string, fileId: string) =>
      request<{ success: boolean; file: StaffFileListItem }>(`/team/members/${staffId}/files/${fileId}`, {
        method: 'DELETE',
      }),

    updateStaffFile: (staffId: string, fileId: string, data: UpdateStaffFileInput) =>
      request<{ success: boolean; file: StaffFileListItem }>(`/team/members/${staffId}/files/${fileId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    updateStaffInvoiceStatus: (staffId: string, fileId: string, data: UpdateStaffInvoiceStatusInput) =>
      request<{ success: boolean; file: StaffFileListItem }>(
        `/team/members/${staffId}/files/${fileId}/invoice-status`,
        {
          method: 'PATCH',
          body: JSON.stringify(data),
        }
      ),

    archive: (staffId: string) =>
      request<{ success: boolean }>(`/team/members/${staffId}/archive`, { method: 'PATCH' }),

    unarchive: (staffId: string) =>
      request<{ success: boolean }>(`/team/members/${staffId}/unarchive`, { method: 'PATCH' }),
  },

  // Organization Settings
  orgSettings: {
    get: () =>
      request<OrgSettings>('/org-settings'),

    update: (data: Partial<OrgSettingsUpdateInput>) =>
      request<OrgSettings>('/org-settings', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    getIntakeLinks: () =>
      request<IntakeLinksResponse>('/org-settings/intake-links'),
  },

  // Upload Links - Portal upload link lifecycle per tax case
  uploadLinks: {
    listForCase: (caseId: string) =>
      request<ListUploadLinksResponse>(`/upload-links/cases/${caseId}`),

    revoke: (id: string) =>
      request<UploadLinkMutationResponse>(`/upload-links/${id}/revoke`, {
        method: 'POST',
      }),

    generate: (caseId: string) =>
      request<UploadLinkMutationResponse>(`/upload-links/cases/${caseId}/generate`, {
        method: 'POST',
      }),
  },

  // Shared Docs - Multi-section document sharing per tax case
  sharedDocs: {
    list: (caseId: string) =>
      request<ListSharedDocsResponse>(`/shared-docs/case/${caseId}`),

    get: (id: string) =>
      request<SectionDetailResponse>(`/shared-docs/${id}`),

    create: async (caseId: string, title: string, file: File): Promise<CreateSectionResponse> => {
      const formData = new FormData()
      formData.append('title', title)
      formData.append('file', file)

      let authHeaders: Record<string, string> = {}
      if (getAuthToken) {
        const token = await getAuthToken()
        if (token) authHeaders = { Authorization: `Bearer ${token}` }
      }

      const response = await fetch(`${API_BASE_URL}/shared-docs/${caseId}`, {
        method: 'POST',
        body: formData,
        headers: authHeaders,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new ApiError(
          response.status,
          (errorData as { error?: string }).error || 'UPLOAD_FAILED',
          (errorData as { message?: string }).message || 'Failed to create section'
        )
      }

      return response.json()
    },

    uploadVersion: async (sectionId: string, file: File): Promise<CreateSectionResponse> => {
      const formData = new FormData()
      formData.append('file', file)

      let authHeaders: Record<string, string> = {}
      if (getAuthToken) {
        const token = await getAuthToken()
        if (token) authHeaders = { Authorization: `Bearer ${token}` }
      }

      const response = await fetch(`${API_BASE_URL}/shared-docs/${sectionId}/version`, {
        method: 'POST',
        body: formData,
        headers: authHeaders,
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new ApiError(
          response.status,
          (errorData as { error?: string }).error || 'UPLOAD_FAILED',
          (errorData as { message?: string }).message || 'Failed to upload version'
        )
      }

      return response.json()
    },

    rename: (sectionId: string, title: string) =>
      request<{ document: ShareableDocumentData }>(`/shared-docs/${sectionId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }),

    remove: (sectionId: string) =>
      request<{ success: boolean }>(`/shared-docs/${sectionId}`, {
        method: 'DELETE',
      }),

    pause: (sectionId: string) =>
      request<{ success: boolean }>(`/shared-docs/${sectionId}/pause`, {
        method: 'POST',
      }),

    resume: (sectionId: string) =>
      request<{ success: boolean; expiresAt: string; magicLink: SharedDocMagicLinkData }>(
        `/shared-docs/${sectionId}/resume`,
        { method: 'POST' }
      ),

    generateLink: (sectionId: string) =>
      request<{ success: boolean; expiresAt: string; magicLink: SharedDocMagicLinkData }>(
        `/shared-docs/${sectionId}/generate-link`,
        { method: 'POST' }
      ),

    extend: (sectionId: string, duration: '7d' | '14d' | '30d' | 'never' = '14d') =>
      request<{ success: boolean; expiresAt: string | null }>(
        `/shared-docs/${sectionId}/extend`,
        {
          method: 'POST',
          body: JSON.stringify({ duration }),
        }
      ),

    getSignedUrl: (sectionId: string) =>
      request<{ url: string; filename: string }>(`/shared-docs/${sectionId}/signed-url`),

    getVersionSignedUrl: (sectionId: string, version: number) =>
      request<{ url: string; filename: string }>(`/shared-docs/${sectionId}/version/${version}/signed-url`),
  },

  // Terms & Conditions
  terms: {
    getStatus: () =>
      request<{
        hasAccepted: boolean
        currentVersion: string
        acceptedVersion?: string
        acceptedAt?: string
      }>('/terms/status'),

    accept: (data: { version: string; pdfBase64: string; language: 'EN' | 'VI' }) =>
      request<{ id: string; version: string; signedAt: string }>('/terms/accept', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    getDownloadUrl: (acceptanceId: string) =>
      request<{ url: string }>(`/terms/download/${acceptanceId}`),

    getAcceptance: (staffId: string) =>
      request<{ id: string; version: string; signedAt: string }>(`/terms/acceptance/${staffId}`),
  },

  // Contractor Agreements
  contractorAgreements: {
    getStatus: () =>
      request<ContractorAgreementStatus>('/contractor-agreements/status'),

    accept: (data: AcceptContractorAgreementInput) =>
      request<ContractorAgreementAcceptance>('/contractor-agreements/accept', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    getDownloadUrl: (acceptanceId: string) =>
      request<{ url: string }>(`/contractor-agreements/download/${acceptanceId}`),

    getAcceptance: (staffId: string) =>
      request<ContractorAgreementAcceptance>(`/contractor-agreements/acceptance/${staffId}`),
  },

  accountExecutiveAgreements: {
    getStatus: () =>
      request<AccountExecutiveAgreementStatus>('/account-executive-agreements/status'),

    accept: (data: AcceptAccountExecutiveAgreementInput) =>
      request<AccountExecutiveAgreementAcceptance>('/account-executive-agreements/accept', {
        method: 'POST',
        body: JSON.stringify(data),
        retries: 0,
      }),

    getDownloadUrl: (acceptanceId: string) =>
      request<{ url: string }>(`/account-executive-agreements/download/${acceptanceId}`),

    getAcceptance: (staffId: string) =>
      request<AccountExecutiveAgreementAcceptance>(
        `/account-executive-agreements/acceptance/${staffId}`,
      ),
  },

  // Leads management (admin-only)
  leads: {
    list: (params?: { page?: number; limit?: number; status?: string; search?: string; tag?: string; includeConverted?: boolean }) =>
      request<LeadListResponse>('/leads', { params }),

    unreadSummary: async () => {
      const response = await request<LeadListResponse>('/leads', { params: { page: 1, limit: 1 } })
      return { totalUnread: response.totalUnreadMessages ?? 0 }
    },

    create: (data: { firstName: string; lastName: string; phone: string; email?: string | null; notes?: string | null }) =>
      request<{ success: boolean; data: Lead }>('/leads/admin', { method: 'POST', body: JSON.stringify(data) }),

    get: (id: string) =>
      request<{ success: boolean; data: Lead }>(`/leads/${id}`),

    update: (id: string, data: { status?: string; notes?: string | null; firstName?: string; lastName?: string; phone?: string; email?: string | null; businessName?: string | null; tags?: string[] }) =>
      request<{ success: boolean; data: Lead }>(`/leads/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

    tags: () =>
      request<{ success: boolean; data: string[] }>('/leads/tags'),

    stats: () =>
      request<{
        success: boolean
        data: {
          total: number
          new: number
          sent: number
          contacted: number
          converted: number
          lost: number
          conversionRate: number
        }
      }>('/leads/stats'),

    convertCheck: (id: string) =>
      request<{ success: boolean; hasDuplicate: boolean; existingClient?: { id: string; firstName: string; lastName: string; phone: string } }>(`/leads/${id}/convert-check`),

    convert: (id: string, data: { managedById?: string; staffIds?: string[]; language: 'VI' | 'EN'; taxYear: number; sendWelcomeSms?: boolean; customMessage?: string; firstName?: string; lastName?: string; email?: string | null }) =>
      request<{ success: boolean; clientId: string; engagementId: string }>(`/leads/${id}/convert`, { method: 'POST', body: JSON.stringify(data) }),

    bulkSms: (data: { leadIds: string[]; message: string; formLinkType: 'org' | 'staff'; staffSlug?: string }) =>
      request<BulkSmsResponse>('/leads/bulk-sms', { method: 'POST', body: JSON.stringify(data) }),

    previewBulkSmsTargets: (data: { status?: string; search?: string; tag?: string; includeConverted?: boolean; limit?: number }) =>
      request<{ success: boolean; data: BulkSmsTargetPreview }>('/leads/bulk-sms/preview-targets', { method: 'POST', body: JSON.stringify(data) }),

    delete: (id: string) =>
      request<{ success: boolean }>(`/leads/${id}`, { method: 'DELETE' }),

    agreements: {
      create: (leadId: string, body: CreateAgreementPayload) =>
        request<{ success: boolean; data: Agreement; url: string }>(`/leads/${leadId}/agreements`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),

      saveDraft: (leadId: string, body: SaveAgreementDraftPayload) =>
        request<{ success: boolean; data: Agreement }>(`/leads/${leadId}/agreements/drafts`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),

      list: (leadId: string, params?: { type?: AgreementType }) =>
        request<{ success: boolean; data: Agreement[] }>(`/leads/${leadId}/agreements`, { params }),

      updateDraft: (
        leadId: string,
        agreementId: string,
        body: UpdateAgreementDraftPayload,
      ) =>
        request<{ success: boolean; data: Agreement }>(
          `/leads/${leadId}/agreements/${agreementId}/draft`,
          { method: 'PATCH', body: JSON.stringify(body), retries: 0 },
        ),

      sendDraft: (
        leadId: string,
        agreementId: string,
        body: SendAgreementDraftPayload,
      ) =>
        request<{ success: boolean; data: Agreement; url: string }>(
          `/leads/${leadId}/agreements/${agreementId}/send`,
          { method: 'POST', body: JSON.stringify(body), retries: 0 },
        ),

      sendPaymentPortal: (leadId: string, agreementId: string) =>
        request<AgreementPaymentPortalSendResult>(
          `/leads/${leadId}/agreements/${agreementId}/send-payment-portal`,
          { method: 'POST', retries: 0 },
        ),

      discardDraft: (leadId: string, agreementId: string, body: DiscardAgreementDraftPayload) =>
        request<{ success: boolean; data: { id: string; status: 'DISCARDED' } }>(
          `/leads/${leadId}/agreements/${agreementId}/draft`,
          { method: 'DELETE', body: JSON.stringify(body), retries: 0 },
        ),

      resend: (leadId: string, agreementId: string) =>
        request<{ success: boolean; data: Agreement; url: string; rotated: boolean }>(`/leads/${leadId}/agreements/${agreementId}/resend`, { method: 'POST' }),

      void: (leadId: string, agreementId: string, body: VoidAgreementPayload) =>
        request<{ success: boolean; data: Agreement }>(
          `/leads/${leadId}/agreements/${agreementId}/void`,
          { method: 'POST', body: JSON.stringify(body), retries: 0 },
        ),

      extend: (leadId: string, agreementId: string, body: { days?: number } = {}) =>
        request<{ success: boolean; data: Agreement }>(
          `/leads/${leadId}/agreements/${agreementId}/extend`,
          { method: 'POST', body: JSON.stringify(body) },
        ),

      updateDeposit: (
        leadId: string,
        agreementId: string,
        data: { depositStatus: NdaDepositStatus; depositNote?: string | null; depositPaidAt?: string | null },
      ) =>
        request<{ success: boolean; data: Agreement }>(`/leads/${leadId}/agreements/${agreementId}/deposit`, { method: 'PATCH', body: JSON.stringify(data) }),

      getPdfUrl: (leadId: string, agreementId: string) =>
        request<{ success: boolean; url: string }>(`/leads/${leadId}/agreements/${agreementId}/pdf`),

      // Default HTML used to seed the Tiptap editor for built-in agreement types.
      getDefaultHtml: (leadId: string, params?: { type?: AgreementTemplateType }) =>
        request<{ success: boolean; data: { contentHtml: string } }>(
          `/leads/${leadId}/agreements/default-html`,
          { params },
        ),

      // Streams `application/pdf` bytes — frontend renders inside an iframe via
      // a blob URL. Bypasses the `request<>` helper because the response isn't
      // JSON; mirrors the auth-header logic from `fetchMediaBlob`.
      previewPdf: async (leadId: string, body: { type?: AgreementType; contentHtml?: string; title?: string } = {}): Promise<Blob> => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        const tokenGetter = getAuthToken
        if (tokenGetter) {
          const token = await tokenGetter()
          if (token) headers.Authorization = `Bearer ${token}`
        }
        const response = await fetch(`${API_BASE_URL}/leads/${leadId}/agreements/preview-pdf`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        })
        if (!response.ok) {
          // Try to surface server JSON error details; fall back to status text.
          let message = `Preview failed (${response.status})`
          try {
            const data = (await response.json()) as { error?: string; message?: string }
            if (data?.message || data?.error) message = data.message || data.error || message
          } catch {
            // Body wasn't JSON — keep generic message
          }
          throw new ApiError(response.status, 'PREVIEW_FAILED', message)
        }
        return response.blob()
      },

      // Multipart upload of a source PDF; returns the key passed to `create`.
      uploadPdf: (leadId: string, file: File): Promise<UploadedPdfResult> =>
        uploadAgreementPdf(`/leads/${leadId}/agreements`, file),
    },

    // Two-way Staff ↔ Lead SMS (polymorphic Message.leadId)
    messages: {
      listConversations: (params?: { page?: number; limit?: number; unreadOnly?: boolean }) =>
        request<LeadConversationsResponse>('/leads/messages/conversations', { params }),

      list: (leadId: string, params?: { page?: number; limit?: number }) =>
        request<LeadMessagesResponse>(`/leads/${leadId}/messages`, { params }),

      listLatest: async (leadId: string, params?: { limit?: number }) => {
        const limit = params?.limit ?? 50
        return request<LeadMessagesResponse>(`/leads/${leadId}/messages`, {
          params: { page: 1, limit, latest: true },
        })
      },

      send: (leadId: string, data: { content: string; channel?: 'SMS' }) =>
        request<LeadMessageSendResponse>(`/leads/${leadId}/messages/send`, {
          method: 'POST',
          body: JSON.stringify({ channel: 'SMS', ...data }),
          retries: 0, // Avoid duplicate SMS on server error
        }),

      getUnread: (leadId: string) =>
        request<{ leadId: string; unreadCount: number }>(`/leads/${leadId}/messages/unread`),

      // Pass `upTo` = the ISO createdAt of the newest message the UI has rendered.
      // Server clamps watermark to min(upTo, now()) so inbound during round-trip
      // is not silently marked read.
      markRead: (leadId: string, data?: { upTo?: string }) =>
        request<{ leadId: string; unreadCount: number; readAt: string }>(`/leads/${leadId}/messages/read`, {
          method: 'POST',
          body: JSON.stringify(data ?? {}),
        }),
    },
  },

  // Campaign management (admin-only)
  campaigns: {
    list: () =>
      request<{ success: boolean; data: Campaign[] }>('/campaigns'),

    create: (data: { name: string; slug: string; tag: string; description?: string; formIntroContent?: string | null } & RegistrationHeaderInput) =>
      request<{ success: boolean; data: Campaign }>('/campaigns', { method: 'POST', body: JSON.stringify(data) }),

    update: (id: string, data: { name?: string; description?: string | null; status?: 'ACTIVE' | 'ARCHIVED'; formIntroContent?: string | null } & RegistrationHeaderInput) =>
      request<{ success: boolean; data: Campaign }>(`/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

    uploadIntroImage: (file: File) => {
      const formData = new FormData()
      formData.append('image', file)
      return request<{ success: boolean; url: string }>('/campaigns/intro-images', {
        method: 'POST',
        body: formData,
        retries: 0,
      })
    },

    delete: (id: string) =>
      request<{ success: boolean }>(`/campaigns/${id}`, { method: 'DELETE' }),
  },

  // Org-level agreement templates (admin-only mutations; reads open to staff).
  // CUSTOM type intentionally excluded from templates — CUSTOM agreements carry
  // per-send unique content and reject `templateId` server-side.
  agreementTemplates: {
    list: (params?: { type?: AgreementTemplateType; includeArchived?: boolean }) =>
      request<{ success: boolean; data: AgreementTemplate[] }>('/agreement-templates', {
        params: {
          ...(params?.type ? { type: params.type } : {}),
          ...(params?.includeArchived ? { includeArchived: 'true' } : {}),
        },
      }),

    get: (id: string) =>
      request<{ success: boolean; data: AgreementTemplate }>(`/agreement-templates/${id}`),

    create: (data: {
      name: string
      type: AgreementTemplateType
      contentHtml: string
      defaultDepositAmount?: string | null
    }) =>
      request<{ success: boolean; data: AgreementTemplate }>('/agreement-templates', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (
      id: string,
      data: { name?: string; contentHtml?: string; defaultDepositAmount?: string | null },
    ) =>
      request<{ success: boolean; data: AgreementTemplate }>(`/agreement-templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    archive: (id: string) =>
      request<{ success: boolean; data: AgreementTemplate }>(`/agreement-templates/${id}/archive`, {
        method: 'POST',
      }),

    unarchive: (id: string) =>
      request<{ success: boolean; data: AgreementTemplate }>(`/agreement-templates/${id}/unarchive`, {
        method: 'POST',
      }),
  },
}

// Type definitions
export type TaxCaseStatus =
  | 'INTAKE'
  | 'WAITING_DOCS'
  | 'IN_PROGRESS'
  | 'READY_FOR_ENTRY'
  | 'ENTRY_COMPLETE'
  | 'REVIEW'
  | 'FILED'

export type TaxType = 'FORM_1040' | 'FORM_1120S' | 'FORM_1065'

export type Language = 'VI' | 'EN'
export type ReplyMode = 'DIRECT' | 'EN_TO_VI'

export type LeadStatus = 'NEW' | 'SENT' | 'CONTACTED' | 'CONVERTED' | 'LOST'

export interface SmsSendLog {
  id: string
  message?: string
  status: string
  error?: string | null
  sentAt: string
}

export interface LatestLeadSms {
  status: 'SENT' | 'DELIVERED' | 'UNDELIVERED' | 'FAILED'
  error: string | null
  sentAt: string
}

export interface Lead {
  id: string
  firstName: string
  lastName: string
  phone: string
  email: string | null
  businessName: string | null
  status: LeadStatus
  campaignTag: string | null
  campaignName?: string | null
  tags: string[]
  notes: string | null
  smsConsentAccepted?: boolean
  smsConsentAcceptedAt?: string | null
  smsConsentText?: string | null
  convertedToId: string | null
  convertedAt: string | null
  createdAt: string
  updatedAt: string
  smsSendLogs?: SmsSendLog[]
  latestSms?: LatestLeadSms | null
  unreadMessageCount?: number
  latestInboundMessage?: {
    id: string
    content: string
    attachmentCount: number
    createdAt: string
  } | null
}

export interface LeadListResponse {
  success: boolean
  data: Lead[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
  selectableTotal: number
  bulkSmsMaxRecipients: number
  totalUnreadMessages: number
}

export interface BulkSmsTargetPreview {
  total: number
  selectableTotal: number
  returnedIds: string[]
  limit: number
  truncated: boolean
}

export interface BulkSmsResult {
  leadId: string
  name: string
  status: 'sent' | 'failed'
  error?: string
}

export interface BulkSmsResponse {
  success: boolean
  sent: number
  failed: number
  limit: number
  results: BulkSmsResult[]
  errors?: string[]
}

export type NdaStatus = 'DRAFT' | 'SENT' | 'SIGNED' | 'EXPIRED' | 'VOIDED'
export type NdaDepositStatus = 'PENDING' | 'PAID' | 'REFUNDED' | 'FORFEITED'

/** Aliases retained: NDA was renamed to Agreement (multi-type). */
export type AgreementStatus = NdaStatus
export type DepositStatus = NdaDepositStatus

export type AgreementType = 'NDA' | 'ENGAGEMENT_LETTER' | 'SERVICE_AGREEMENT' | 'CONSENT_7216' | 'CUSTOM'
export type AgreementSource = 'MANUAL' | 'CALCULATOR'
export type AgreementPaymentPortalMode = 'NONE' | 'AUTO_SEND' | 'STAFF_REVIEW'
export type AgreementPaymentPortalSendMode = Exclude<AgreementPaymentPortalMode, 'NONE'>
/** Templates exclude built-in consent and CUSTOM (per-send unique content; rejects templateId). */
export type AgreementTemplateType = Exclude<AgreementType, 'CONSENT_7216' | 'CUSTOM'>

export interface AgreementStaffSummary {
  id: string
  name: string
  email: string
}

export interface AgreementPaymentQuoteSummary {
  id: string
  status: string
  payUrl?: string | null
  sentAt: string | null
  monthlyTotalCents: number
  setupTotalCents: number
}

export interface Agreement {
  id: string
  type: AgreementType
  title: string
  internalNote: string | null
  source: AgreementSource
  sourceSnapshot: Record<string, unknown> | null
  paymentQuoteId: string | null
  paymentPortalMode: AgreementPaymentPortalMode
  paymentQuote?: AgreementPaymentQuoteSummary | null
  // Null after the originating Lead is deleted; clientId still pins the agreement to its Client.
  leadId: string | null
  clientId: string | null
  organizationId: string
  templateId: string | null
  templateVersion: string
  customContentHtml: string | null
  status: AgreementStatus
  /** Null when no deposit was attached at send time (non-NDA flows). */
  depositStatus: DepositStatus | null
  depositAmount: string | null
  depositPaidAt: string | null
  depositResolvedAt: string | null
  depositNote: string | null
  token?: string
  expiresAt: string | null
  /** Validity window in days, persisted on the row so resend + extend reuse it. */
  expiryDays: number
  isActive: boolean
  lastUsedAt: string | null
  usageCount: number
  signedAt: string | null
  signerName: string | null
  signerEmail: string | null
  signedPdfKey: string | null
  consentTaxpayerName: string | null
  consentBusinessName: string | null
  consentTinLastFour: string | null
  createdByUserId: string
  lastEditedByUserId: string | null
  sentByUserId: string | null
  voidedAt: string | null
  voidedByUserId: string | null
  voidedBy?: AgreementStaffSummary | null
  voidReason: string | null
  createdBy?: AgreementStaffSummary
  lastEditedBy?: AgreementStaffSummary | null
  sentBy?: AgreementStaffSummary | null
  createdAt: string
  updatedAt: string
  /** Present only on explicit link-returning actions such as create/resend. */
  url?: string
}

/** Legacy alias — use `Agreement`. Some shared components still receive
 * NDA-typed rows where `depositStatus` is non-null in practice. */
export type NdaAgreement = Agreement & { depositStatus: DepositStatus }

// Client payments (deposit collected after agreement signing, etc.)
export type PaymentType = 'DEPOSIT' | 'BALANCE' | 'OTHER' | 'RECURRING'
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' | 'CANCELED'
export type ReceiptStatus = 'available' | 'pending' | 'not_applicable'
export type ClientQuotePaymentState =
  | 'sent'
  | 'processing_bank_payment'
  | 'payment_failed_retryable'
  | 'paid'
  | 'duplicate_paid_review'
  | 'subscription_canceled_after_payment'
  | 'canceled_before_payment'

export interface ClientPayment {
  id: string
  type: PaymentType
  status: PaymentStatus
  /** Decimal serialized as string, e.g. "500.00" */
  amount: string
  currency: string
  description: string | null
  paidAt: string | null
  createdAt: string
  agreement: { id: string; title: string } | null
  /** Public portal pay page URL for this payment's payToken */
  payUrl: string
  /** Staff-only Stripe support ids and receipt artifacts. */
  stripeCustomerId: string | null
  stripeInvoiceId: string | null
  stripeChargeId: string | null
  receiptUrl: string | null
  invoicePdfUrl: string | null
  hostedInvoiceUrl: string | null
  receiptNumber: string | null
  paymentMethodLabel: string | null
  receiptSyncedAt: string | null
  receiptStatus: ReceiptStatus
}

export interface ClientQuotePayment {
  id: string
  source: string
  rawStatus: string
  state: ClientQuotePaymentState
  amount: string
  recurringAmount: string
  currency: 'usd'
  billingInterval: string | null
  sentAt: string | null
  createdAt: string
  lastStripeEventAt: string | null
  paidAt: string | null
  agreement: { id: string; title: string } | null
  payUrl: string | null
  mayStartCheckout: boolean
  latestStripeSessionId: string | null
  latestStripePaymentIntentId: string | null
  latestStripeInvoiceId: string | null
  staleProcessing: boolean
}

export interface ClientPaymentsMonitoring {
  bankProcessingCount: number
  staleBankProcessingCount: number
  duplicateReviewCount: number
  paymentFailedCount: number
  subscriptionCanceledAfterPaymentCount: number
}

export interface ClientPaymentsResponse {
  success: boolean
  data: ClientPayment[]
  pastDue?: boolean
  quotePayments?: ClientQuotePayment[]
  monitoring?: ClientPaymentsMonitoring
}

/** Org staff eligible to counter-sign agreements (active, titled, signature on file). */
export interface AgreementFirmSigner {
  id: string
  name: string
  title: string
}

export interface CreateAgreementPayload {
  type?: AgreementType
  title?: string
  contentHtml?: string
  templateId?: string
  /** R2 key from `uploadPdf`. When set, the agreement body is the uploaded PDF. */
  uploadedPdfKey?: string
  /** Pass `null` to explicitly skip deposit; positive decimal string otherwise. */
  depositAmount?: string | null
  /** Staff-only context, never shown to recipient. Omit/blank → skipped. */
  internalNote?: string
  /** Link validity in days. Server clamps to [1, 90]. Default 30 when omitted. */
  expiryDays?: number
  /** Staff who counter-signs for the firm. Send/create only; draft saves reject it. */
  firmSignerStaffId?: string
}

export interface CalculatorAgreementQuotePayload {
  pricingInput: PricingCalculatorInput
  paymentPortalMode?: AgreementPaymentPortalSendMode
  customerEmail?: string
  customerName?: string
  businessName?: string
}

export interface SaveAgreementDraftPayload extends CreateAgreementPayload {
  source?: AgreementSource
  sourceSnapshot?: Record<string, unknown>
  calculatorQuote?: CalculatorAgreementQuotePayload
  expectedUpdatedAt?: string
}

export interface UpdateAgreementDraftPayload extends SaveAgreementDraftPayload {
  expectedUpdatedAt: string
}

export interface SendAgreementDraftPayload extends CreateAgreementPayload {
  expectedUpdatedAt: string
  paymentPortalMode?: AgreementPaymentPortalSendMode
}

export interface AgreementPaymentPortalSendResult {
  quoteId: string
  payUrl: string
  smsSent: boolean
  smsSkippedReason?: SendQuoteResponse['smsSkippedReason'] | 'already_sent'
}

export interface DiscardAgreementDraftPayload {
  expectedUpdatedAt: string
}

export interface VoidAgreementPayload {
  reason: string
}

export interface AgreementTemplate {
  id: string
  type: AgreementTemplateType
  name: string
  contentHtml: string
  defaultDepositAmount: string | null
  isArchived: boolean
  organizationId: string
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

export type CampaignStatus = 'ACTIVE' | 'ARCHIVED'
export type RegistrationHeaderMode = 'DEFAULT' | 'CUSTOM' | 'HIDDEN'

export interface RegistrationHeaderInput {
  formHeaderMode?: RegistrationHeaderMode
  formTitle?: string | null
  formSubtitle?: string | null
}

export interface OrgRegistrationHeaderInput {
  registrationHeaderMode?: RegistrationHeaderMode
  registrationTitle?: string | null
  registrationSubtitle?: string | null
}

export interface Campaign {
  id: string
  name: string
  slug: string
  tag: string
  status: CampaignStatus
  description: string | null
  formHeaderMode: RegistrationHeaderMode
  formTitle: string | null
  formSubtitle: string | null
  formIntroContent: string | null
  createdById: string
  createdBy: { name: string }
  createdAt: string
  updatedAt: string
  _count: { leads: number }
}

export type ActionType =
  | 'VERIFY_DOCS'
  | 'AI_FAILED'
  | 'BLURRY_DETECTED'
  | 'READY_FOR_ENTRY'
  | 'REMINDER_DUE'
  | 'CLIENT_REPLIED'
  | 'LEAD_REPLIED'

export type ActionPriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW'

export type ChecklistItemStatus = 'MISSING' | 'HAS_RAW' | 'HAS_DIGITAL' | 'VERIFIED' | 'NOT_REQUIRED'

// Phase 02: Field verification status
export type FieldVerificationStatus = 'verified' | 'edited' | 'unreadable'

// OCR trigger response
export interface OcrTriggerResponse {
  digitalDoc: DigitalDoc
  ocrResult?: {
    success: boolean
    confidence: number
    isValid: boolean
    fieldLabels: Record<string, string>
    processingTimeMs?: number
  }
  aiConfigured?: boolean
  message: string
}

// Client types
export type BusinessType = 'SOLE_PROPRIETORSHIP' | 'LLC' | 'SMLLC' | 'PARTNERSHIP' | 'S_CORP' | 'C_CORP'

export type ClientType = 'INDIVIDUAL' | 'BUSINESS'

export interface Client {
  id: string
  firstName: string
  lastName: string | null
  name: string  // Computed: firstName + lastName (backward compat)
  phone: string
  email: string | null
  language: Language
  source?: 'MANUAL' | 'FORM' | 'GENERIC_FORM' | 'STAFF_FORM' | 'CONVERTED'
  tags: string[]
  clientType: ClientType
  clientGroupId?: string | null
  clientGroup?: ClientGroup & { clients: ClientPreview[] }
  businessType?: BusinessType
  einMasked?: string | null
  businessAddress?: string
  businessCity?: string
  businessState?: string
  businessZip?: string
  createdAt: string
  updatedAt: string
  taxCases?: { status: TaxCaseStatus; taxYear: number }[]
}

export interface ClientGroup {
  id: string
  name: string
  organizationId: string
  clients: ClientPreview[]
  _count?: { clients: number }
  createdAt: string
  updatedAt: string
}

export interface ClientPreview {
  id: string
  name: string
  clientType: ClientType
  phone: string
  email?: string | null
  businessType?: BusinessType | null
  einMasked?: string | null
  latestCaseId?: string | null
  latestCaseTaxYear?: number | null
  documentCount?: number
  taxCases?: { id: string; taxYear: number; portalUrl?: string | null }[]
  portalUrl?: string | null
  scheduleCExpense?: ScheduleCExpenseSummary | null
}

export interface ScheduleCExpenseSummary {
  id: string
  status: ScheduleCStatus
  updatedAt: string
}

export interface Contractor {
  id: string
  firstName: string
  lastName: string
  ssnLast4: string
  address: string
  city: string
  state: string
  zip: string
  email?: string | null
  phone?: string | null
  createdAt: string
  updatedAt: string
  formId?: string | null
  formStatus?: string | null
  hasCopyA?: boolean
  hasCopyB?: boolean
}

export interface CreateContractorInput {
  firstName: string
  lastName: string
  ssn: string
  address: string
  city: string
  state: string
  zip: string
  email?: string
  phone?: string
}

export interface UpdateContractorInput {
  firstName?: string
  lastName?: string
  ssn?: string
  address?: string
  city?: string
  state?: string
  zip?: string
  email?: string | null
  phone?: string | null
}

export interface ParsedContractor {
  rowIndex: number
  taxYear: number
  businessName: string
  firstName: string
  lastName: string
  rawAddress: string
  address: string
  city: string
  state: string
  zip: string
  ssn: string
  ssnMasked: string
  amountPaid: number
  email?: string
  parseWarnings: string[]
}

export interface ParseResult {
  contractors: ParsedContractor[]
  taxYear: number
  businessName: string
  errors: string[]
}

export interface IntakeToken {
  token: string
  taxYear: number
  createdAt: string
}

export interface BulkSaveContractorsInput {
  contractors: {
    firstName: string
    lastName: string
    ssn: string
    address: string
    city: string
    state: string
    zip: string
    email?: string
    amountPaid: number
  }[]
  taxYear: number
}

// 1099-NEC Form Status Counts
export interface Form1099StatusCounts {
  draft: number
  validated: number
  imported: number
  pdfReady: number
  submitted: number
  accepted: number
  rejected: number
  total: number
}

// Filing submission types
export type FilingStatusType = 'PENDING' | 'SUBMITTED' | 'PROCESSING' | 'ACCEPTED' | 'PARTIALLY_ACCEPTED' | 'REJECTED'

export interface TransmitResponse {
  success: boolean
  batchId: string
  transmittedCount: number
  recipientPdfCount?: number
  recipientErrors?: string[]
}

export interface FilingBatch {
  id: string
  clientId: string
  taxYear: number
  status: FilingStatusType
  taxbanditsSubmissionId: string | null
  submittedAt: string | null
  acceptedAt: string | null
  rejectedAt: string | null
  rejectionReason: string | null
  totalForms: number
  acceptedForms: number
  rejectedForms: number
  tinCheckEnabled: boolean
  uspsEnabled: boolean
  eDeliveryEnabled: boolean
  createdAt: string
  updatedAt: string
  _count?: { forms: number }
}

export interface FilingBatchDetail extends FilingBatch {
  forms: Array<{
    id: string
    status: string
    efileStatus: string | null
    taxYear: number
    amountBox1: string
    validationErrors: string[]
    contractor: {
      id: string
      firstName: string
      lastName: string
    }
  }>
}


// Action counts for client list view
export interface ActionCounts {
  /** ChecklistItem.status = MISSING */
  missingDocs: number
  /** DigitalDoc.status = EXTRACTED (needs verification) */
  toVerify: number
  /** DigitalDoc.status = VERIFIED && entryCompleted = false */
  toEnter: number
  /** Days since lastActivityAt (null if < threshold) */
  staleDays: number | null
  /** Has unread messages */
  hasNewActivity: boolean
}

// Upload counts for client list view (per-CPA tracking)
export interface ClientUploads {
  newCount: number
  totalCount: number
  latestAt: string | null
}

export interface StaffManagerSummary {
  id: string
  name: string
  avatarUrl?: string | null
  isActive?: boolean
}

export interface StaffAssignableMember extends StaffManagerSummary {
  formSlug: string | null
}

// Client with computed status and action counts for list view
export interface ClientWithActions {
  id: string
  firstName: string
  lastName: string | null
  name: string  // Computed: firstName + lastName (backward compat)
  phone: string
  email: string | null
  language: 'VI' | 'EN'
  source: 'MANUAL' | 'FORM' | 'GENERIC_FORM' | 'STAFF_FORM' | 'CONVERTED' | 'INCOMING_SMS' | 'INCOMING_CALL'
  tags: string[]
  clientType: ClientType
  clientGroupId?: string | null
  businessType?: BusinessType | null
  hasUploadLink: boolean
  createdAt: string
  updatedAt: string
  computedStatus: TaxCaseStatus | null
  actionCounts: ActionCounts | null
  /** Staff managing this client */
  managedBy?: StaffManagerSummary | null
  /** Complete manager list */
  managedByStaff?: StaffManagerSummary[]
  /** Staff who created this client */
  createdBy?: { id: string; name: string } | null
  /** Upload counts per CPA (new uploads they haven't viewed) */
  uploads?: ClientUploads
  latestCase: {
    id: string
    taxYear: number
    taxTypes: string[]
    isInReview: boolean
    isFiled: boolean
    lastActivityAt: string
  } | null
}

export interface ClientProfile {
  id: string
  filingStatus: string | null
  hasW2: boolean
  hasBankAccount: boolean
  hasInvestments: boolean
  hasKidsUnder17: boolean
  numKidsUnder17: number
  paysDaycare: boolean
  hasKids17to24: boolean
  hasSelfEmployment: boolean
  hasRentalProperty: boolean
  businessName: string | null
  ein: string | null
  hasEmployees: boolean
  hasContractors: boolean
  has1099K: boolean
  // Full intake answers JSON from dynamic intake form
  // Supports: booleans, numbers, strings, arrays (dependents), and nested objects
  intakeAnswers?: Record<string, unknown>
}

export interface ClientDetail extends Client {
  profile: ClientProfile | null
  taxCases: TaxCaseSummary[]
  portalUrl: string | null
  smsEnabled: boolean
  notes: string | null
  avatarUrl: string | null
  managedBy?: StaffManagerSummary | null
  managedByStaff?: StaffManagerSummary[]
  createdBy?: { id: string; name: string } | null
  updatedBy?: { id: string; name: string } | null
  /** Source leads that converted INTO this client (newest first). */
  convertedLeads?: { id: string }[]
}

export interface ClientStats {
  totalFiles: number
  taxYears: number[]
  verifiedPercent: number
  lastMessageAt: string | null
}

export type ClientPaidServiceSource = 'CALCULATOR_AGREEMENT' | 'CUSTOM_LINK'
export type ClientPaidServiceCategory = 'RECURRING' | 'ONE_TIME'
export type ClientPaidServiceCadence = 'MONTH' | 'YEAR' | 'ONE_TIME'
export type ClientPaidServiceStatus = 'PAID' | 'ACTIVE' | 'PAST_DUE' | 'ENDED' | 'REFUNDED'

export interface ClientPaidServiceItem {
  id: string
  label: string
  description: string | null
  category: ClientPaidServiceCategory
  cadence: ClientPaidServiceCadence
  status: ClientPaidServiceStatus
}

export interface ClientPaidServiceGroup {
  id: string
  source: ClientPaidServiceSource
  paidAt: string
  agreement: {
    id: string
    title: string
    signedAt: string | null
  } | null
  items: ClientPaidServiceItem[]
}

export interface ClientPaidServicesResponse {
  success: true
  data: ClientPaidServiceGroup[]
  meta: {
    isTruncated: boolean
    limit: number
  }
}

export interface ClientActivity {
  type: 'upload' | 'message' | 'case_updated'
  id: string
  timestamp: string
  description: string
  count?: number // For batched uploads
  channel?: string
  callStatus?: string | null
  recordingDuration?: number | null
  direction?: string
}

export type ActivityCategory =
  | 'CLIENT'
  | 'CASE'
  | 'DOCUMENT'
  | 'MESSAGE'
  | 'PROFILE'
  | 'SETTINGS'
  | 'TEAM'
  | 'LEAD'
  | 'UPLOAD_LINK'
  | 'TIP_LOG'
  | 'AUTH'
  | 'SYSTEM'

export type ActivityRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export interface ActivityQueryParams {
  limit?: number
  cursor?: string
  category?: ActivityCategory
  actorStaffId?: string
  riskLevel?: ActivityRiskLevel
}

export interface ActivityTimelineItem {
  id: string
  createdAt: string
  category: ActivityCategory
  action: string
  riskLevel: ActivityRiskLevel
  summary: string
  actor: {
    type: 'STAFF' | 'CLIENT_PORTAL' | 'SYSTEM'
    staffId: string | null
    name: string | null
    avatarUrl: string | null
  }
  target: {
    type:
      | 'CLIENT'
      | 'CASE'
      | 'RAW_IMAGE'
      | 'MAGIC_LINK'
      | 'MESSAGE'
      | 'CONVERSATION'
      | 'STAFF'
      | 'ORGANIZATION'
      | 'LEAD'
      | 'TEMPLATE'
      | 'CHECKLIST_ITEM'
      | 'UNKNOWN'
    id: string | null
    label: string | null
  }
  clientId: string | null
  caseId: string | null
  route: string | null
  method: string | null
}

export interface ActivityTimelineResponse {
  data: ActivityTimelineItem[]
  nextCursor: string | null
}

export interface TaxCaseSummary {
  id: string
  taxYear: number
  taxTypes: TaxType[]
  status: TaxCaseStatus
  createdAt: string
  updatedAt: string
  /** Manual flag: case sent for review */
  isInReview?: boolean
  /** Manual flag: case has been filed */
  isFiled?: boolean
  /** Date/time the return was marked filed */
  filedAt?: string | null
  identityRetentionSummary?: IdentityRetentionSummary
  /** Portal URL specific to this tax case/year */
  portalUrl?: string | null
  _count: {
    rawImages: number
    digitalDocs: number
    checklistItems: number
  }
}

// Tax Case types
export interface TaxCase {
  id: string
  clientId: string
  taxYear: number
  taxTypes: TaxType[]
  status: TaxCaseStatus
  filedAt?: string | null
  createdAt: string
  updatedAt: string
  /** Manual flag: case sent for review */
  isInReview?: boolean
  /** Manual flag: case has been filed */
  isFiled?: boolean
  client?: { id: string; name: string; phone: string }
  _count?: {
    rawImages: number
    digitalDocs: number
    checklistItems: number
  }
}

export interface TaxCaseDetail extends TaxCase {
  client: Client
  checklistItems: ChecklistItem[]
  rawImages: RawImage[]
  digitalDocs: DigitalDoc[]
  stats: {
    totalChecklist: number
    completedChecklist: number
    pendingVerification: number
    blurryCount: number
  }
}

export interface CaseFiledActionResponse {
  success: boolean
  caseId: string
  status: TaxCaseStatus
  isFiled: boolean
  filedAt: string | null
  scheduledIdentityDocs: number
}

export interface CaseReopenActionResponse {
  success: boolean
  caseId: string
  status: TaxCaseStatus
  isFiled: boolean
  filedAt: string | null
  clearedIdentityDocs: number
}

export type IdentityRetentionExtensionDays = 30 | 60 | 90

export interface IdentityRetentionSummary {
  scheduledIdentityDocs: number
  nextIdentityDeletionAt: string | null
  latestIdentityDeletionAt: string | null
}

export interface IdentityRetentionExtensionResponse {
  success: boolean
  caseId: string
  days: IdentityRetentionExtensionDays
  scheduledIdentityDocs: number
  extendedIdentityDocs: number
  extendedUntil: string
  nextIdentityDeletionAt: string | null
  latestIdentityDeletionAt: string | null
}

// Checklist types
export interface ChecklistTemplate {
  id: string
  docType: string
  labelVi: string
  labelEn: string
  sortOrder: number
}

export interface ChecklistItem {
  id: string
  caseId: string
  templateId: string
  status: ChecklistItemStatus
  expectedCount: number
  receivedCount: number
  notes: string | null
  template: ChecklistTemplate
  rawImages?: RawImage[]
  digitalDocs?: DigitalDoc[]
  // Staff override fields
  isManuallyAdded: boolean
  addedById: string | null
  addedBy?: { id: string; name: string } | null
  addedReason: string | null
  skippedAt: string | null
  skippedById: string | null
  skippedBy?: { id: string; name: string } | null
  skippedReason: string | null
}

export interface ChecklistResponse {
  items: ChecklistItem[]
  summary: {
    missing: number
    hasRaw: number
    hasDigital: number
    verified: number
    total: number
  }
}

// Document category enum (matches DocCategory in Prisma schema)
export type DocCategory = 'IDENTITY' | 'INCOME' | 'TAX_RETURNS' | 'EXPENSE' | 'ASSET' | 'EDUCATION' | 'HEALTHCARE' | 'BANK_CARD_STATEMENTS' | 'OTHER'

// Image & Document types
export interface RawImage {
  id: string
  caseId: string
  filename: string
  r2Key: string
  status: string
  classifiedType: string | null
  category: DocCategory | null
  displayName: string | null
  aiConfidence: number | null
  imageGroupId: string | null
  createdAt: string
  updatedAt: string
  checklistItem?: { template: ChecklistTemplate } | null
  imageGroup?: ImageGroup | null
  // Upload source tracking (PORTAL, SMS, SYSTEM, CALL)
  uploadedVia?: string
  // Phase 01: Re-upload request tracking
  reuploadRequested?: boolean
  reuploadRequestedAt?: string | null
  reuploadReason?: string | null
  reuploadFields?: string[] | null
  // Phase 04: Per-CPA document view tracking
  isNew?: boolean
  // Viewer display settings (persisted rotation)
  rotation?: number
  // Duplicate detection: ID of original image this duplicates
  duplicateOfId?: string | null
  // Resolved duplicate-of reference (from API join)
  duplicateOf?: { id: string; displayName: string | null; filename: string } | null
  // Multi-page document grouping (Phase 04)
  documentGroupId?: string | null
  pageNumber?: number | null
  totalPages?: number | null
  groupConfidence?: number | null
  // Entity routing fields
  entityConfidence?: number | null
  routedFromCaseId?: string | null
  // Identity document retention metadata
  retentionPolicy?: string | null
  retentionDeleteAt?: string | null
  retentionDeletedAt?: string | null
  storageDeletedAt?: string | null
  isStorageDeleted?: boolean
}

// Image group for duplicate detection
export interface ImageGroup {
  id: string
  caseId: string
  docType: string
  bestImageId: string | null
  images: { id: string; filename: string }[]
  createdAt: string
  updatedAt: string
}

export interface DigitalDoc {
  id: string
  caseId: string
  rawImageId: string
  docType: string
  status: string
  extractedData: Record<string, unknown>
  aiConfidence?: number | null
  createdAt: string
  updatedAt: string
  rawImage?: { id: string; filename: string; r2Key: string; displayName?: string | null; rotation?: number }
  // Phase 02: Field-level verification & entry tracking
  fieldVerifications?: Record<string, FieldVerificationStatus>
  copiedFields?: Record<string, boolean>
  entryCompleted?: boolean
  entryCompletedAt?: string
}

export interface ImagesResponse {
  images: RawImage[]
}

export interface EntityInfo {
  clientId: string
  name: string
  type: ClientType
  caseId: string
  imageCount: number
}

export interface GroupImagesResponse {
  images: (RawImage & { entityClientId: string; entityName: string; entityType: ClientType })[]
  entities: EntityInfo[]
}

export interface DocsResponse {
  docs: DigitalDoc[]
}

export interface SignedUrlResponse {
  id: string
  filename: string
  url: string
  expiresIn: number
}

// Action types
export interface Action {
  id: string
  caseId: string | null
  leadId?: string | null
  type: ActionType
  priority: ActionPriority
  title: string
  description: string | null
  isCompleted: boolean
  assignedToId: string | null
  createdAt: string
  metadata?: Record<string, unknown> | null // JSON field for action-specific data
  taxCase?: {
    id: string
    client: { id: string; name: string }
  } | null
  lead?: {
    id: string
    firstName: string
    lastName: string
    businessName: string | null
    status: LeadStatus
  } | null
}

// Actions grouped by priority (API response)
export interface ActionsGroupedResponse {
  urgent: Action[]
  high: Action[]
  normal: Action[]
  low: Action[]
  stats: {
    total: number
    urgent: number
    high: number
    normal: number
    low: number
  }
}

// Message types
export interface Message {
  id: string
  // Polymorphic owner: exactly one of conversationId / leadId is non-null
  conversationId?: string | null
  leadId?: string | null
  channel: 'SMS' | 'PORTAL' | 'SYSTEM' | 'CALL'
  direction: 'INBOUND' | 'OUTBOUND'
  content: string
  contentLanguage?: Language | null
  staffAuthoredContent?: string | null
  staffAuthoredLanguage?: Language | null
  translationEdited?: boolean
  reactions?: MessageReaction[]
  attachmentUrls?: string[]
  createdAt: string
  // SMS delivery status from Twilio (queued, sent, delivered, undelivered, failed)
  // For errors: "failed:21612:Landline number" or "undelivered:30006:..."
  twilioStatus?: string | null
  // Staff who sent this message (null for inbound/system)
  sentBy?: {
    id: string
    name: string
    avatarUrl: string | null
  } | null
  // Call-specific fields (only for CALL channel)
  callSid?: string
  recordingUrl?: string
  recordingDuration?: number
  callStatus?: string
}

// Input types
export interface CreateClientInput {
  firstName: string
  lastName?: string
  phone: string
  email?: string
  language?: Language
  clientType?: ClientType
  // Business-specific fields (only for BUSINESS clientType)
  businessType?: BusinessType
  ein?: string
  businessAddress?: string
  businessCity?: string
  businessState?: string
  businessZip?: string
  profile: {
    taxYear: number
    taxTypes?: TaxType[] // Optional - defaults to ['FORM_1040'] on backend
    filingStatus?: string
    // Legacy fields for backward compatibility
    hasW2?: boolean
    hasBankAccount?: boolean
    hasInvestments?: boolean
    hasKidsUnder17?: boolean
    numKidsUnder17?: number
    paysDaycare?: boolean
    hasKids17to24?: boolean
    hasSelfEmployment?: boolean
    hasRentalProperty?: boolean
    businessName?: string
    ein?: string
    hasEmployees?: boolean
    hasContractors?: boolean
    has1099K?: boolean
    // Full intake answers JSON (supports arrays/objects for dependents, etc.)
    intakeAnswers?: Record<string, unknown>
  }
  // Custom welcome SMS message with placeholders: {{client_name}}, {{tax_year}}, {{portal_link}}
  customMessage?: string
}

export interface CreateClientResponse {
  client: Client
  taxCase: { id: string; taxYear: number; status: TaxCaseStatus }
  magicLink: string
}

// Combo: create individual + business(es) + group in one call
export interface CreateWithBusinessInput {
  individual: {
    firstName: string
    lastName?: string
    phone: string
    email?: string
    language?: Language
    profile: { taxYear: number; taxTypes?: TaxType[] }
  }
  businesses: Array<{
    firstName: string
    phone: string
    email?: string
    language?: Language
    businessType: BusinessType
    ein?: string
    businessAddress?: string
    businessCity?: string
    businessState?: string
    businessZip?: string
    profile: { taxYear: number; taxTypes?: TaxType[] }
  }>
  groupName?: string
  customMessage?: string
}

export interface CreateWithBusinessResponse {
  success: boolean
  data: {
    individual: { id: string; name: string; clientType: ClientType }
    businesses: Array<{ id: string; name: string; clientType: ClientType }>
    group: { id: string; name: string }
    magicLink: string
    smsStatus: { sent: boolean; error?: string }
  }
}

// Link a new business to an existing individual client
export interface LinkBusinessInput {
  firstName: string
  phone: string
  email?: string
  language?: Language
  businessType: BusinessType
  ein?: string
  businessAddress?: string
  businessCity?: string
  businessState?: string
  businessZip?: string
  taxYear: number
  taxTypes?: TaxType[]
}

export interface LinkBusinessResponse {
  success: boolean
  data: {
    business: {
      id: string
      name: string
      clientType: ClientType
      businessType: BusinessType | null
      taxCases: { id: string; taxYear: number }[]
    }
    group: { id: string; name: string }
  }
}

export interface UpdateClientInput {
  firstName?: string
  lastName?: string | null
  phone?: string
  email?: string | null
  language?: Language
  tags?: string[]
}

// Update client profile (intakeAnswers + filingStatus)
export interface UpdateProfileInput {
  filingStatus?: string
  intakeAnswers?: Record<string, unknown>
}

// Response from profile update (includes checklist refresh status)
export interface UpdateProfileResponse {
  profile: ClientProfile
  checklistRefreshed: boolean
  cascadeCleanup: {
    triggeredBy: string[]
  }
}

export interface CreateCaseInput {
  clientId: string
  taxYear: number
  taxTypes: TaxType[]
}

export interface UpdateCaseInput {
  status?: TaxCaseStatus
}

export interface SendMessageInput {
  caseId: string
  content: string
  channel?: 'SMS' | 'PORTAL'
  translation?: ComposeTranslationMetadata
}

export interface ComposeTranslationMetadata {
  sourceContent: string
  sourceLanguage: 'EN'
  targetLanguage: 'VI'
  edited: boolean
}

export interface SendMessageWithAttachmentsInput {
  caseId: string
  content?: string
  templateName?: string
  images: File[]
  translation?: ComposeTranslationMetadata
}

export interface TranslateMessageInput {
  targetLanguage: 'EN'
}

export interface TranslateMessageResponse {
  messageId: string
  sourceLanguage: 'unknown'
  targetLanguage: 'EN'
  translatedText: string
}

export interface TranslateComposeInput {
  caseId: string
  sourceText: string
  sourceLanguage: 'EN'
  targetLanguage: 'VI'
}

export interface TranslateComposeResponse {
  caseId: string
  sourceLanguage: 'EN'
  targetLanguage: 'VI'
  translatedText: string
}

export interface UpdateReplyModeInput {
  replyMode: ReplyMode
}

export interface UpdateReplyModeResponse {
  caseId: string
  replyMode: ReplyMode
}

// Messages response types
export interface MessagesResponse {
  conversation: {
    id: string
    caseId: string
    unreadCount: number
    replyMode?: ReplyMode
    lastMessageAt: string | null
    createdAt: string
    updatedAt: string
  }
  messages: Message[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface SendMessageResponse {
  message: Message
  sent: boolean
  smsEnabled: boolean
  error?: string
}

// Lead-scoped message list (polymorphic Message.leadId)
export interface LeadMessagesResponse {
  messages: Message[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface LeadMessageSendResponse {
  message: Message
  sent: boolean
  smsEnabled: boolean
  error?: string
}

export interface LeadConversation {
  leadId: string
  unreadCount: number
  lastMessageAt: string | null
  lead: {
    id: string
    firstName: string
    lastName: string
    name: string
    phone: string
    status: LeadStatus
    campaignTag: string | null
    tags: string[]
  }
  lastMessage: Message | null
}

export interface LeadConversationsResponse {
  conversations: LeadConversation[]
  totalUnread: number
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

// Conversation type for unified inbox
export interface Conversation {
  id: string
  caseId: string
  unreadCount: number
  replyMode?: ReplyMode
  lastMessageAt: string | null
  createdAt: string
  updatedAt: string
  client: {
    id: string
    name: string
    phone: string
    language: Language
    clientType?: 'INDIVIDUAL' | 'BUSINESS'
    clientGroupId?: string | null
    clientGroupName?: string | null
  }
  taxCase: {
    id: string
    taxYear: number
    status: TaxCaseStatus
  }
  lastMessage: {
    id: string
    content: string
    contentLanguage?: Language | null
    staffAuthoredContent?: string | null
    staffAuthoredLanguage?: Language | null
    translationEdited?: boolean
    channel: 'SMS' | 'PORTAL' | 'SYSTEM' | 'CALL'
    direction: 'INBOUND' | 'OUTBOUND'
    templateUsed?: string | null
    twilioStatus?: string | null
    createdAt: string
    updatedAt: string
    attachmentUrls?: string[]
    sentBy?: {
      id: string
      name: string
      avatarUrl: string | null
    } | null
    callStatus?: string
    recordingDuration?: number
  } | null
}

export interface ConversationsResponse {
  conversations: Conversation[]
  totalUnread: number
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

// Admin types - Intake Questions
export type FieldType = 'BOOLEAN' | 'SELECT' | 'NUMBER' | 'NUMBER_INPUT' | 'CURRENCY' | 'TEXT'

export interface IntakeQuestion {
  id: string
  questionKey: string
  taxTypes: TaxType[]
  labelVi: string
  labelEn: string
  hintVi: string | null
  hintEn: string | null
  fieldType: FieldType
  options: string | null // JSON string
  condition: string | null // JSON string
  section: string
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateIntakeQuestionInput {
  questionKey: string
  taxTypes: TaxType[]
  labelVi: string
  labelEn: string
  hintVi?: string
  hintEn?: string
  fieldType: FieldType
  options?: string
  condition?: string
  section: string
  sortOrder?: number
  isActive?: boolean
}

export type UpdateIntakeQuestionInput = Partial<CreateIntakeQuestionInput>

// Admin types - Checklist Templates
export interface ChecklistTemplate {
  id: string
  taxType: TaxType
  docType: string
  labelVi: string
  labelEn: string
  descriptionVi: string | null
  descriptionEn: string | null
  hintVi: string | null
  hintEn: string | null
  isRequired: boolean
  condition: string | null // JSON string
  category: string
  expectedCount: number
  sortOrder: number
  createdAt: string
  updatedAt: string
  docTypeLibrary?: {
    code: string
    labelVi: string
    labelEn: string
  } | null
}

export interface CreateChecklistTemplateInput {
  taxType: TaxType
  docType: string
  labelVi: string
  labelEn: string
  descriptionVi?: string
  descriptionEn?: string
  hintVi?: string
  hintEn?: string
  isRequired?: boolean
  condition?: string
  category: string
  expectedCount?: number
  sortOrder?: number
}

export interface UpdateChecklistTemplateInput {
  labelVi?: string
  labelEn?: string
  descriptionVi?: string
  descriptionEn?: string
  hintVi?: string
  hintEn?: string
  isRequired?: boolean
  condition?: string
  category?: string
  expectedCount?: number
  sortOrder?: number
}

// Admin types - Doc Type Library
export interface DocTypeLibraryItem {
  id: string
  code: string
  labelVi: string
  labelEn: string
  descriptionVi: string | null
  descriptionEn: string | null
  category: string
  aliases: string[]
  keywords: string[]
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateDocTypeLibraryInput {
  code: string
  labelVi: string
  labelEn: string
  descriptionVi?: string
  descriptionEn?: string
  category: string
  aliases?: string[]
  keywords?: string[]
  sortOrder?: number
  isActive?: boolean
}

export type UpdateDocTypeLibraryInput = Partial<Omit<CreateDocTypeLibraryInput, 'code'>>

// Admin types - Message Templates
export type MessageTemplateCategory = 'PORTAL_LINK' | 'SCHEDULE_C' | 'SCHEDULE_E'

export interface MessageTemplate {
  id: string
  category: MessageTemplateCategory
  title: string
  content: string
  placeholders: string[]
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateMessageTemplateInput {
  category: MessageTemplateCategory
  title: string
  content: string
  placeholders?: string[]
  sortOrder?: number
  isActive?: boolean
}

export type UpdateMessageTemplateInput = Partial<CreateMessageTemplateInput>

// Voice API types
export interface VoiceTokenResponse {
  token: string
  expiresIn: number
  identity: string
}

export interface VoiceStatusResponse {
  available: boolean
  features: {
    outbound: boolean
    recording: boolean
  }
}

export interface CreateCallResponse {
  messageId: string
  conversationId: string
  toPhone: string
  clientName: string
}

export interface UpdateCallSidResponse {
  success: boolean
  messageId: string
  callSid: string
}

// Caller lookup response for incoming calls
export interface CallerLookupResponse {
  phone: string
  conversation: {
    id: string
    caseId: string | null
    clientName: string
  } | null
  lastContactStaffId: string | null
}

// Presence registration response
export interface PresenceResponse {
  success: boolean
  deviceId?: string
}

// Heartbeat response
export interface HeartbeatResponse {
  success: boolean
  reason?: string
}

// TaxEngagement types for multi-year client support
export type EngagementStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETE' | 'ARCHIVED'

export interface TaxEngagement {
  id: string
  clientId: string
  taxYear: number
  status: EngagementStatus
  filingStatus: string | null
  hasW2: boolean
  hasBankAccount: boolean
  hasInvestments: boolean
  hasKidsUnder17: boolean
  numKidsUnder17: number
  paysDaycare: boolean
  hasKids17to24: boolean
  hasSelfEmployment: boolean
  hasRentalProperty: boolean
  businessName: string | null
  ein: string | null
  hasEmployees: boolean
  hasContractors: boolean
  has1099K: boolean
  intakeAnswers: Record<string, unknown>
  createdAt: string
  updatedAt: string
  client?: { id: string; name: string; phone: string }
  _count?: { taxCases: number }
}

export interface TaxEngagementDetail extends TaxEngagement {
  client: Client
  taxCases: TaxCaseSummary[]
}

export interface EngagementCopyPreview {
  taxYear: number
  filingStatus: string | null
  hasW2: boolean
  hasBankAccount: boolean
  hasInvestments: boolean
  hasKidsUnder17: boolean
  numKidsUnder17: number
  paysDaycare: boolean
  hasKids17to24: boolean
  hasSelfEmployment: boolean
  hasRentalProperty: boolean
  businessName: string | null
  ein: string | null
  hasEmployees: boolean
  hasContractors: boolean
  has1099K: boolean
}

export interface CreateEngagementInput {
  clientId: string
  taxYear: number
  copyFromEngagementId?: string
  filingStatus?: string
  intakeAnswers?: Record<string, unknown>
}

export interface UpdateEngagementInput {
  filingStatus?: string
  status?: EngagementStatus
  hasW2?: boolean
  hasBankAccount?: boolean
  hasInvestments?: boolean
  hasKidsUnder17?: boolean
  numKidsUnder17?: number
  paysDaycare?: boolean
  hasKids17to24?: boolean
  hasSelfEmployment?: boolean
  hasRentalProperty?: boolean
  businessName?: string | null
  ein?: string | null
  hasEmployees?: boolean
  hasContractors?: boolean
  has1099K?: boolean
  intakeAnswers?: Record<string, unknown>
}

// Schedule C types for expense form management
export type ScheduleCStatus = 'DRAFT' | 'SUBMITTED' | 'LOCKED'

export interface ScheduleCExpense {
  id: string
  taxCaseId: string
  status: ScheduleCStatus
  version: number
  // Business Info
  businessName: string | null
  businessDesc: string | null
  // Income
  grossReceipts: string | null
  returns: string | null
  costOfGoods: string | null
  otherIncome: string | null
  // Expenses (all as strings for decimal display)
  advertising: string | null
  carExpense: string | null
  commissions: string | null
  contractLabor: string | null
  depletion: string | null
  depreciation: string | null
  employeeBenefits: string | null
  insurance: string | null
  interestMortgage: string | null
  interestOther: string | null
  legalServices: string | null
  officeExpense: string | null
  pensionPlans: string | null
  rentEquipment: string | null
  rentProperty: string | null
  repairs: string | null
  supplies: string | null
  taxesAndLicenses: string | null
  travel: string | null
  meals: string | null
  utilities: string | null
  wages: string | null
  otherExpenses: string | null
  otherExpensesNotes: string | null
  // Custom expenses (dynamic "Other" list)
  customExpenses: Array<{ name: string; amount: number }> | null
  // Vehicle info
  vehicleMiles: number | null
  vehicleCommuteMiles: number | null
  vehicleOtherMiles: number | null
  vehicleDateInService: string | null
  vehicleUsedForCommute: boolean
  vehicleAnotherAvailable: boolean
  vehicleEvidenceWritten: boolean
  // Version history
  versionHistory: VersionHistoryEntry[] | null
  // Timestamps
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  lockedAt: string | null
  lockedById: string | null
}

export interface VersionHistoryEntry {
  version: number
  submittedAt: string
  changes: string[]
  data: Partial<Record<string, string | number | null>>
}

export interface ScheduleCMagicLink {
  id: string
  token: string
  url: string
  isActive: boolean
  expiresAt: string | null
  lastUsedAt: string | null
  usageCount: number
}

export interface ScheduleCTotals {
  grossReceipts: string
  returns: string
  costOfGoods: string
  grossIncome: string
  totalExpenses: string
  mileageDeduction: string
  netProfit: string
}

export interface NecBreakdownItem {
  docId: string
  payerName: string | null
  nonemployeeCompensation: string
}

export interface ScheduleCResponse {
  expense: ScheduleCExpense | null
  magicLink: ScheduleCMagicLink | null
  totals: ScheduleCTotals | null
  necBreakdown: NecBreakdownItem[]
}

export interface ScheduleCSendResponse {
  success: boolean
  magicLink: string
  messageSent: boolean
  expiresAt: string
  expenseId: string
  prefilledGrossReceipts: string
}

export interface ScheduleCLockResponse {
  success: boolean
  status: 'LOCKED'
  lockedAt: string
}

export interface ScheduleCUnlockResponse {
  success: boolean
  status: 'SUBMITTED'
}

export interface ScheduleCResendResponse {
  success: boolean
  expiresAt: string
  messageSent: boolean
}

export interface ScheduleCReassignResponse {
  success: boolean
  scheduleC: { id: string; taxCaseId: string }
  fromCase: { id: string; clientId: string; taxYear: number }
  toCase: { id: string; clientId: string; taxYear: number }
}

// Schedule E types for rental property form management
export type ScheduleEStatus = 'DRAFT' | 'SUBMITTED' | 'LOCKED'

export interface ScheduleEMagicLink {
  id: string
  token: string
  url: string
  isActive: boolean
  expiresAt: string | null
  lastUsedAt: string | null
  usageCount: number
}

export interface ScheduleETotals {
  totalRent: number
  totalExpenses: number
  totalNet: number
  propertyCount: number
}

export interface ScheduleEExpense {
  id: string
  status: ScheduleEStatus
  version: number
  properties: ScheduleEPropertyData[]
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  lockedAt: string | null
}

export interface ScheduleEPropertyData {
  id: 'A' | 'B' | 'C'
  address: {
    street: string
    city: string
    state: string
    zip: string
  }
  propertyType: 1 | 2 | 3 | 4 | 5 | 7 | 8
  propertyTypeOther?: string
  monthsRented: number
  fairRentalDays: number
  personalUseDays: number
  rentsReceived: number
  insurance: number
  mortgageInterest: number
  repairs: number
  taxes: number
  utilities: number
  managementFees: number
  cleaningMaintenance: number
  otherExpenses: { name: string; amount: number }[]
  totalExpenses: number
  netIncome: number
}

export interface ScheduleEResponse {
  expense: ScheduleEExpense | null
  magicLink: ScheduleEMagicLink | null
  totals: ScheduleETotals | null
}

export interface ScheduleESendResponse {
  success: boolean
  magicLink: string
  messageSent: boolean
  expiresAt: string
  expenseId: string
}

export interface ScheduleELockResponse {
  success: boolean
  status: 'LOCKED'
  lockedAt: string
}

export interface ScheduleEUnlockResponse {
  success: boolean
  status: 'SUBMITTED'
}

export interface ScheduleEResendResponse {
  success: boolean
  expiresAt: string
  messageSent: boolean
}

export type UploadLinkTemplateId = 'official-channel' | 'tax-documents'

// Team types
/** Organization role values from Clerk */
export type OrgRole = 'org:admin' | 'org:member'

/** DB-level Staff.role values (source of truth for app permissions) */
export type StaffAppRole = 'ADMIN' | 'MANAGER' | 'STAFF' | 'CPA'

/**
 * App-level roles accepted by team invite/role-change endpoints.
 * Server maps: ADMIN -> org:admin + Staff.role=ADMIN,
 * MANAGER -> org:member + Staff.role=MANAGER, MEMBER -> org:member + Staff.role=STAFF
 */
export type AppRole = 'ADMIN' | 'MANAGER' | 'MEMBER'

export interface TeamMember {
  id: string
  clerkId: string | null
  name: string
  email: string
  role: string
  avatarUrl: string | null
  lastLoginAt: string | null
  isActive?: boolean
  isContractorAgent: boolean
  formSlug: string | null
  _count: { managedClients: number }
}

export interface TeamInvitation {
  id: string
  emailAddress: string
  role: OrgRole
  /** Intended Staff.role carried in invitation metadata (distinguishes MANAGER invites) */
  staffRole: 'ADMIN' | 'MANAGER' | 'STAFF'
  status: string
  createdAt: number
}

export type TeamMembershipStatus =
  | 'ACTIVE_MATCH'
  | 'ARCHIVED_MATCH'
  | 'ARCHIVED_STILL_IN_CLERK'
  | 'ACTIVE_MISSING_CLERK'
  | 'CLERK_MISSING_STAFF'
  | 'PENDING_INVITATION'

export interface TeamReconciliationMember {
  status: TeamMembershipStatus
  staffId: string | null
  clerkUserId: string | null
  invitationId: string | null
  email: string
  name: string | null
  appRole: StaffAppRole | null
  clerkRole: string | null
  isActive: boolean | null
  managedClientCount: number | null
}

export interface TeamReconciliationResponse {
  seatsUsed: number
  staffCount: number
  pendingInvitationCount: number
  members: TeamReconciliationMember[]
}

// Staff Profile types
export type StaffPaymentCountry = 'US' | 'VN' | 'PH'

export interface StaffPaymentInfoSummary {
  country: StaffPaymentCountry
  nameOnAccount: string
  bankName: string
  accountNumber: string
  accountNumberLast4: string
  routingNumber: string | null
  routingNumberLast4: string | null
  updatedAt: string
}

export interface StaffProfile {
  id: string
  name: string
  firstName: string
  lastName: string
  email: string
  driveEmails: string[]
  role: string
  isContractorAgent: boolean
  avatarUrl: string | null
  phoneNumber: string | null
  title: string | null
  notifyOnUpload: boolean
  notifyOnChat: boolean
  /** ADMIN-only: SMS when a client signs an agreement */
  notifyOnAgreementSigned: boolean
  /** ADMIN-only: SMS when a client completes a payment */
  notifyOnClientPayment: boolean
  /** ADMIN-only: SMS when recurring payment collection fails */
  notifyOnPaymentFailed: boolean
  formSlug: string | null
  autoSendUploadLink: boolean
  defaultUploadLinkTemplateId: UploadLinkTemplateId | null
  useOrgUploadLinkDefaults: boolean
  defaultUploadLinkLanguage: Language | null
  paymentInfos: StaffPaymentInfoSummary[]
}

export interface OrgSettings {
  name: string
  registrationHeaderMode: RegistrationHeaderMode
  registrationTitle: string | null
  registrationSubtitle: string | null
  smsLanguage: Language
  missedCallTextBack: boolean
  autoSendFormClientUploadLink: boolean
  calculatorAgreementPaymentMode: AgreementPaymentPortalSendMode
  defaultUploadLinkTemplateId: UploadLinkTemplateId | null
  defaultUploadLinkLanguage: Language
  slug: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  governingState: string | null
  governingCounty: string | null
  firmPhone: string | null
  twilioInboundNumber: string | null
  firmEmail: string | null
  firmWebsite: string | null
  /** Number the techs text their tips to; null until the office has one */
  tipPhoneNumber: string | null
}

export type OrgSettingsUpdateInput = Partial<
  Omit<OrgSettings, 'smsLanguage' | 'twilioInboundNumber'> & { smsLanguage?: Language }
>

export interface StaffIntakeLinkUpdateInput {
  formSlug?: string | null
  useOrgUploadLinkDefaults?: boolean
  autoSendUploadLink?: boolean
  defaultUploadLinkTemplateId?: UploadLinkTemplateId | null
  defaultUploadLinkLanguage?: Language | null
}

export interface StaffIntakeLinkMutationResponse {
  id: string
  formSlug: string | null
  useOrgUploadLinkDefaults: boolean
  autoSendUploadLink: boolean
  defaultUploadLinkTemplateId: UploadLinkTemplateId | null
  defaultUploadLinkLanguage: Language | null
}

export interface IntakeLinkOrganizationSettings {
  id: string
  name: string
  slug: string | null
  autoSendUploadLink: boolean
  defaultUploadLinkTemplateId: UploadLinkTemplateId | null
  defaultUploadLinkLanguage: Language
}

export interface IntakeLinkStaffRow extends StaffIntakeLinkMutationResponse {
  name: string
  role: StaffAppRole
  urlPath: string | null
  effectiveAutoSendUploadLink: boolean
  effectiveDefaultUploadLinkTemplateId: UploadLinkTemplateId | null
  effectiveDefaultUploadLinkLanguage: Language
}

export interface IntakeLinksResponse {
  organization: IntakeLinkOrganizationSettings
  generalLink: Omit<IntakeLinkOrganizationSettings, 'id' | 'name' | 'slug'> & { urlPath: string | null }
  staffLinks: IntakeLinkStaffRow[]
}

export interface ProfileResponse {
  staff: StaffProfile & { _count: { managedClients: number }; isActive: boolean; deactivatedAt: string | null }
  managedClients: Array<{ id: string; name: string; phone: string; avatarUrl: string | null }>
  managedCount: number
  canEdit: boolean
}

export interface UpdateStaffProfileInput {
  firstName?: string
  lastName?: string
  phoneNumber?: string | null
  title?: string | null
  driveEmails?: string[]
  notifyOnUpload?: boolean
  notifyOnChat?: boolean
  /** ADMIN-only — server rejects for non-ADMIN staff */
  notifyOnAgreementSigned?: boolean
  notifyOnClientPayment?: boolean
  notifyOnPaymentFailed?: boolean
}

export interface UpdateStaffPaymentInfoInput {
  nameOnAccount: string
  bankName: string
  accountNumber: string
  routingNumber?: string
}

export interface ContractorAgreementStatus {
  required: boolean
  hasAccepted: boolean
  currentVersion: string
  acceptedVersion?: string
  acceptedAt?: string
  acceptanceId?: string
  organization: Pick<
    OrgSettings,
    | 'name'
    | 'address'
    | 'city'
    | 'state'
    | 'zip'
    | 'governingState'
    | 'governingCounty'
    | 'firmPhone'
    | 'firmEmail'
    | 'firmWebsite'
  >
  firmSigner: {
    name: string
    email: string
    title: string
    signatureUrl: string | null
  } | null
}

export interface ContractorAgreementAcceptance {
  id: string
  version: string
  signedAt: string
  signerName: string
  signerEmail: string
  firmSignerName: string
  firmSignerEmail: string
  firmSignerTitle: string | null
}

export interface AcceptContractorAgreementInput {
  version: string
  signaturePngDataUrl: string
}

export interface AccountExecutiveAgreementStatus {
  required: boolean
  hasAccepted: boolean
  currentVersion: string
  acceptedVersion?: string
  acceptedAt?: string
  acceptanceId?: string
  organizationName: string
  signerName: string
}

export interface AccountExecutiveAgreementAcceptance {
  id: string
  version: string
  signedAt: string
  signerName: string
  signerEmail: string
}

export interface AcceptAccountExecutiveAgreementInput {
  version: string
  signaturePngDataUrl: string
}

export interface NotificationSubscriptionsResponse {
  subscriptions: string[]
  uploadSubscriptions: string[]
  chatSubscriptions: string[]
  members: Array<{
    id: string
    name: string
    avatarUrl: string | null
    role: string
    _count: { managedClients: number }
  }>
}

export interface AvatarPresignedUrlInput {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp'
  fileSize: number
}

export interface AvatarPresignedUrlResponse {
  presignedUrl: string
  key: string
  expiresIn: number
}

export type StaffFileKind = 'PERSONAL_DOCUMENT' | 'INVOICE'

export type StaffInvoiceStatus = 'SUBMITTED' | 'APPROVED' | 'PAID' | 'REJECTED'

export type StaffFileContentType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'

export interface StaffFileListItem {
  id: string
  staffId: string
  uploadedByStaffId: string
  kind: StaffFileKind
  title: string
  category: string | null
  originalFilename: string
  mimeType: StaffFileContentType
  fileSize: number
  checksumSha256: string | null
  invoiceYear: number | null
  invoiceMonth: number | null
  invoiceStatus: StaffInvoiceStatus | null
  replacedById: string | null
  isActive: boolean
  reviewedByStaffId: string | null
  reviewedAt: string | null
  paidAt: string | null
  adminNote: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface StaffFileListParams extends Record<string, string | number | boolean | undefined> {
  kind?: StaffFileKind
  year?: number
  month?: number
}

export interface StaffFileUploadMetadataInput {
  kind: StaffFileKind
  contentType: StaffFileContentType
  fileSize: number
  originalFilename: string
  invoiceYear?: number
  invoiceMonth?: number
}

export type StaffFilePresignedUrlInput = StaffFileUploadMetadataInput

export interface StaffFileUploadUrlResponse {
  uploadUrl: string
  uploadKey: string
  expiresIn: number
}

export interface StaffFileConfirmUploadInput extends StaffFileUploadMetadataInput {
  uploadKey: string
  title: string
  category?: string
  checksumSha256?: string
}

export interface StaffFileDownloadUrlResponse {
  downloadUrl: string
  expiresIn: number
}

export interface UpdateStaffFileInput {
  title: string
}

export interface UpdateStaffInvoiceStatusInput {
  status: StaffInvoiceStatus
  adminNote?: string | null
}

// Shared Docs types — multi-section document sharing per tax case
export type SharedDocStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'SUPERSEDED'

export interface ShareableDocumentData {
  id: string
  title: string
  version: number
  filename: string
  fileSize: number
  status: SharedDocStatus
  viewCount: number
  lastViewedAt: string | null
  uploadedAt: string
  uploadedBy: {
    id: string
    name: string
  }
}

export interface SharedDocMagicLinkData {
  token: string
  url: string
  expiresAt: string | null
  isActive: boolean
  usageCount: number
  lastUsedAt: string | null
}

export type UploadLinkStatus = 'ACTIVE' | 'REVOKED' | 'REPLACED'

export interface UploadLinkData {
  id: string
  status: UploadLinkStatus
  url: string | null
  scope: 'CASE' | 'GROUP'
  clientGroupId: string | null
  revokedAt: string | null
  extendedAt: string | null
  lastUsedAt: string | null
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface ListUploadLinksResponse {
  data: UploadLinkData[]
  taxCase: {
    id: string
    taxYear: number
    client: {
      id: string
      name: string
    }
  }
}

export interface UploadLinkMutationResponse {
  success: boolean
  magicLink: UploadLinkData
}

export interface SharedDocVersionData {
  version: number
  uploadedAt: string
  status: SharedDocStatus
}

export interface SharedDocListItem extends ShareableDocumentData {
  magicLink: SharedDocMagicLinkData | null
}

export interface ListSharedDocsResponse {
  documents: SharedDocListItem[]
}

export interface SectionDetailResponse {
  document: ShareableDocumentData
  magicLink: SharedDocMagicLinkData | null
  versions: SharedDocVersionData[]
}

export interface CreateSectionResponse {
  document: ShareableDocumentData
  magicLink: SharedDocMagicLinkData
  portalUrl: string
}

export interface RenameSectionRequest {
  title: string
}

// Group documents response (manual document grouping)
export interface GroupDocumentsResponse {
  success: boolean
  jobId: string
  documentCount: number
  message: string
}

// Grouping status response (check if batch grouping job is running)
export interface GroupingStatusResponse {
  isRunning: boolean
  jobId: string | null
  startedAt: string | null
}
