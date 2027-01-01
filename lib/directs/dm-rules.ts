import { createHmac, timingSafeEqual } from "node:crypto";

export type Trigger = "comment" | "story" | "dm";
/** Regras puras das respostas automaticas no direct. */
export type Rule = {
  id: number; trigger: Trigger; keyword: string; media_id: string; dm: string; reply: string;
  button_title: string; button_url: string; typos: number; active: number;
};
/** Um comentário, resposta a Story ou mensagem recebida. */
export type Incoming = {
  id: string; trigger: Trigger; text: string; fromId: string; username: string; mediaId: string; ownerId: string;
};

const norm = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Uma letra trocada, faltando ou sobrando. */
function oneOff(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const skipA = a.length >= b.length ? 1 : 0;
  const skipB = b.length >= a.length ? 1 : 0;
  return a.slice(i + skipA) === b.slice(i + skipB);
}

/** keyword: lista separada por vírgulas, ou "*" para qualquer texto. */
function hits(rule: Rule, text: string) {
  if (rule.keyword.trim() === "*") return true;
  const words = text.split(" ");
  return rule.keyword.split(",").map(norm).filter(Boolean).some(
    (k) => ` ${text} `.includes(` ${k} `) || (!!rule.typos && k.length >= 5 && words.some((w) => oneOff(w, k))),
  );
}

/** Prioridade: regra de um post específico, depois palavra-chave, por último "qualquer texto". */
export function matchRule(rules: Rule[], c: Incoming): Rule | undefined {
  const text = norm(c.text);
  const score = (r: Rule) => (r.media_id ? 2 : 0) + (r.keyword.trim() === "*" ? 0 : 1);
  return rules
    .filter((r) => r.active && r.trigger === c.trigger && (!r.media_id || r.media_id === c.mediaId) && hits(r, text))
    .sort((a, b) => score(b) - score(a))[0];
}

/** Comentários (entry[].field ou entry[].changes[]) e mensagens (entry[].messaging[]). */
export function parseIncoming(body: any): Incoming[] {
  if (body?.object !== "instagram") return [];
  const out: Incoming[] = [];
  for (const entry of body.entry ?? []) {
    const ownerId = String(entry.id ?? "");
    for (const change of entry.changes ?? [entry]) {
      const v = change.value;
      const id = v?.id ?? v?.comment_id;
      if (change.field !== "comments" || !v?.from?.id || !id) continue;
      out.push({
        id: String(id), trigger: "comment", text: String(v.text ?? ""), fromId: String(v.from.id),
        username: String(v.from.username ?? ""), mediaId: String(v.media?.id ?? ""), ownerId,
      });
    }
    for (const m of entry.messaging ?? []) {
      // is_echo é mensagem enviada por você: responder a ela criaria um laço.
      if (!m.message?.mid || !m.sender?.id || m.message.is_echo) continue;
      const story = m.message.reply_to?.story;
      out.push({
        id: String(m.message.mid), trigger: story ? "story" : "dm", text: String(m.message.text ?? ""),
        fromId: String(m.sender.id), username: "", mediaId: String(story?.id ?? ""), ownerId,
      });
    }
  }
  return out;
}

/** Marca o link do botao para a venda aparecer atribuida ao direct. UTMs que ja existem ficam. */
export function taggedUrl(raw: string, campaign: string) {
  const url = new URL(raw)
  const tags = { utm_source: 'ig_direct', utm_medium: 'direct', utm_campaign: norm(campaign).replace(/ /g, '-') || 'direct' }
  for (const [k, v] of Object.entries(tags)) if (!url.searchParams.has(k)) url.searchParams.set(k, v)
  return url.href
}

/** Versoes separadas por uma linha "---". Na resposta publica, sem nenhum "---", vale uma por linha. */
export const dmVariants = (dm: string) => dm.split(/^[ \t]*-{3,}[ \t]*$/m).map((v) => v.trim()).filter(Boolean)
export const replyVariants = (reply: string) =>
  /^[ \t]*-{3,}[ \t]*$/m.test(reply) ? dmVariants(reply) : reply.split('\n').map((v) => v.trim()).filter(Boolean)

/** Sorteia uma versao, para nao repetir sempre o mesmo texto. */
export const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)] ?? ''

export const fillName = (text: string, username: string) =>
  text.replaceAll('{usuario}', username ? `@${username}` : '').replace(/ {2,}/g, ' ').trim()

export function buildMessage(rule: Rule, username: string) {
  const text = pick(dmVariants(rule.dm)).replaceAll("{usuario}", username ? `@${username}` : "").replace(/ {2,}/g, " ").trim();
  if (!rule.button_url || !rule.button_title) return { text };
  return {
    attachment: {
      type: "template",
      payload: {
        template_type: "button", text,
        buttons: [{ type: "web_url", url: taggedUrl(rule.button_url, rule.keyword.split(',')[0]), title: rule.button_title }],
      },
    },
  };
}

export function validSignature(raw: string, header: string | null, secret: string | undefined) {
  if (!header || !secret) return false;
  const expected = Buffer.from("sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
