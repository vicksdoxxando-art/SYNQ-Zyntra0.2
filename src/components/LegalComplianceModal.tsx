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

export function saveCookiePreferences(
  prefs: Omit<CookiePreferences, 'essential' | 'decidedAt'>
): CookiePreferences {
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
      title="Central Jurídica, Privacidade & LGPD"
      maxHeight="92dvh"
      zIndexClass="z-[95]"
    >
      <div className="space-y-4 p-4 pb-8 text-xs leading-relaxed text-text-2">
        {/* Cabeçalho Operacional & Versionamento Documental */}
        <div className="liquid-glass rounded-2xl p-4 text-text">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <Building2 size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-up" />
              <div>
                <div className="text-xs font-bold tracking-wide text-text">
                  GESTOR OF · M2 DIGITAN
                </div>
                <div className="text-[11px] text-text-2">
                  Controladoras operacionais da plataforma digital {brand}
                </div>
                <div className="mt-1 text-[10px] text-text-3">
                  Documento Jurídico Consolidado · Versão 2.4 · Vigência: 10/12/2026
                </div>
              </div>
            </div>
            <div className="text-right text-[10px] font-semibold text-up">
              LGPD · Marco Civil · CDC · LDA
            </div>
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
                className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition touch-manipulation ${
                  active ? 'bg-cta text-cta-text' : 'text-text-2 hover:text-text'
                }`}
              >
                <Icon size={13} strokeWidth={1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {section === 'privacy' && (
          <div className="space-y-3">
            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                1. Identificação das Controladoras e Encarregado (DPO)
              </h3>
              <p>
                Esta Política de Privacidade rege o tratamento de dados pessoais realizado no ecossistema{' '}
                <strong className="text-text">{brand}</strong>, operado conjuntamente sob a gestão de{' '}
                <strong className="text-text">GESTOR OF</strong> e <strong className="text-text">M2 DIGITAN</strong>.
                Para fins da Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — LGPD), atuamos como
                controladoras das informações coletadas em nossos aplicativos web, mobile (PWA/APK) e APIs.
              </p>
              <p>
                Dúvidas, solicitações de acesso, retificação ou revogação de consentimento podem ser encaminhadas ao
                canal oficial de Encarregado pelo Tratamento de Dados (DPO) pelo suporte interno da plataforma
                (<strong className="text-text">@synq.suporte</strong>) ou pelo e-mail administrativo{' '}
                <strong className="text-text">privacidade@m2digitan.com.br</strong>.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                2. Inventário Completo de Dados Coletados
              </h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>
                  <strong className="text-text">Dados Cadastrais e de Identidade:</strong> nome de exibição, nome de
                  usuário (@handle), endereço de e-mail, fotografia de perfil, capa, biografia, links externos e data de
                  criação da conta.
                </li>
                <li>
                  <strong className="text-text">Autenticação Federada (OAuth Google, Apple e Spotify):</strong> ao
                  conectar provedores externos, recebemos apenas os identificadores públicos autorizados por você (ID da
                  conta, e-mail verificado, nome, avatar ou estado atual de reprodução musical quando habilitado).
                </li>
                <li>
                  <strong className="text-text">Conteúdo Gerado pelo Usuário (UGC):</strong> publicações, Takes em
                  vídeo, Momentos (Stories), Destaques, notas musicais, comentários, listas de seguidores/seguindo,
                  faixas salvas e mensagens diretas ou em grupo.
                </li>
                <li>
                  <strong className="text-text">Segurança Local e Criptografia:</strong> o PIN de 4 dígitos configurado
                  para bloqueio de tela ou proteção das abas Chat e Cripto é derivado localmente via hash criptográfico{' '}
                  <strong className="text-text">SHA-256 (Web Crypto API)</strong>, sem envio da senha numérica pura em
                  texto legível.
                </li>
                <li>
                  <strong className="text-text">Registros Técnicos e Telemetria Mínima:</strong> endereço IP de sessão,
                  carimbo de data/hora de acesso (Art. 15 do Marco Civil da Internet), navegador/dispositivo e logs
                  antifraude para bloqueio de ataques automatizados e abuso de chamadas WebRTC.
                </li>
              </ul>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                3. Bases Legais de Tratamento (Art. 7º da LGPD)
              </h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>
                  <strong className="text-text">Execução de Contrato (Art. 7º, V):</strong> autenticação, entrega de
                  mensagens, chamadas de áudio/vídeo WebRTC, sincronização de perfil e reprodução de mídia solicitada.
                </li>
                <li>
                  <strong className="text-text">Consentimento Expresso (Art. 7º, I):</strong> cookies opcionais de
                  analytics, integrações OAuth de terceiros, envio de notificações push do navegador e exibição pública
                  de atividade musical.
                </li>
                <li>
                  <strong className="text-text">Cumprimento de Obrigação Legal (Art. 7º, II):</strong> guarda de registros
                  de acesso pelo prazo mínimo de 6 (seis) meses previsto no Art. 15 da Lei nº 12.965/2014 e colaboração
                  mediante ordem judicial específica.
                </li>
                <li>
                  <strong className="text-text">Legítimo Interesse e Prevenção à Fraude (Art. 7º, IX e §4º):</strong>{' '}
                  defesa cibernética, escudo anti-phishing no chat, proteção contra spam, moderação automatizada e
                  prevenção contra conteúdo ilícito.
                </li>
              </ul>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                4. Minimização, Remoção de Metadados EXIF/GPS &amp; E2EE
              </h3>
              <p>
                Aplicamos o princípio da privacidade desde a concepção (<em className="text-text">Privacy by Design</em>):
                imagens enviadas pelo Feed ou pelo Chat passam por reprocessamento automático via Canvas para{' '}
                <strong className="text-text">remoção de metadados EXIF, modelo de câmera e coordenadas GPS</strong> por
                padrão antes de qualquer persistência.
              </p>
              <p>
                As conversas diretas contam com verificação de chave pública (fingerprint E2EE), opções de mensagens
                temporárias (desativado, 24 horas ou 7 dias) e controles granulares em 3 níveis (Todos, Apenas
                Seguidores ou Ninguém) para status online, recebimento de DMs/ligações e visibilidade do widget musical.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                5. Compartilhamento, Provedores &amp; Transferência Internacional
              </h3>
              <p>
                A <strong className="text-text">GESTOR OF / M2 DIGITAN</strong> jamais comercializa, aluga ou cede bases
                de dados pessoais para corretores de dados ou redes publicitárias. O fluxo técnico restringe-se aos
                provedores essenciais de infraestrutura em nuvem (Supabase Auth/Postgres/Realtime, hospedagem Vercel,
                servidores STUN/TURN para chamadas WebRTC e consultas públicas de catálogo musical e mercado cripto),
                sempre sob cláusulas de confidencialidade e níveis adequados de proteção conforme os Arts. 33 e 46 da LGPD.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                6. Prazos de Retenção, Portabilidade &amp; Proteção de Menores (ECA)
              </h3>
              <p>
                Os dados permanecem armazenados enquanto a conta estiver ativa. Momentos (Stories) e Notas de Chat
                expiram automaticamente em 24 horas. Ao solicitar a <strong className="text-text">Exclusão Definitiva</strong>{' '}
                nas Configurações, perfil, postagens, destaques, curtidas e vínculos sociais são apagados em cascata,
                preservando-se apenas registros estritamente exigidos por lei pelo prazo regulamentar. O usuário pode
                exportar uma cópia integral em formato JSON a qualquer momento.
              </p>
              <p>
                Em observância ao Estatuto da Criança e do Adolescente (Lei nº 8.069/1990), menores de 13 anos não podem
                criar conta, e adolescentes entre 13 e 18 anos devem utilizar a plataforma sob ciência e supervisão de
                seus responsáveis legais.
              </p>
            </section>
          </div>
        )}

        {section === 'terms' && (
          <div className="space-y-3">
            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                1. Aceitação, Vínculo Contratual &amp; Elegibilidade
              </h3>
              <p>
                Ao criar uma conta, autenticar via e-mail/OAuth ou navegar pelo <strong className="text-text">{brand}</strong>,
                você celebra contrato eletrônico vinculante com <strong className="text-text">GESTOR OF</strong> e{' '}
                <strong className="text-text">M2 DIGITAN</strong>. O uso é permitido exclusivamente a pessoas maiores de
                18 anos ou menores devidamente assistidos por representantes legais.
              </p>
              <p>
                Você declara fornecer informações verídicas, responsabilizando-se pela guarda confidencial de sua senha,
                dispositivos autenticados, códigos de recuperação e PIN de segurança local.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                2. Licença de Conteúdo do Usuário &amp; Propriedade Intelectual
              </h3>
              <p>
                Você mantém 100% da titularidade autoral sobre textos, fotos, vídeos, Takes e áudios originais que publicar.
                Ao enviá-los, concede à <strong className="text-text">GESTOR OF / M2 DIGITAN</strong> uma licença mundial,
                não exclusiva, gratuita e revogável — restrita à duração em que o conteúdo permanecer publicado — para
                hospedar, transcodificar, comprimir, exibir e distribuir o material dentro da plataforma conforme suas
                configurações de privacidade.
              </p>
              <p>
                A marca <strong className="text-text">{brand}</strong>, o logotipo oficial em aqua neon, o código-fonte,
                a identidade visual e os componentes gráficos pertencem exclusivamente às operadoras, sendo vedada a
                engenharia reversa, raspagem automatizada (<em className="text-text">scraping</em>) ou redistribuição sem
                autorização prévia por escrito.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                3. Código de Conduta, Proibições &amp; Medidas Disciplinares
              </h3>
              <p>É estritamente proibido utilizar a plataforma para:</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  Divulgar, armazenar ou solicitar qualquer forma de exploração sexual infantil (tolerância zero com CSAM,
                  com bloqueio imediato via IA Sentinela e reporte às autoridades competentes);
                </li>
                <li>
                  Praticar assédio, perseguição (<em className="text-text">stalking</em>), discurso de ódio, doxxing,
                  extorsão, fraudes financeiras ou golpes de phishing;
                </li>
                <li>
                  Fazer upload de malware, explorar vulnerabilidades, automatizar spam em massa ou personificar contas
                  oficiais (<strong className="text-text">@synq.official</strong> / <strong className="text-text">@synq.suporte</strong>).
                </li>
              </ul>
              <p>
                Violações acarretam advertência formal, remoção de conteúdo, suspensão temporária ou banimento definitivo
                do usuário e de seus identificadores associados.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                4. Aba Músicas, Remixes, Covers &amp; Direitos Autorais (Lei 9.610/98)
              </h3>
              <p>
                A aba <strong className="text-text">Músicas</strong> funciona como agregador e reprodutor de indexação
                em tempo real conectado a catálogos públicos e abertos internacionais (como Apple/iTunes, Deezer e Audius),
                disponibilizando faixas oficiais, lançamentos, remixes, versões <em className="text-text">sped up/slowed</em>{' '}
                e covers com atribuição direta ao artista, selo ou provedor de origem.
              </p>
              <p>
                <strong className="text-text">Política de Notice &amp; Takedown:</strong> titulares de direitos autorais
                ou representantes que identifiquem eventual uso indevido em conteúdos enviados por usuários ou links
                indexados podem notificar nossa equipe jurídica informando a obra protegida, comprovação de titularidade
                e URL/ID do item para remoção ou desindexação célere.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                5. Isenção de Recomendação Financeira (Aba Cripto)
              </h3>
              <p>
                As cotações, gráficos, indicadores quantitativos e análises exibidos na aba{' '}
                <strong className="text-text">Cripto</strong> possuem caráter meramente informativo e educacional.{' '}
                <strong className="text-text">GESTOR OF / M2 DIGITAN</strong> não prestam consultoria de valores
                mobiliários, corretagem ou recomendação de compra/venda de ativos digitais. Decisões financeiras são de
                inteira responsabilidade do usuário.
              </p>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                6. Gratuidade, Direito de Arrependimento (CDC) &amp; Foro
              </h3>
              <p>
                Os recursos sociais, Takes, Músicas, Chat e Ligações são oferecidos gratuitamente. Caso recursos pagos ou
                assinaturas opcionais venham a ser contratados futuramente, aplica-se integralmente o direito de
                arrependimento em até <strong className="text-text">7 (sete) dias corridos</strong> com estorno total,
                conforme o Art. 49 do Código de Defesa do Consumidor (Lei nº 8.078/1990).
              </p>
              <p>
                Estes Termos são regidos pelas leis da República Federativa do Brasil. Alterações relevantes serão
                comunicadas dentro do aplicativo com aviso prévio razoável, elegendo-se o foro do domicílio do usuário
                consumidor ou da sede administrativa no Brasil para dirimir eventuais controvérsias.
              </p>
            </section>
          </div>
        )}

        {section === 'cookies' && (
          <div className="space-y-3">
            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                Política Técnica de Cookies, LocalStorage, IndexedDB e Cache Offline
              </h3>
              <p>
                Para operar com fluidez tanto na web quanto em modo PWA/APK, o <strong className="text-text">{brand}</strong>{' '}
                utiliza cookies estritamente necessários, tokens de sessão criptografados, <code className="text-text">localStorage</code>{' '}
                (preferências visuais, biblioteca musical e filas de reprodução), <code className="text-text">IndexedDB</code>{' '}
                (cofre local de mídias) e cache do Service Worker.
              </p>
              <div className="overflow-x-auto rounded-xl border border-hairline bg-surface-1/60 p-2.5 text-[11px]">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-hairline text-text-3">
                      <th className="py-1.5 pr-2 font-semibold">Categoria</th>
                      <th className="py-1.5 pr-2 font-semibold">Finalidade Técnica</th>
                      <th className="py-1.5 font-semibold">Retenção</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    <tr>
                      <td className="py-1.5 pr-2 font-semibold text-text">Essenciais</td>
                      <td className="py-1.5 pr-2">Sessão segura, proteção CSRF, PIN local e tema</td>
                      <td className="py-1.5 whitespace-nowrap">Até 30 dias / Logout</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-2 font-semibold text-text">Analytics</td>
                      <td className="py-1.5 pr-2">Diagnóstico agregado de falhas e desempenho</td>
                      <td className="py-1.5 whitespace-nowrap">Opcional · 90 dias</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-2 font-semibold text-text">Mídia / Embeds</td>
                      <td className="py-1.5 pr-2">Streaming musical Spotify, Apple Music, Deezer e Audius</td>
                      <td className="py-1.5 whitespace-nowrap">Por reprodução</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-2.5 rounded-2xl bg-surface-2 p-4 hairline">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-text">1. Cookies &amp; Armazenamento Essenciais</div>
                  <div className="text-[11px] text-text-3">
                    Indispensáveis para login, sincronização na nuvem e bloqueio por PIN
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-up">Sempre Ativo</span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5 hairline-t">
                <div>
                  <div className="font-semibold text-text">2. Rastreamento de Analytics e Estabilidade</div>
                  <div className="text-[11px] text-text-3">
                    Métricas técnicas anônimas para aprimorar latência e carregamento (zero venda de dados)
                  </div>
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

              <div className="flex items-center justify-between gap-3 pt-2.5 hairline-t">
                <div>
                  <div className="font-semibold text-text">3. Reprodutores e APIs Musicais de Terceiros</div>
                  <div className="text-[11px] text-text-3">
                    Carregamento de capas e fluxos de áudio de Spotify, Apple/iTunes, Deezer e Audius
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={thirdPartyEmbeds}
                  aria-label="Alternar embeds e fluxos musicais de terceiros"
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
              <div
                role="status"
                className="flex items-center gap-1.5 rounded-xl bg-up/15 px-3 py-2 text-[11px] font-semibold text-up"
              >
                <Check size={13} strokeWidth={1.5} /> Preferências de privacidade e cookies salvas.
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => persistPrefs(false, false)}
                className="liquid-glass-btn min-h-[44px] rounded-xl px-2 text-[11px] font-semibold"
              >
                Apenas Essenciais
              </button>
              <button
                type="button"
                onClick={() => persistPrefs(analytics, thirdPartyEmbeds)}
                className="liquid-glass-btn min-h-[44px] rounded-xl px-2 text-[11px] font-semibold"
              >
                Salvar Escolhas
              </button>
              <button
                type="button"
                onClick={() => persistPrefs(true, true)}
                className="liquid-glass-light min-h-[44px] rounded-xl px-2 text-[11px] font-bold"
              >
                Aceitar Todos
              </button>
            </div>
          </div>
        )}

        {section === 'compliance' && (
          <div className="space-y-3">
            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                1. Direitos do Titular de Dados (Art. 18 da LGPD)
              </h3>
              <p>
                Mediante requisição nas Configurações da conta ou contato com nosso DPO, garantimos o atendimento
                integral dos seguintes direitos previstos na legislação brasileira:
              </p>
              <ul className="list-disc space-y-1 pl-4">
                <li>Confirmação da existência de tratamento e acesso facilitado aos dados cadastrados;</li>
                <li>Correção de dados incompletos, inexatos ou desatualizados diretamente pelo Perfil;</li>
                <li>Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos;</li>
                <li>Portabilidade estruturada em formato JSON interoperável pelo menu Configurações;</li>
                <li>Eliminação definitiva da conta e revogação imediata de consentimentos opcionais;</li>
                <li>Informação clara sobre entidades públicas ou privadas com as quais houve compartilhamento técnico.</li>
              </ul>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                2. Transparência Algorítmica, Métricas Reais &amp; Acessibilidade
              </h3>
              <ul className="list-disc space-y-1.5 pl-4">
                <li>
                  <strong className="text-text">Zero Métricas Fabricadas:</strong> não utilizamos bots, contas fantasmas
                  ou contadores artificiais. Todas as curtidas, seguidores, comentários e faixas ouvidas refletem
                  exclusivamente registros reais.
                </li>
                <li>
                  <strong className="text-text">Acessibilidade Digital (WCAG):</strong> contraste calibrado no tema
                  claro branco gelo (<code className="text-text">#EFF8FA</code>) e no modo escuro OLED (
                  <code className="text-text">#0B0B0D</code>), navegação completa por teclado, anéis de foco visíveis,
                  atributos ARIA, textos alternativos (<code className="text-text">alt</code>) e áreas mínimas de toque
                  de 44px em mobile.
                </li>
              </ul>
            </section>

            <section className="space-y-2 rounded-2xl bg-surface-2 p-4 hairline">
              <h3 className="text-xs font-bold text-text">
                3. Canal de Denúncias, Moderação &amp; Governança Corporativa
              </h3>
              <p>
                <strong className="text-text">Responsáveis Legais pela Operação:</strong>{' '}
                <strong className="text-text">GESTOR OF</strong> e <strong className="text-text">M2 DIGITAN</strong>.
              </p>
              <p>
                <strong className="text-text">Prevenção de Riscos &amp; Segurança Ativa:</strong> todos os usuários
                dispõem de botões de denúncia contextual em publicações, Takes, comentários, chats e perfis, além de
                bloqueio instantâneo, silenciamento de palavras-chave, escudo anti-phishing para links externos, encerramento
                remoto de outras sessões e auditoria ativa contra conteúdo ilícito pela equipe de moderação e pelo sistema
                Sentinela.
              </p>
            </section>
          </div>
        )}
      </div>
    </Sheet>
  );
}
