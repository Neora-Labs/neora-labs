import { defaultLocale, isLocale } from "@/i18n/config";
import { getMessages } from "@/i18n/get-messages";
import {
  countUserTurns,
  MAX_CHAT_TURNS,
  parseChatHistory,
  runBriefChatTurn,
  sanitizePartialAnswers,
} from "@/lib/brief-agent";
import { isMarket } from "@/lib/market";
import { clientIp, consumeRateLimit, type RateLimit } from "@/lib/rate-limit";

/** A full conversation is at most 20 turns, so this leaves room for one and a half. */
const CHAT_RATE: RateLimit = { limit: 30, windowMs: 10 * 60 * 1000 };
/** Caps what one request can send to the model, agent messages included. */
const MAX_BODY_BYTES = 32 * 1024;

export async function POST(request: Request) {
  const rate = consumeRateLimit(`chat:${clientIp(request)}`, CHAT_RATE);
  if (!rate.ok) {
    return guidedFallback(429, { "Retry-After": String(rate.retryAfterSeconds) });
  }

  const fallback = getMessages(defaultLocale);
  let payload: unknown;

  try {
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) {
      return guidedFallback(413);
    }
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return Response.json({ error: fallback.brief.invalidJson }, { status: 400 });
  }

  if (!isRecord(payload)) {
    return Response.json({ error: fallback.brief.invalidPayload }, { status: 400 });
  }

  const requested = typeof payload.locale === "string" ? payload.locale : null;
  const locale = isLocale(requested) ? requested : defaultLocale;
  const messages = getMessages(locale);
  if (!isMarket(payload.market)) {
    return Response.json({ error: messages.brief.invalidPayload }, { status: 400 });
  }
  const market = payload.market;
  const history = parseChatHistory(payload.messages);
  if (history === null) {
    return Response.json({ error: messages.brief.invalidPayload }, { status: 400 });
  }

  if (countUserTurns(history) > MAX_CHAT_TURNS) {
    return Response.json({
      fallback: true,
      reply: null,
      answers: sanitizePartialAnswers(payload.answers, messages),
      clarifyField: null,
      report: null,
    });
  }

  const answers = sanitizePartialAnswers(payload.answers, messages);

  try {
    const turn = await runBriefChatTurn({
      locale,
      market,
      history,
      answers,
      catalog: messages,
    });
    return Response.json(turn);
  } catch {
    return Response.json({
      fallback: true,
      reply: null,
      answers,
      clarifyField: null,
      report: null,
    });
  }
}

/** The client keeps its own answers and moves on to the guided questions, so nobody gets stuck. */
function guidedFallback(status: 413 | 429, headers?: HeadersInit) {
  return Response.json(
    { fallback: true, reply: null, answers: {}, clarifyField: null, report: null },
    { status, headers },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
