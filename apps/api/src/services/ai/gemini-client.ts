/**
 * Gemini API Client
 * Google Generative AI wrapper with retry logic and error handling
 */
import { GoogleGenerativeAI } from '@google/generative-ai'
import type { Part, GenerateContentResult } from '@google/generative-ai'
import { config } from '../../lib/config'

// Maximum image size in bytes (10MB)
const MAX_IMAGE_SIZE = 10 * 1024 * 1024

// File magic numbers for format validation (images + PDF)
const FILE_MAGIC_NUMBERS: Record<string, number[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/webp': [0x52, 0x49, 0x46, 0x46], // RIFF header
  'image/heic': [0x00, 0x00, 0x00], // ftyp box start
  'image/heif': [0x00, 0x00, 0x00],
  'application/pdf': [0x25, 0x50, 0x44, 0x46], // %PDF
}

// Retryable HTTP status codes and error patterns
const RETRYABLE_PATTERNS = [
  /rate.?limit/i,
  /timeout/i,
  /503/,
  /500/,
  /502/,
  /overloaded/i,
  /resource.?exhausted/i,
  /quota.?exceeded/i,
  /service.?unavailable/i,
]

// Model not found error patterns (triggers fallback)
const MODEL_NOT_FOUND_PATTERNS = [
  /404/,
  /not found/i,
  /model.*not.*found/i,
  /does not exist/i,
  /is not supported/i,
]

// Initialize client with centralized config
const genAI = new GoogleGenerativeAI(config.ai.geminiApiKey)

// Check if Gemini is configured
export const isGeminiConfigured = config.ai.isConfigured

// Cache for Gemini validation status
let geminiValidationStatus: {
  available: boolean
  model: string
  checkedAt: Date | null
  error?: string
} = {
  available: false,
  model: config.ai.model,
  checkedAt: null,
}

// Cache for working model (updated on fallback)
let workingModel: string | null = null

/**
 * Get the currently active model (cached working or primary)
 */
function getActiveModel(): string {
  return workingModel || config.ai.model
}

/**
 * Set the working model after successful fallback
 */
function setWorkingModel(model: string): void {
  if (workingModel !== model) {
    workingModel = model
    console.log(`[Gemini] Switched to model: ${model}`)
  }
}

/**
 * Check if error indicates model doesn't exist (triggers fallback)
 */
function isModelNotFoundError(error: Error): boolean {
  return MODEL_NOT_FOUND_PATTERNS.some((pattern) => pattern.test(error.message))
}

/**
 * Sanitize error message to prevent PII exposure
 */
function sanitizeErrorMessage(message: string): string {
  return message.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    '[EMAIL]'
  )
}

/**
 * Response type for AI operations
 */
export interface GeminiResponse<T> {
  success: boolean
  data?: T
  error?: string
  retries?: number
}

export interface GenerateContentOptions {
  preferredModels?: string[]
}

export interface GenerateJsonOptions {
  /** Keeps the response out of the logs when it may repeat someone's private words */
  isPrivate?: boolean
}

/**
 * Image data for Gemini vision
 */
export interface ImageData {
  mimeType: string
  data: string // base64 encoded
}

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Validate file buffer format using magic numbers (images + PDF)
 */
function validateFileFormat(buffer: Buffer, expectedMimeType: string): boolean {
  const magicBytes = FILE_MAGIC_NUMBERS[expectedMimeType]
  if (!magicBytes) {
    // Unknown format, allow it to pass (Gemini will reject if invalid)
    return true
  }

  // Check if buffer starts with expected magic bytes
  for (let i = 0; i < magicBytes.length; i++) {
    if (buffer[i] !== magicBytes[i]) {
      return false
    }
  }
  return true
}

/**
 * Validate file buffer size and format (images + PDF)
 */
export function validateImageBuffer(
  buffer: Buffer,
  mimeType: string
): { valid: boolean; error?: string } {
  // Check size
  if (buffer.length > MAX_IMAGE_SIZE) {
    const sizeMB = (buffer.length / 1024 / 1024).toFixed(2)
    return {
      valid: false,
      error: `File size (${sizeMB}MB) exceeds maximum allowed (10MB)`,
    }
  }

  // Check format using magic bytes
  if (!validateFileFormat(buffer, mimeType)) {
    return {
      valid: false,
      error: `File buffer does not match expected format: ${mimeType}`,
    }
  }

  return { valid: true }
}

/**
 * Convert image buffer to Gemini-compatible Part
 */
export function imageBufferToPart(buffer: Buffer, mimeType: string): Part {
  return {
    inlineData: {
      data: buffer.toString('base64'),
      mimeType,
    },
  }
}

/**
 * Parse JSON from Gemini text response
 * Handles markdown code blocks and raw JSON
 */
