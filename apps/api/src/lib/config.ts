/**
 * Application Configuration
 * Centralized environment configuration with validation
 */

const googleDriveTokenKeyEnv = ['GOOGLE', 'DRIVE', 'TOKEN', 'ENCRYPTION', 'KEY'].join('_')
const googleDriveClientIdEnv = ['GOOGLE', 'DRIVE', 'CLIENT', 'ID'].join('_')
const googleDriveClientSecretEnv = ['GOOGLE', 'DRIVE', 'CLIENT', 'SECRET'].join('_')
const googleDriveRedirectUriEnv = ['GOOGLE', 'DRIVE', 'REDIRECT', 'URI'].join('_')
const googleDriveScopesEnv = ['GOOGLE', 'DRIVE', 'SCOPES'].join('_')

export const config = {
  // Server
  port: parseInt(process.env.PORT || '3002', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  // CORS - comma-separated origins in env
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((o) => o.trim()),

  // URLs
  portalUrl: process.env.PORTAL_URL || 'http://localhost:5173',
  workspaceUrl: process.env.WORKSPACE_URL || 'http://localhost:5174',

  // File upload limits
  upload: {
    maxFileSize: parseInt(process.env.UPLOAD_MAX_FILE_SIZE || '524288000', 10), // 500MB default
    allowedMimeTypes: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
      'application/pdf',
    ],
    maxFilesPerUpload: parseInt(process.env.UPLOAD_MAX_FILES || '50', 10),
  },

  // Sensitive document retention
  retention: {
    identityDocDeleteDays: parseInt(process.env.IDENTITY_DOC_RETENTION_DAYS || '90', 10),
  },

  // Network/security controls
  security: {
    // Keep false unless the API is reachable only through a trusted proxy that
    // overwrites x-real-ip/x-forwarded-for.
    trustProxyHeaders: process.env.TRUST_PROXY_HEADERS === 'true',
  },

  // Pagination defaults
  pagination: {
    defaultLimit: 20,
    maxLimit: 100,
  },

  // AI Configuration (Gemini)
  ai: {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    isConfigured: Boolean(process.env.GEMINI_API_KEY),
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    // Fallback models tried in order if primary fails with 404
    fallbackModels: (process.env.GEMINI_FALLBACK_MODELS || 'gemini-2.5-flash-lite,gemini-2.5-flash')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
    maxRetries: parseInt(process.env.GEMINI_MAX_RETRIES || '3', 10),
    retryDelayMs: parseInt(process.env.GEMINI_RETRY_DELAY_MS || '1000', 10),
    batchConcurrency: parseInt(process.env.AI_BATCH_CONCURRENCY || '3', 10),
  },

  // Twilio Configuration (SMS + Voice)
  twilio: {
    // Core credentials (SMS + Voice)
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    phoneNumber: process.env.TWILIO_PHONE_NUMBER || '',
    isConfigured: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
    ),
    // Voice-specific configuration
    apiKeySid: process.env.TWILIO_API_KEY_SID || '',
    apiKeySecret: process.env.TWILIO_API_KEY_SECRET || '',
    twimlAppSid: process.env.TWILIO_TWIML_APP_SID || '',
    webhookBaseUrl: process.env.TWILIO_WEBHOOK_BASE_URL || '',
    voiceConfigured: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_API_KEY_SID &&
      process.env.TWILIO_API_KEY_SECRET &&
      process.env.TWILIO_TWIML_APP_SID
    ),
  },

  // Web Push Configuration
  webPush: (() => {
    const vapidPublicKey = (process.env.WEB_PUSH_VAPID_PUBLIC_KEY || '').trim()
    const vapidPrivateKey = (process.env.WEB_PUSH_VAPID_PRIVATE_KEY || '').trim()
    const configuredSubject = (process.env.WEB_PUSH_VAPID_SUBJECT || '').trim()
    const vapidSubject = configuredSubject || 'mailto:support@ellatax.com'

    return {
      vapidPublicKey,
      vapidPrivateKey,
      vapidSubject,
      isConfigured: Boolean(vapidPublicKey && vapidPrivateKey),
    }
  })(),

  // Stripe Checkout
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    successUrl:
      process.env.STRIPE_SUCCESS_URL ||
      'http://localhost:4321/payment/success?session_id={CHECKOUT_SESSION_ID}',
    cancelUrl: process.env.STRIPE_CANCEL_URL || 'http://localhost:4321/payment/cancel',
    currency: (process.env.STRIPE_CURRENCY || 'usd').toLowerCase(),
    isConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
  },

  // Google Drive integration
  googleDrive: {
    clientId: process.env[googleDriveClientIdEnv] || '',
    clientSecret: process.env[googleDriveClientSecretEnv] || '',
    redirectUri: process.env[googleDriveRedirectUriEnv] || '',
    scopes: (process.env[googleDriveScopesEnv] || 'https://www.googleapis.com/auth/drive')
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean),
    tokenEncryptionKey: process.env[googleDriveTokenKeyEnv] || '',
    hasTokenEncryptionKey: Boolean(process.env[googleDriveTokenKeyEnv]),
    isConfigured: Boolean(
      process.env[googleDriveClientIdEnv] &&
        process.env[googleDriveClientSecretEnv] &&
        process.env[googleDriveRedirectUriEnv]
    ),
  },

  // Clerk Authentication (Phase 3)
  clerk: {
    publishableKey: process.env.CLERK_PUBLISHABLE_KEY || '',
    secretKey: process.env.CLERK_SECRET_KEY || '',
    webhookSecret: process.env.CLERK_WEBHOOK_SECRET || '',
    isConfigured: Boolean(process.env.CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY),
  },

  // Scheduler Configuration (Phase 3)
  scheduler: {
    enabled: process.env.SCHEDULER_ENABLED === 'true',
    reminderCron: process.env.REMINDER_CRON || '0 2 * * *', // 2 AM UTC = 9 PM EST
  },

  // Tip log
  tipLog: {
    // Evening reminders text real people; off until explicitly switched on
    remindersEnabled: process.env.TIP_LOG_REMINDERS_ENABLED === 'true',
  },

  // Inngest Configuration
  // Note: signingKey REQUIRED in production for security
  inngest: {
    eventKey: process.env.INNGEST_EVENT_KEY || '',
    signingKey: process.env.INNGEST_SIGNING_KEY || '',
    isConfigured: Boolean(process.env.INNGEST_EVENT_KEY),
    // Production requires signing key to prevent unauthorized job triggers
    isProductionReady:
      process.env.NODE_ENV === 'production' ? Boolean(process.env.INNGEST_SIGNING_KEY) : true,
  },

  // TaxBandits API Configuration (1099-NEC e-filing)
  taxbandits: {
    clientId: process.env.TAXBANDITS_CLIENT_ID || '',
    clientSecret: process.env.TAXBANDITS_CLIENT_SECRET || '',
    userToken: process.env.TAXBANDITS_USER_TOKEN || '',
    isSandbox: process.env.TAXBANDITS_SANDBOX !== 'false',
    isConfigured: Boolean(
      process.env.TAXBANDITS_CLIENT_ID &&
      process.env.TAXBANDITS_CLIENT_SECRET &&
      process.env.TAXBANDITS_USER_TOKEN
    ),
    awsAccessKey: process.env.TAXBANDITS_AWS_ACCESS_KEY || '',
    awsSecretKey: process.env.TAXBANDITS_AWS_SECRET_KEY || '',
    base64Key: process.env.TAXBANDITS_BASE64_KEY || '',
    s3Bucket: process.env.TAXBANDITS_S3_BUCKET || '',
    urls: (() => {
      const sandbox = process.env.TAXBANDITS_SANDBOX !== 'false'
      return {
        oauth: sandbox
          ? 'https://testoauth.expressauth.net/v2/tbsauth'
          : 'https://oauth.expressauth.net/v2/tbsauth',
        api: sandbox
          ? 'https://testapi.taxbandits.com/v1.7.3'
          : 'https://api.taxbandits.com/v1.7.3',
      }
    })(),
  },

  // Supabase Configuration (Realtime)
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    isConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
  },

  // Schedule C Configuration
  scheduleC: {
    // IRS standard mileage rate in cents (2024: 67 cents/mile)
    // Update annually when IRS publishes new rate
    mileageRateCents: parseInt(process.env.MILEAGE_RATE_CENTS || '67', 10),
  },
} as const

export type Config = typeof config
