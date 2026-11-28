/**
 * Hard limits shared by client and server. The server is authoritative;
 * the client uses the same values only to give earlier feedback.
 */
export const LIMITS = {
  learnerMessageMaxChars: 1000,
  characterMessageMaxChars: 2000,
  historyMaxMessages: 60,
  requestBodyMaxBytes: 64 * 1024,
  /** Studio requests carry a whole simulation definition (and, for rehearsals, a transcript). */
  studioRequestBodyMaxBytes: 384 * 1024,
  /** Knowledge requests carry extracted text (up to 150,000 characters) as JSON. */
  knowledgeRequestBodyMaxBytes: 1024 * 1024,
} as const;
