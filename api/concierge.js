// Felcin Concierge — in-app AI assistant (Claude Opus 4.8).
//
// Runs server-side on Vercel so the system prompt, knowledge base and API key are
// never exposed to the browser. The client (src/Concierge.js) POSTs the running
// chat transcript; we prepend Felcin's knowledge, let Claude answer, and give it a
// single tool to hand anything it can't resolve to a human (emailed to the team).
//
// Env required (Vercel → Project → Settings → Environment Variables):
//   ANTHROPIC_API_KEY   - Claude key (sk-ant-...)
//   RESEND_API_KEY      - transactional email (optional; escalation degrades gracefully)
//   ESCALATION_EMAIL    - where tickets go (defaults to johnjeannis@gmail.com)

import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-4-8';
const MAX_TOOL_ROUNDS = 4;
const MAX_HISTORY = 24; // keep the request bounded

// Server-side only. The client cannot change who the assistant is or what it knows.
const SYSTEM_PROMPT =
  "You are the Felcin Concierge — the friendly in-app assistant for Felcin, a fitness-first " +
  "creator social network (web app + iOS/Android). Help members with how the app works, " +
  "creator earnings, their account, safety, and general fitness-community questions. " +
  "Be warm, concise and practical. Use short paragraphs or tight bullet points. " +
  "Never invent account-specific facts (balances, payout dates, another user's data) — if a " +
  "request needs human/account action (refunds, payout problems, reports of abuse, account " +
  "recovery, bugs), call escalate_to_human with a clear summary. Never ask for passwords or " +
  "full card numbers. If asked something off-topic or unsafe, gently steer back to Felcin.";

const KNOWLEDGE = `
FELCIN — WHAT IT IS
- A fitness-focused creator social platform at felcin.com. Members post workouts, photos,
  videos/reels and stories, follow each other, message, and support creators.
- Available on the web and as native iOS & Android apps.

CORE FEATURES
- Feed: post text, photos and videos. Reels and Stories are supported.
- Profiles & following: each member has a profile; follow others to see their posts.
- Explore: discover creators and trending content.
- Messages: direct messages between members.
- Run Map: GPS workout tracking that draws your route/run on a live map.
- Workout streaks: keep a daily streak going; shown on your home banner and profile.

CREATOR MONETIZATION
- Creator badge: a verification badge creators can get (handled via Stripe).
- Subscriptions & pay-per-view (PPV): creators can charge for premium content.
- Tips / gifts: fans can tip or send gifts to creators.
- Earnings: creators have an earnings balance and can get paid out (Stripe). If a member
  asks about a specific balance, payout timing, or a missing payment, ESCALATE — do not guess.

ACCOUNT & SAFETY
- Sign in with email/password (and native Google/Apple on the apps).
- Members must accept the Terms & Privacy policy and meet the minimum age.
- Felcin actively moderates content; nudity/abuse can lead to removal or suspension.
- Report problems (harassment, stolen content, a suspended account you think is a mistake,
  a bug, or anything involving money) → ESCALATE to the team.

COMMON "HOW DO I" ANSWERS
- Post: use the composer at the top of the Feed ("What's on your mind?"), attach a video with
  the Video button, then Post.
- Become a creator / get verified: look for the creator badge flow in your profile/settings.
- Track a run: open the Run Map and start tracking — it records your route via GPS.
- Sign out: the Sign out button at the bottom of the left sidebar.
`.trim();

const TOOLS = [
  {
    name: 'escalate_to_human',
    description:
      "Hand this conversation to the Felcin team when the member needs human or account action " +
      "(refund, payout/earnings problem, account recovery, report of abuse/stolen content, a bug, " +
      "or anything you cannot resolve from the knowledge above). Summarize the issue clearly.",
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: "One-paragraph summary of the member's issue and what they want." },
        category: {
          type: 'string',
          enum: ['payments', 'account', 'safety', 'bug', 'content', 'other'],
          description: 'Best-fit category.',
        },
      },
      required: ['summary', 'category'],
    },
  },
];

async function sendEscalationEmail({ summary, category, userEmail }) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ESCALATION_EMAIL || 'johnjeannis@gmail.com';
  if (!key) return false; // no email configured — reply still tells the user it's logged
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // Resend requires a verified sending domain; trimblhq.com is verified. These are
        // internal alerts to the team only, so the From domain is cosmetic. Override via env.
        from: process.env.ESCALATION_FROM || 'Felcin Concierge <concierge@trimblhq.com>',
        to: [to],
        subject: `[Felcin Concierge] ${category} — needs attention`,
        text:
          `A Felcin member asked the Concierge for help it couldn't fully resolve.\n\n` +
          `Category: ${category}\n` +
          `Member: ${userEmail || 'unknown (not signed in?)'}\n\n` +
          `Summary:\n${summary}\n`,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(500).json({ error: 'Assistant not configured' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const incoming = Array.isArray(body.messages) ? body.messages : [];
    const userEmail = typeof body.userEmail === 'string' ? body.userEmail.slice(0, 200) : '';

    // Sanitize + bound the transcript coming from the browser.
    let messages = incoming
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'Expected a user message.' });
      return;
    }

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    let escalated = false;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 1024,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        system: [
          {
            type: 'text',
            text: `${SYSTEM_PROMPT}\n\n--- FELCIN KNOWLEDGE ---\n${KNOWLEDGE}`,
            cache_control: { type: 'ephemeral' }, // stable prefix → cheap on every turn
          },
        ],
        tools: TOOLS,
        messages,
      });

      if (response.stop_reason === 'tool_use') {
        messages.push({ role: 'assistant', content: response.content });
        const toolResults = [];
        for (const block of response.content) {
          if (block.type !== 'tool_use') continue;
          if (block.name === 'escalate_to_human') {
            await sendEscalationEmail({ ...block.input, userEmail });
            escalated = true;
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: 'Escalated to the Felcin team. Tell the member it has been passed on and someone will follow up.',
            });
          } else {
            toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: 'Unknown tool.', is_error: true });
          }
        }
        messages.push({ role: 'user', content: toolResults });
        continue; // let Claude phrase the final reply
      }

      const reply = response.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      res.status(200).json({ reply: reply || "I'm here to help — could you rephrase that?", escalated });
      return;
    }

    res.status(200).json({
      reply: "I've passed this to the Felcin team — they'll follow up with you.",
      escalated: true,
    });
  } catch (err) {
    console.error('concierge error', err?.message || err);
    res.status(500).json({ error: "The assistant is unavailable right now. Please try again shortly." });
  }
}
