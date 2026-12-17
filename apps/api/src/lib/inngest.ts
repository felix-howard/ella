/**
 * Inngest Client Singleton
 * Durable background job processing for document classification
 */

import { Inngest } from 'inngest'
import type { ClientDriveInputSnapshot, ClientDriveStructureCreateInput } from '@ella/shared'

/**
 * Event payload for document upload
 * Triggered when a new document is uploaded and needs classification
 */
export type DocumentUploadedEvent = {
  data: {
    rawImageId: string
    caseId: string
    r2Key: string
    mimeType: string
    uploadedAt: string
  }
}

/**
 * Event payload for classification completion
 * Used to notify frontend of classification results
 * @phase Phase 05 - Real-time Updates
 */
export type ClassificationCompleteEvent = {
  data: {
    rawImageId: string
    caseId: string
    docType: string | null
    confidence: number
    status: 'success' | 'failed' | 'needs_review'
    errorMessage?: string
  }
}

/**
 * Event payload for document classified
 * Triggers multi-page detection job
 * @phase Phase 03 - Multi-Page Detection
 */
export type DocumentClassifiedEvent = {
  data: {
    rawImageId: string
    caseId: string
  }
}

/**
 * Event payload for batch document grouping
 * Triggered manually via API endpoint
 * @phase Manual Document Grouping Refactor
 */
export type DocumentGroupBatchEvent = {
  data: {
    caseId: string
    forceRegroup?: boolean
    triggeredBy?: string // staffId who triggered
  }
}

/**
 * Event payload for staff sending a message to a client
 * Triggers chat monitoring notification to subscribed admins
 */
export type StaffMessageSentEvent = {
  data: {
    staffId: string
    staffName: string
    caseId: string
    clientName: string
    staffCaseKey: string // `${staffId}-${caseId}` for batch grouping
    type?: 'message' | 'call' // defaults to 'message'
  }
}

/**
 * Event payload for asynchronous Google Drive client folder creation.
 */
export type ClientDriveStructureCreateEvent = {
  data: {
    organizationId: string
    clientId: string
    actorStaffId: string | null
    payload: ClientDriveStructureCreateInput
    rowId: string
    rowUpdatedAt: string
    inputSnapshot: Pick<ClientDriveInputSnapshot, 'folderName' | 'ssnLast4' | 'state' | 'entityLabel'>
  }
}

/**
 * Event payload for a text to the tip number, already stored in TipSmsMessage.
 * Carries no phone number, name or text.
 */
export type TipSmsReceivedEvent = {
  data: {
    messageId: string
    /** Hash of organization and phone, so that texts of one phone are handled in order */
    phoneKey: string
  }
}

/**
 * Event map for type-safe event handling
 */
export type Events = {
  'document/uploaded': DocumentUploadedEvent
  'document/classification.complete': ClassificationCompleteEvent
  'document/classified': DocumentClassifiedEvent
  'document/group-batch': DocumentGroupBatchEvent
  'message/staff-sent': StaffMessageSentEvent
  'client/drive-structure.create': ClientDriveStructureCreateEvent
  'tip-sms/received': TipSmsReceivedEvent
}

/**
 * Inngest client singleton
 * Event key required to send events to Inngest cloud
 */
export const inngest = new Inngest({
  id: 'ella',
  eventKey: process.env.INNGEST_EVENT_KEY,
})
