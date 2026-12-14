// Talking Head speaks its text verbatim. These labels mean a directing prompt
// was sent in place of the spoken words.

const DIRECTING_PROMPT = /spoken script|say exactly|do not speak|performance and visual direction/i;

export function talkingHeadTranscriptError(text: string): string | undefined {
  if (!DIRECTING_PROMPT.test(text)) return undefined;
  return 'talking-head "prompt" must be the spoken transcript only, the exact words the character says. Remove labels such as "Spoken script" and any camera, lighting, or performance notes.';
}
