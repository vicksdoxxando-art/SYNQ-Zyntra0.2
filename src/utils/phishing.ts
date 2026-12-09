export interface ParsedLinkSegment {
  type: 'text' | 'link';
  value: string;
  url?: string;
  domain?: string;
  isShortener?: boolean;
  riskLevel?: 'safe' | 'caution' | 'high';
  reasons?: string[];
}

const SHORTENER_DOMAINS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'is.gd',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'goo.gl',
  'ow.ly',
  'tiny.cc',
  'rebrand.ly',
  'v.gd',
  't.ly',
  's.id',
  'buff.ly',
  'adf.ly',
  'grabify.link',
  'iplogger.org',
  'iplogger.com',
  'blasze.tk',
  'cur.lv',
  'shrtco.de',
  'u.to',
]);

const HIGH_RISK_TRACKER_DOMAINS = new Set([
  'grabify.link',
  'iplogger.org',
  'iplogger.com',
  'blasze.tk',
]);

const RISKY_TLDS = ['.tk', '.ml', '.ga', '.cf', '.gq', '.zip', '.mov', '.click', '.top', '.xyz'];

const PHISHING_KEYWORDS = [
  'login',
  'signin',
  'verify',
  'verificacao',
  'wallet',
  'seed',
  'airdrop',
  'claim',
  'resgate',
  'suporte',
  'support',
  'pix',
  'premio',
  'nitro',
  'steam',
  'binance',
  'metamask',
  'nubank',
];

const TOKEN_URL_REGEX =
  /((?:https?:\/\/|www\.)[^\s<>"'`]+|(?:[a-z0-9-]+\.)+(?:ly|co|gd|gy|at|gl|cc|to|de|link|org|com|net|io|app|br|xyz|top|click|tk|ml|gq)(?:\/[^\s<>"'`]*)?)/gi;

function stripTrailingPunctuation(raw: string): { core: string; trailing: string } {
  let core = raw;
  let trailing = '';
  while (core.length > 1 && /[),.;!?\]"']$/.test(core)) {
    trailing = core.slice(-1) + trailing;
    core = core.slice(0, -1);
  }
  return { core, trailing };
}

export function analyzeUrlRisk(rawToken: string): {
  safeHref: string | null;
  domain: string;
  isShortener: boolean;
  riskLevel: 'safe' | 'caution' | 'high';
  reasons: string[];
} {
  const trimmed = rawToken.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        safeHref: null,
        domain: '',
        isShortener: false,
        riskLevel: 'high',
        reasons: ['Protocolo inválido'],
      };
    }

    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const reasons: string[] = [];
    let score = 0;

    const isShortener =
      SHORTENER_DOMAINS.has(host) ||
      Array.from(SHORTENER_DOMAINS).some((d) => host.endsWith(`.${d}`));

    if (HIGH_RISK_TRACKER_DOMAINS.has(host)) {
      reasons.push('Domínio conhecido por captura de IP ou redirecionamento malicioso');
      score += 3;
    } else if (isShortener) {
      reasons.push('Link encurtado oculta o destino final');
      score += 2;
    }

    if (parsed.username || parsed.password || candidate.includes('@') && parsed.pathname.indexOf('@') === -1) {
      reasons.push('Contém "@" no endereço, técnica comum para mascarar o domínio real');
      score += 3;
    }

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
      reasons.push('Aponta diretamente para endereço IP em vez de domínio verificado');
      score += 3;
    }

    if (host.includes('xn--')) {
      reasons.push('Domínio internacionalizado (Punycode) pode imitar marcas conhecidas');
      score += 2;
    }

    if (parsed.protocol === 'http:') {
      reasons.push('Conexão sem criptografia HTTPS');
      score += 1;
    }

    const hasRiskyTld = RISKY_TLDS.some((tld) => host.endsWith(tld));
    const lowerAll = `${host}${parsed.pathname}${parsed.search}`.toLowerCase();
    const hasPhishKeyword = PHISHING_KEYWORDS.some((kw) => lowerAll.includes(kw));

    if (hasRiskyTld && hasPhishKeyword) {
      reasons.push('Combinação suspeita de extensão incomum e termos de verificação/carteira');
      score += 2;
    } else if (hasRiskyTld) {
      reasons.push('Extensão de domínio frequentemente usada em campanhas de phishing');
      score += 1;
    } else if (hasPhishKeyword && host.split('.').length >= 3) {
      reasons.push('Subdomínio com palavras-chave sensíveis (login, prêmio ou carteira)');
      score += 1;
    }

    const riskLevel: 'safe' | 'caution' | 'high' =
      score >= 3 ? 'high' : score >= 1 ? 'caution' : 'safe';

    return {
      safeHref: parsed.toString(),
      domain: parsed.hostname.toLowerCase(),
      isShortener,
      riskLevel,
      reasons,
    };
  } catch {
    return {
      safeHref: null,
      domain: '',
      isShortener: false,
      riskLevel: 'high',
      reasons: ['URL malformada'],
    };
  }
}

export function parseMessageWithAntiPhishing(text: string): ParsedLinkSegment[] {
  if (!text) return [];
  const segments: ParsedLinkSegment[] = [];
  let lastIndex = 0;
  TOKEN_URL_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_URL_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawMatched = match[0];

    // Skip if preceded by '@' (likely email or mention handle)
    if (start > 0 && text[start - 1] === '@') {
      continue;
    }

    const { core, trailing } = stripTrailingPunctuation(rawMatched);
    const analysis = analyzeUrlRisk(core);

    if (!analysis.safeHref) {
      continue;
    }

    if (start > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, start) });
    }

    segments.push({
      type: 'link',
      value: core,
      url: analysis.safeHref,
      domain: analysis.domain,
      isShortener: analysis.isShortener,
      riskLevel: analysis.riskLevel,
      reasons: analysis.reasons,
    });

    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }

    lastIndex = start + rawMatched.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  if (segments.length === 0) {
    segments.push({ type: 'text', value: text });
  }

  return segments;
}
