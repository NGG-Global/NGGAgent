/**
 * A valid evaluator answer (Phase 8 format) for fake providers in API tests: every criterion
 * is assessed with the given score and quotes the first participant message word for word,
 * read from the transcript in the request, so it passes quotation verification.
 */
export function evaluatorReply(
  messages: readonly { role: string; content: string }[],
  criteriaIds: readonly string[],
  score: number,
): string {
  const payload = JSON.parse(messages.at(-1)?.content ?? '{}') as {
    transcript?: { n: number; speaker: string; text: string }[];
  };
  const first = payload.transcript?.find((message) => message.speaker === 'learner');
  return JSON.stringify({
    criteria: criteriaIds.map((criterionId) => ({
      criterionId,
      assessable: first !== undefined,
      score: first ? score : null,
      evidence: first ? [{ n: first.n, quote: first.text }] : [],
      explanation: 'הסבר.',
    })),
    criticalMistakes: [],
    strengths: [],
    improvements: [],
    alternatives: [],
    nextSteps: [],
    limitations: [],
    summary: 'סיכום.',
  });
}
