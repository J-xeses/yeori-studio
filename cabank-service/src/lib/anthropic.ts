import Anthropic from '@anthropic-ai/sdk'

let _client: Anthropic | null = null

// 빌드 타임에는 ANTHROPIC_API_KEY가 없을 수 있어 지연 생성한다.
export function getAnthropic(): Anthropic {
  if (!_client) _client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
  return _client
}

export const IMAGE_TO_PROMPT_INSTRUCTIONS = `You are a professional prompt engineer for AI image generation.
Analyze the attached photo and write ONE detailed English prompt that would let an AI image
generator reproduce the same photo as closely as possible. Cover, in order:
1. Subject (appearance, expression, pose)
2. Outfit / styling details
3. Location / background details
4. Lighting (time of day, light sources, quality of light)
5. Camera (angle, framing, focus, photographic style)
Write it as a single flowing descriptive paragraph, not a list. Do not mention real names,
brands, or identify any real person. Output only the prompt text, nothing else.`