export function parseJsonResponse<T>(
  text: string,
  { isPrivate = false }: GenerateJsonOptions = {}
): T | null {
  try {
    // Remove markdown code blocks if present
    let cleaned = text.trim()

    // Handle ```json ... ``` format
    const jsonBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (jsonBlockMatch) {
      cleaned = jsonBlockMatch[1].trim()
    }

    return JSON.parse(cleaned) as T
  } catch {
    // Log truncated response to help debug issues
    const preview = isPrivate ? '[hidden]' : text.substring(0, 200)
    console.error(`[Gemini] Failed to parse JSON response. Length: ${text.length}, Preview: ${preview}`)
    return null
  }
}

/**
 * Check if an error is retryable
 */
function isRetryableError(error: Error): boolean {
  const errorMessage = error.message
  return RETRYABLE_PATTERNS.some((pattern) => pattern.test(errorMessage))
}

/**
 * Generate content with retry and fallback logic
 * Handles both text-only and multimodal (text + image) prompts
 * Automatically falls back to alternative models on 404 errors
 */
export async function generateContent(
  prompt: string,
  image?: ImageData,
  options: GenerateContentOptions = {}
): Promise<GeminiResponse<string>> {
  if (!isGeminiConfigured) {
    return {
      success: false,
      error: 'Gemini API key not configured',
    }
  }

  // Build model list: active model first, then fallbacks (deduplicated)
  const activeModel = getActiveModel()
  const modelsToTry = [
    ...(options.preferredModels ?? []),
    activeModel,
    ...config.ai.fallbackModels.filter((m) => m !== activeModel),
  ].filter((model, index, models) => model && models.indexOf(model) === index)

  const maxRetries = config.ai.maxRetries
  const retryDelay = config.ai.retryDelayMs

  for (const modelName of modelsToTry) {
    const model = genAI.getGenerativeModel({ model: modelName })
    let lastError: Error | null = null

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        let result: GenerateContentResult

        if (image) {
          // Multimodal request (text + image)
          const imagePart: Part = {
            inlineData: {
              data: image.data,
              mimeType: image.mimeType,
            },
          }
          result = await model.generateContent([prompt, imagePart])
        } else {
          // Text-only request
          result = await model.generateContent(prompt)
        }

        // Success - cache working model
        setWorkingModel(modelName)

        return {
          success: true,
          data: result.response.text(),
          retries: attempt,
        }
      } catch (error) {
        lastError = error as Error

        // Model not found - try next model immediately
        if (isModelNotFoundError(lastError)) {
          console.warn(`[Gemini] Model ${modelName} not found, trying fallback...`)
          break
        }

        // Retryable error - exponential backoff
        if (isRetryableError(lastError) && attempt < maxRetries - 1) {
          const delay = retryDelay * Math.pow(2, attempt)
          console.warn(`[Gemini] Retry ${attempt + 1}/${maxRetries} in ${delay}ms`)
          await sleep(delay)
        } else if (!isRetryableError(lastError)) {
          // Non-retryable, non-model error - fail fast
          break
        }
      }
    }

    // If model not found, continue to next model
    if (lastError && isModelNotFoundError(lastError)) {
      continue
    }

    // Other errors - return failure
    if (lastError) {
      return {
        success: false,
        error: sanitizeErrorMessage(lastError.message),
        retries: maxRetries,
      }
    }
  }

  // All models failed
  return {
    success: false,
    error: 'All Gemini models unavailable',
    retries: config.ai.maxRetries,
  }
}

/**
 * Generate structured JSON content
 * Parses the response as JSON with type safety
 */
export async function generateJsonContent<T>(
  prompt: string,
  image?: ImageData,
  options: GenerateJsonOptions = {}
): Promise<GeminiResponse<T>> {
  const result = await generateContent(prompt, image)

  if (!result.success || !result.data) {
    return {
      success: false,
      error: result.error,
      retries: result.retries,
    }
  }

  const parsed = parseJsonResponse<T>(result.data, options)
  if (!parsed) {
    return {
      success: false,
      error: 'Failed to parse JSON response from Gemini',
      retries: result.retries,
    }
  }

  return {
    success: true,
    data: parsed,
    retries: result.retries,
  }
}

/**
 * Analyze image with vision capabilities
 * Convenience wrapper for image analysis tasks
 * Includes buffer validation for size and format
 */
export async function analyzeImage<T>(
  imageBuffer: Buffer,
  mimeType: string,
  prompt: string
): Promise<GeminiResponse<T>> {
  // Validate buffer before processing
  const validation = validateImageBuffer(imageBuffer, mimeType)
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
    }
  }

  const imageData: ImageData = {
    data: imageBuffer.toString('base64'),
    mimeType,
  }

  return generateJsonContent<T>(prompt, imageData)
}

/**
 * Analyze multiple images with vision capabilities
 * Used for multi-page document grouping analysis
 * Supports comparing multiple documents in a single API call
 */
