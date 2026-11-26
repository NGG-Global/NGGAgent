/**
 * Hard limits shared by client and server. The server is authoritative;
 * the client uses the same values only to give earlier feedback.
 */
export const LIMITS = {
  learnerMessageMaxChars: 1000,
  characterMessageMaxChars: 2000,
  historyMaxMessages: 60,
  requestBodyMaxBytes: 64 * 1024,
} as const;
