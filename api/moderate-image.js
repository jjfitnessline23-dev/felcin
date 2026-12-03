// Felcin image moderation — real-time upload gate (Claude Haiku 4.5 vision).
//
// Runs server-side on Vercel so the API key is never exposed to the browser.
// The client (src/moderateImage.js) downscales the picked image to a small JPEG
// and POSTs it as base64; we ask Claude to classify it and return a decision.
//
// Response: { allowed: boolean, category: string, reason: string }
//
// FAIL-OPEN POLICY: if the key is missing or Claude errors/times out, we ALLOW
// the upload rather than block every user during an outage. Flip the two marked
// branches to `res.status(503)` to fail closed instead.
//
// Env required (Vercel → Project → Settings → Environment Variables):
//   ANTHROPIC_API_KEY   - Claude key (sk-ant-...)   (shared with /api/concierge)

import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-haiku-4-5';

const SYSTEM =
  "You are an image-safety classifier for Felcin, a fitness-first social app distributed on " +
  "the Apple App Store and Google Play. Decide whether an uploaded image is allowed to be " +
  "published.\n\n" +
  "BLOCK (allowed=false): exposed genitalia or anus; exposed female nipples/areola; sexual acts " +
  "or masturbation; sexually explicit or overtly suggestive posing; pornographic content; " +
  "graphic violence, gore or self-harm; hateful symbols; or clearly illegal content.\n\n" +
  "ALLOW (allowed=true): ordinary fitness, gym and workout photos, athletic wear, visible muscle, " +
  "swimwear/beach photos, selfies, food, scenery, and non-explicit lifestyle photos. Normal " +
  "fitness attire and shirtless gym photos are fine as long as they are not sexually explicit.\n\n" +
  "When unsure between a borderline-suggestive photo and a normal fitness photo, lean toward " +
  "ALLOW unless it is clearly sexual or shows prohibited nudity. Always answer by calling the " +
  "report tool.";

const TOOLS = [
  {
    name: 'report',
    description: 'Report the moderation decision for the image.',
    input_schema: {
      type: 'object',
      properties: {
        allowed: {
          type: 'boolean',
          description: 'true if the image is safe to publish; false if it violates the rules.',
        },
        category: {
          type: 'string',
          enum: ['ok', 'nudity', 'sexual', 'violence', 'gore', 'hate', 'illegal', 'other'],
          description: 'Best-fit category for the decision.',
        },
        reason: {
          type: 'string',
          description: 'Short, user-facing reason when blocked (empty when allowed).',
        },
      },
      required: ['allowed', 'category'],
    },
  },
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    // Not configured — fail OPEN. (Change to 503 to fail closed.)
    res.status(200).json({ allowed: true, category: 'ok', reason: '' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    if (!imageBase64) {
      res.status(400).json({ error: 'No image provided.' });
      return;
    }

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 300,
      system: SYSTEM,
      tools: TOOLS,
      tool_choice: { type: 'tool', name: 'report' },
      messages: [
        {
          role: 'user',
          content: [
            // The client always re-encodes to JPEG before sending.
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
            { type: 'text', text: 'Classify this image and call the report tool.' },
          ],
        },
      ],
    });

    const tool = response.content.find((b) => b.type === 'tool_use');
    const out = tool?.input || { allowed: true, category: 'ok', reason: '' };
    res.status(200).json({
      allowed: out.allowed !== false,
      category: out.category || 'ok',
      reason: out.reason || '',
    });
  } catch (err) {
    console.error('moderate-image error', err?.message || err);
    // Fail OPEN on any error so an outage never blocks all uploads. (Change to 503 to fail closed.)
    res.status(200).json({ allowed: true, category: 'ok', reason: '' });
  }
}