export async function analyzeMultipleImages<T>(
  imageBuffers: Buffer[],
  mimeType: string,
  prompt: string
): Promise<GeminiResponse<T>> {
  if (!isGeminiConfigured) {
    return {
      success: false,
      error: 'Gemini API key not configured',
    }
  }

  if (imageBuffers.length === 0) {
    return {
      success: false,
      error: 'No images provided',
    }
  }

  // Validate all buffers
  for (let i = 0; i < imageBuffers.length; i++) {
    const validation = validateImageBuffer(imageBuffers[i], mimeType)
    if (!validation.valid) {
      return {
        success: false,
        error: `Image ${i} validation failed: ${validation.error}`,
      }
    }
  }

  // Build model list: active model first, then fallbacks
  const activeModel = getActiveModel()
  const modelsToTry = [
    activeModel,
    ...config.ai.fallbackModels.filter((m) => m !== activeModel),
  ]

  const maxRetries = config.ai.maxRetries
  const retryDelay = config.ai.retryDelayMs

  for (const modelName of modelsToTry) {
    const model = genAI.getGenerativeModel({ model: modelName })
    let lastError: Error | null = null

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        // Build parts array: prompt + all images
        const parts: Part[] = [
          { text: prompt },
          ...imageBuffers.map((buffer) => ({
            inlineData: {
              data: buffer.toString('base64'),
              mimeType,
            },
          })),
        ]

        const result = await model.generateContent(parts)

        // Success - cache working model
        setWorkingModel(modelName)

        const parsed = parseJsonResponse<T>(result.response.text())
        if (!parsed) {
          return {
            success: false,
            error: 'Failed to parse JSON response from Gemini',
            retries: attempt,
          }
        }

        return {
          success: true,
          data: parsed,
          retries: attempt,
        }
      } catch (error) {
        lastError = error as Error

        // Model not found - try next model
        if (isModelNotFoundError(lastError)) {
          console.warn(`[Gemini] Model ${modelName} not found, trying fallback...`)
          break
        }

        // Retryable error - exponential backoff
        if (isRetryableError(lastError) && attempt < maxRetries - 1) {
          const delay = retryDelay * Math.pow(2, attempt)
          console.warn(`[Gemini] Retry ${attempt + 1}/${maxRetries} in ${delay}ms`)
          await sleep(delay)
        } else if (!isRetryableError(lastError)) {
          break
        }
      }
    }

    if (lastError && isModelNotFoundError(lastError)) {
      continue
    }

    if (lastError) {
      return {
        success: false,
        error: sanitizeErrorMessage(lastError.message),
        retries: maxRetries,
      }
    }
  }

  return {
    success: false,
    error: 'All Gemini models unavailable',
    retries: config.ai.maxRetries,
  }
}

/**
 * Validate Gemini model availability with fallback
 * Tries primary model first, then fallbacks if 404
 * Non-blocking, caches result for health endpoint
 */
export async function validateGeminiModel(): Promise<{
  available: boolean
  model: string
  error?: string
}> {
  if (!isGeminiConfigured) {
    geminiValidationStatus = {
      available: false,
      model: config.ai.model,
      checkedAt: new Date(),
      error: 'API key not configured',
    }
    return geminiValidationStatus
  }

  // Build model list: primary first, then fallbacks
  const modelsToTry = [
    config.ai.model,
    ...config.ai.fallbackModels.filter((m) => m !== config.ai.model),
  ]

  for (const modelName of modelsToTry) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName })
      // Minimal test: count tokens (cheapest API call)
      await model.countTokens('test')

      // Success - set as working model
      setWorkingModel(modelName)

      geminiValidationStatus = {
        available: true,
        model: modelName,
        checkedAt: new Date(),
      }
      console.log(`[Gemini] Model validated: ${modelName}`)
      return geminiValidationStatus
    } catch (error) {
      const err = error instanceof Error ? error : new Error('Unknown error')

      // Model not found - try next fallback
      if (isModelNotFoundError(err)) {
        console.warn(`[Gemini] Model ${modelName} not found, trying fallback...`)
        continue
      }

      // Other error - stop trying
      geminiValidationStatus = {
        available: false,
        model: modelName,
        checkedAt: new Date(),
        error: err.message,
      }
      console.warn(`[Gemini] Model validation failed: ${err.message}`)
      return geminiValidationStatus
    }
  }

  // All models failed with 404
  geminiValidationStatus = {
    available: false,
    model: config.ai.model,
    checkedAt: new Date(),
    error: 'All Gemini models unavailable',
  }
  console.warn('[Gemini] All models validation failed')
  return geminiValidationStatus
}

/**
 * Get Gemini configuration and validation status for health endpoint
 */
export function getGeminiStatus(): {
  configured: boolean
  model: string
  activeModel: string
  fallbackModels: string[]
  available: boolean
  checkedAt: string | null
  error?: string
  maxRetries: number
  maxImageSizeMB: number
} {
  return {
    configured: isGeminiConfigured,
    model: config.ai.model,
    activeModel: getActiveModel(),
    fallbackModels: config.ai.fallbackModels,
    available: geminiValidationStatus.available,
    checkedAt: geminiValidationStatus.checkedAt?.toISOString() || null,
    error: geminiValidationStatus.error,
    maxRetries: config.ai.maxRetries,
    maxImageSizeMB: MAX_IMAGE_SIZE / 1024 / 1024,
  }
}
