import { useState } from 'react';
import {
  Building2,
  Check,
  Cookie,
  FileText,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { getBrandName } from '@/store';

export const COOKIE_CONSENT_KEY = 'synq_cookie_consent_v1';

export interface CookiePreferences {
  essential: true;
  analytics: boolean;
  thirdPartyEmbeds: boolean;
  decidedAt: number;
}

export function readCookiePreferences(): CookiePreferences | null {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookiePreferences>;
    return {
      essential: true,
      analytics: Boolean(parsed.analytics),
      thirdPartyEmbeds: parsed.thirdPartyEmbeds !== false,
      decidedAt: Number(parsed.decidedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export function saveCookiePreferences(prefs: Omit<CookiePreferences, 'essential' | 'decidedAt'>): CookiePreferences {
  const full: CookiePreferences = {
    essential: true,
    analytics: Boolean(prefs.analytics),
    thirdPartyEmbeds: Boolean(prefs.thirdPartyEmbeds),
    decidedAt: Date.now(),
  };
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(full));
  } catch {
    // ignore storage limits
  }
  return full;
}

interface LegalComplianceModalProps {
  open: boolean;
  onClose: () => void;
  onPreferencesSaved?: (prefs: CookiePreferences) => void;
}

export function LegalComplianceModal({
  open,
  onClose,
  onPreferencesSaved,
}: LegalComplianceModalProps) {
  const brand = getBrandName();
  const existing = readCookiePreferences();
  const [section, setSection] = useState<'privacy' | 'terms' | 'cookies' | 'compliance'>('privacy');
  const [analytics, setAnalytics] = useState<boolean>(() => existing?.analytics ?? false);
  const [thirdPartyEmbeds, setThirdPartyEmbeds] = useState<boolean>(
    () => existing?.thirdPartyEmbeds ?? true
  );
  const [savedBanner, setSavedBanner] = useState(false);

  const persistPrefs = (nextAnalytics: boolean, nextEmbeds: boolean) => {
    const saved = saveCookiePreferences({
      analytics: nextAnalytics,
      thirdPartyEmbeds: nextEmbeds,
    });
    setAnalytics(saved.analytics);
    setThirdPartyEmbeds(saved.thirdPartyEmbeds);
    setSavedBanner(true);
    onPreferencesSaved?.(saved);
    window.setTimeout(() => setSavedBanner(false), 1800);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Central Legal, Privacidade & LGPD"
      maxHeight="90dvh"
      zIndexClass="z-[95]"
    >
      <div className="space-y-4 p-4 pb-8 text-xs leading-relaxed text-text-2">
        {/* Identificação da Operação / Empresa (Item 16) */}
        <div className="liquid-glass rounded-2xl p-3.5 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 size={16} className="shrink-0 text-up" />
              <div>
                <div className="text-xs font-bold tracking-wide text-white">
                  GESTOR OF · M2 DIGITAN
                </div>
                <div className="text-[11px] text-text-2">
                  Operadora digital responsável pela plataforma {brand}
                </div>
              </div>
            </div>
            <span className="rounded-lg bg-up/15 px-2 py-0.5 text-[10px] font-semibold text-up">
              LGPD &amp; Marco Civil
            </span>
          </div>
        </div>

        {/* Sub-abas acessíveis pelo teclado */}
        <div
          role="tablist"
          aria-label="Seções de privacidade e termos"
          className="grid grid-cols-4 gap-1 rounded-xl bg-surface-2 p-1 hairline"
        >
          {(
            [
              { id: 'privacy', label: 'Privacidade', icon: ShieldCheck },
              { id: 'terms', label: 'Termos', icon: FileText },
              { id: 'cookies', label: 'Cookies', icon: Cookie },
              { id: 'compliance', label: 'Direitos', icon: Scale },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(item.id)}
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition touch-manipulation ${
                  active ? 'bg-white text-black' : 'text-text-2 hover:text-white'
                }`}
              >
                <Icon size={12} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {section === 'privacy' && (
          <div className="space-y-3">
            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">1. Política de Privacidade (GESTOR OF / M2 DIGITAN)</h3>
              <p>
                A <strong className="text-white">GESTOR OF</strong> e a <strong className="text-white">M2 DIGITAN</strong> tratam seus dados pessoais com transparência e segurança para operar o ecossistema {brand} (contas, perfis, chats, chamadas em tempo real e preferências). Nunca vendemos dados pessoais a terceiros.
              </p>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">6. Consentimento nos Formulários</h3>
              <p>
                Todo cadastro, formulário ou ativação de recurso opcional coleta consentimento explícito e revogável. Você pode revisar ou revogar permissões de cookies, embeds e notificações a qualquer momento nesta central ou nas Configurações.
              </p>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">7. Apenas os Dados Necessários (Minimização)</h3>
              <p>
                Coletamos exclusivamente os dados indispensáveis para autenticação e funcionamento da conta (nome de exibição, @usuário, e-mail e mídia publicada por você). A remoção automática de metadados EXIF/GPS de imagens é ativada por padrão para sua proteção.
              </p>
            </section>
          </div>
        )}

        {section === 'terms' && (
          <div className="space-y-3">
            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">2. Termos de Uso</h3>
              <p>
                Ao utilizar o {brand}, administrado por <strong className="text-white">GESTOR OF / M2 DIGITAN</strong>, você concorda em manter conduta lícita, respeitar direitos autorais e não publicar spam, assédio, fraudes ou conteúdo ilegal. Contas que violarem os termos estão sujeitas a aviso, suspensão ou banimento permanente.
              </p>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">5. Política de Reembolso</h3>
              <p>
                Os recursos sociais, Cinema, Chat e Ligações do {brand} são oferecidos gratuitamente. Caso venham a existir assinaturas digitais ou serviços pagos futuros operados pela GESTOR OF / M2 DIGITAN, aplica-se o direito de arrependimento e reembolso integral em até 7 (sete) dias corridos, conforme o Art. 49 do Código de Defesa do Consumidor (CDC).
              </p>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">15. Sem Avaliações Falsas</h3>
              <p>
                Não exibimos avaliações fabricadas, depoimentos fictícios nem números artificiais de usuários ou notas inventadas. Todas as contagens de votos, curtidas e seguidores refletem apenas interações reais de contas registradas.
              </p>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">17. Direito das Imagens &amp; Conteúdo</h3>
              <p>
                Você mantém a titularidade das fotos e vídeos que envia, concedendo licença limitada apenas para exibição na plataforma. Pôsteres, prévias e fluxos de mídia exibidos na aba Cinema e Explorar utilizam fontes públicas, catálogos abertos ou embeds oficiais com atribuição ao provedor original.
              </p>
            </section>
          </div>
        )}

        {section === 'cookies' && (
          <div className="space-y-3">
            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">3. Política e 4. Aviso de Cookies</h3>
              <p>
                Cookies e armazenamentos locais essenciais são usados exclusivamente para manter sua sessão ativa, segurança (PIN/2FA) e sincronização entre dispositivos. Abaixo você controla opcionais como analytics e embeds de terceiros.
              </p>
            </section>

            <div className="space-y-2.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-white">Cookies Essenciais de Sessão</div>
                  <div className="text-[11px] text-text-3">Sempre ativos para login e sincronização segura</div>
                </div>
                <span className="rounded-lg bg-up/15 px-2 py-0.5 text-[10px] font-semibold text-up">
                  Obrigatório
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 hairline-t">
                <div>
                  <div className="font-semibold text-white">8. Rastreamento de Analytics</div>
                  <div className="text-[11px] text-text-3">Telemetria agregada de estabilidade e desempenho (sem venda de dados)</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={analytics}
                  aria-label="Alternar rastreamento de analytics"
                  onClick={() => setAnalytics((v) => !v)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                    analytics ? 'bg-up' : 'bg-surface-3'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                      analytics ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 hairline-t">
                <div>
                  <div className="font-semibold text-white">9. Embeds de Terceiros</div>
                  <div className="text-[11px] text-text-3">YouTube, players de streaming no Cinema e prévias Spotify/iTunes</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={thirdPartyEmbeds}
                  aria-label="Alternar embeds de terceiros"
                  onClick={() => setThirdPartyEmbeds((v) => !v)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                    thirdPartyEmbeds ? 'bg-up' : 'bg-surface-3'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
                      thirdPartyEmbeds ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {savedBanner && (
              <div role="status" className="flex items-center gap-1.5 rounded-xl bg-up/15 px-3 py-2 text-[11px] font-semibold text-up">
                <Check size={13} /> Preferências de privacidade e cookies salvas.
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => persistPrefs(false, true)}
                className="liquid-glass-btn min-h-[44px] rounded-xl px-3 text-xs font-semibold text-white"
              >
                Apenas Essenciais
              </button>
              <button
                type="button"
                onClick={() => persistPrefs(analytics, thirdPartyEmbeds)}
                className="liquid-glass-light min-h-[44px] rounded-xl px-3 text-xs font-bold"
              >
                Salvar Preferências
              </button>
            </div>
          </div>
        )}

        {section === 'compliance' && (
          <div className="space-y-3">
            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">10 a 14. Acessibilidade, Contraste &amp; Teclado</h3>
              <ul className="list-disc space-y-1 pl-4">
                <li><strong>10. Site acessível:</strong> regiões semânticas ARIA, papéis de diálogo e leitores de tela.</li>
                <li><strong>11. Texto alternativo:</strong> imagens, avatares, pôsteres e figurinhas com atributo descritivo <code>alt</code>.</li>
                <li><strong>12. Contraste de cor:</strong> tipografia clara <code>#F5F5F7</code> em superfícies escuras OLED <code>#0B0B0D</code> (alto contraste).</li>
                <li><strong>13. Formulário pelo teclado:</strong> navegação completa por <code>Tab</code>, <code>Enter</code> e indicador de foco visível.</li>
                <li><strong>14. Botões claros:</strong> rótulos explícitos em português e área mínima de toque de 44px.</li>
              </ul>
            </section>

            <section className="space-y-1.5 rounded-2xl bg-surface-2 p-3.5 hairline">
              <h3 className="text-xs font-bold text-white">16, 18 e 19. Dados Corporativos, Leis Locais &amp; Segurança</h3>
              <p>
                <strong>16. Dados da Empresa:</strong> Plataforma operada sob gestão digital de <strong>GESTOR OF</strong> e <strong>M2 DIGITAN</strong>.
              </p>
              <p>
                <strong>18. Leis Locais:</strong> Em conformidade com a LGPD (Lei nº 13.709/2018), Marco Civil da Internet (Lei nº 12.965/2014) e ECA. Titulares podem exportar seus dados JSON ou excluir a conta permanentemente a qualquer momento nas Configurações.
              </p>
              <p>
                <strong>19. Prevenção de Riscos Legais:</strong> O sistema conta com moderação humana, proteção antifraude IA Sentinela em salas Watch Party, bloqueio de conteúdo ilícito e canal direto de denúncias.
              </p>
            </section>
          </div>
        )}
      </div>
    </Sheet>
  );
}
