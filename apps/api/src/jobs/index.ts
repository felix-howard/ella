/**
 * Background Jobs Index
 * Exports all Inngest functions for registration
 */

export { classifyDocumentJob } from './classify-document'
export { notifyStaffOnUploadJob } from './notify-staff-upload'
export { notifyAdminStaffChatJob } from './notify-admin-staff-chat'
export { detectMultiPageJob } from './detect-multi-page'
export { groupDocumentsBatchJob } from './group-documents-batch'
export { deleteExpiredIdentityDocsJob } from './delete-expired-identity-docs'
export { createClientDriveStructureJob } from './create-client-drive-structure'
export { processTipSmsJob } from './process-tip-sms'
export { sendTipRemindersJob } from './send-tip-reminders'
