"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useProfileStore } from "@/lib/store";
import { feeNote } from "@/lib/roi";
import { formatBrlWhole as brl, formatSignedMonthly, valueLead } from "@/lib/formatting";
import { feeWaiverBadgesForCard } from "@/lib/fee-waiver-badges";
import { useCatalog } from "@/lib/catalog-client";
import { applyView, defaultView, rankCards, type RankingView } from "@/lib/ranking";
import { DEFAULT_SCORING_PROFILE } from "@/lib/card-value";
import { useValueAssumptions } from "@/lib/use-value-assumptions";
import { useCardDetailHref } from "@/lib/use-card-detail-href";
import { Button } from "@/components/ui/button";
import { ListFilter } from "lucide-react";
import { CardArt, LeadFact, Tag } from "@/components/card";
import { cn } from "@/lib/utils";
import type { CardValueScore, TravelFrequency, UserProfile } from "@/types/cards";

const LIMIT = 10;
const FEE_UNKNOWN = "Anuidade não informada";

const VIEWS: { value: RankingView; label: string }[] = [
  { value: "best", label: "Maior valor" },
  { value: "cashback", label: "Cashback" },
  { value: "points", label: "Pontos e milhas" },
];

const TRAVEL_LABEL: Record<TravelFrequency, string> = {
  none: "não viaja",
  occasional: "viaja às vezes",
  frequent: "viaja com frequência",
};

function describeProfile(profile: UserProfile) {
  const parts = [
    `renda ${brl(profile.monthlySalaryBrl)}`,
    `gasto ${brl(profile.avgMonthlySpendBrl)}/mês`,
    TRAVEL_LABEL[profile.travelFrequency],
  ];
  const { prefersPoints, prefersCashback, prefersInvestback, wantsLounge } = profile.preferences;
  if (prefersPoints) parts.push("prefere pontos");
  if (prefersCashback) parts.push("prefere cashback");
  if (prefersInvestback) parts.push("prefere investback");
  if (wantsLounge) parts.push("quer sala VIP");
  return parts.join(", ");
}

function rowDetail(score: CardValueScore): string {
  const parts = [`Retorno ${formatSignedMonthly(score.grossRewardMonthlyBrl)}`];
  if (score.feeKnown) parts.push(`Anuidade ${formatSignedMonthly(-score.effectiveMonthlyFeeBrl)}`);
  if (score.loungeVisitsPerYear > 0) {
    parts.push(`${score.loungeVisitsPerYear.toLocaleString("pt-BR")} visitas a sala VIP/ano`);
  }
  for (const { label, gainBrl } of score.habitGains) {
    parts.push(`${label} ${formatSignedMonthly(gainBrl)}`);
  }
  return parts.join(" · ");
}

function RankRow({
  score,
  profile,
  rank,
  currentBadge,
  marked = false,
  showTie = false,
}: {
  score: CardValueScore;
  profile: UserProfile;
  rank?: number;
  currentBadge?: string;
  marked?: boolean;
  showTie?: boolean;
}) {
  const { card } = score;
  const detailHref = useCardDetailHref(card.card_stable_id);
  const fact = score.feeKnown
    ? feeNote(card, profile.avgMonthlySpendBrl, score.effectiveAnnualFeeBrl)
    : FEE_UNKNOWN;
  const lead = valueLead(score);
  const badges = feeWaiverBadgesForCard(card, profile);
  const shownBadges = score.feeKnown ? badges : badges.filter((badge) => badge.key !== "general");
  const detail = rowDetail(score);

  return (
    <Link
      href={detailHref}
      className={cn(
        "grid grid-cols-[1.75rem_3.75rem_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 px-3.5 py-4 transition-colors duration-100 sm:grid-cols-[2rem_4rem_minmax(0,1fr)_auto]",
        marked
          ? "my-1.5 rounded-panel bg-brand-wash hover:bg-brand-wash-strong/70"
          : currentBadge
            ? "my-1.5 rounded-panel bg-surface hover:bg-surface-2"
            : "border-b border-line last:border-b-0 hover:bg-surface"
      )}
    >
      <span
        className={cn(
          "num text-xs font-medium",
          marked ? "font-semibold text-brand-accent" : "text-fg-3"
        )}
      >
        {rank ? `#${rank}` : "—"}
      </span>

      <CardArt
        compact
        artUrl={card.media.card_art_url}
        issuerRaw={card.issuer_raw}
        network={card.network_primary}
        displayName={card.display_name}
        className="h-[38px] w-[60px] sm:h-10 sm:w-16"
      />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-[15px] font-semibold leading-snug text-fg">
            {card.display_name}
          </p>
          {marked && (
            <Tag variant="brand" className="bg-raised">
              Melhor escolha
            </Tag>
          )}
          {currentBadge && <Tag variant="info">{currentBadge}</Tag>}
          {showTie && <Tag variant="outline">Empate técnico</Tag>}
          {card.reward_cap_unpublished && <Tag variant="warn">Teto não publicado</Tag>}
        </div>
        <p className="mt-0.5 truncate text-xs text-fg-2" title={fact}>
          {card.issuer_raw} · {fact}
        </p>
        <p className="num mt-0.5 hidden truncate text-xs text-fg-3 sm:block" title={detail}>
          {detail}
        </p>
        {shownBadges.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {shownBadges.map((badge) => (
              <Tag
                key={badge.key}
                variant={badge.variant === "waiver_benefit" ? "positive" : "outline"}
              >
                {badge.label}
              </Tag>
            ))}
          </div>
        )}
      </div>

      <div className="col-start-3 min-w-0 sm:col-start-4 sm:max-w-64 sm:text-right">
        <LeadFact
          size="sm"
          value={lead.value}
          label={lead.label}
          hint={lead.hint}
          tone={lead.tone}
          marked={marked}
        />
        <p className="num mt-0.5 text-xs text-fg-3" title="Percentil entre os cartões elegíveis">
          {score.score0To100}/100
        </p>
      </div>
    </Link>
  );
}

function SkeletonRows({ n = 5 }: { n?: number }) {
  return (
    <div className="divide-y divide-line border-y border-line" aria-busy="true">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="flex items-center gap-3.5 px-3.5 py-4">
          <div className="h-4 w-6 rounded-sm bg-surface-2" />
          <div className="h-10 w-16 rounded-[6px] bg-surface-2" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-44 max-w-full rounded-sm bg-surface-2" />
            <div className="h-3 w-64 max-w-full rounded-sm bg-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Why the points list isn't the top of the general ranking. */
function viewNote(view: RankingView, profile: UserProfile): string | null {
  if (view === "cashback")
    return "Só cartões que devolvem em dinheiro, do maior valor para o menor.";
  if (view !== "points") return null;
  return profile.travelFrequency === "none"
    ? "Você disse que não viaja. Em dinheiro, pontos valem menos do que em passagens, por isso o cashback costuma ganhar no ranking geral. Aqui a ordem é pelo valor em passagens."
    : "Ordem pelo valor dos pontos usados em passagens. O número principal é o que eles valem em dinheiro.";
}

export function PersonalizedRanking() {
  const { profile: savedProfile, onboardingDone, resetOnboarding } = useProfileStore();
  const { cards, error, retry } = useCatalog();
  const assumptions = useValueAssumptions();
  const profile = savedProfile ?? DEFAULT_SCORING_PROFILE;

  const [view, setView] = useState<RankingView>("best");
  useEffect(() => setView(defaultView(profile)), [profile]);

  const ranking = useMemo(
    () =>
      cards && onboardingDone
        ? rankCards(cards, profile, assumptions, savedProfile ? "profile" : "default")
        : null,
    [cards, onboardingDone, profile, savedProfile, assumptions]
  );
  const shown = useMemo(
    () => (ranking ? applyView(ranking.eligible, view).slice(0, LIMIT) : []),
    [ranking, view]
  );

  if (!onboardingDone) return null;

  const note = viewNote(view, profile);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-fg">
            {savedProfile ? "Ranking personalizado" : "Melhores cartões"}
          </h2>
          <p className="num mt-0.5 text-sm text-fg-3">
            {savedProfile
              ? `Renda ${brl(profile.monthlySalaryBrl)}/mês · Gasto ${brl(profile.avgMonthlySpendBrl)}/mês`
              : `Perfil de referência: ${describeProfile(profile)}. Configure o seu para personalizar.`}
          </p>
        </div>
        {savedProfile ? (
          <Button asChild variant="outline" size="sm">
            <Link href="/cartoes">
              <ListFilter className="h-3.5 w-3.5" />
              Ver lista completa
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={resetOnboarding}>
            Personalizar
          </Button>
        )}
      </div>

      {savedProfile && (
        <Link
          href="/perfil#considerar"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-panel border border-line px-4 py-3 text-sm text-fg-2 transition-colors duration-100 hover:border-line-strong hover:text-fg"
        >
          <span>
            {profile.habits?.length
              ? `Considerando ${profile.habits.length} ${profile.habits.length === 1 ? "hábito" : "hábitos"} de gasto.`
              : "Gasta em alguma loja ou usa o shopping do banco? Isso muda o ranking."}
          </span>
          <span className="font-medium text-fg underline underline-offset-4">
            {profile.habits?.length ? "Editar" : "O que considerar?"}
          </span>
        </Link>
      )}

      <p className="text-xs leading-relaxed text-fg-3">
        Vale para quem paga a fatura inteira. No rotativo, os juros passavam de 440% ao ano em
        outubro de 2026, e nenhum cartão compensa isso.
      </p>

      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Tipo de retorno</legend>
        {VIEWS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => setView(value)}
            className={cn(
              "h-9 rounded-full border px-3.5 text-sm transition-colors duration-100",
              view === value
                ? "border-brand-border bg-brand-wash font-medium text-fg"
                : "border-line text-fg-2 hover:border-line-strong hover:text-fg"
            )}
          >
            {label}
          </button>
        ))}
      </fieldset>
      {note && <p className="max-w-[68ch] text-sm leading-relaxed text-fg-2">{note}</p>}

      {ranking?.current && (
        <RankRow
          score={ranking.current.score}
          profile={profile}
          rank={view === "best" ? (ranking.current.rank ?? undefined) : undefined}
          currentBadge="Seu cartão atual"
        />
      )}

      {!ranking && !error && <SkeletonRows />}

      {error && (
        <div className="flex flex-col items-center gap-3 rounded-panel bg-surface px-4 py-8 text-center">
          <p className="text-sm text-fg-2">Não foi possível carregar o ranking agora.</p>
          <Button variant="outline" size="sm" onClick={retry}>
            Tentar novamente
          </Button>
        </div>
      )}

      {ranking && (
        <div className="border-y border-line">
          {shown.map((score, idx) => (
            <RankRow
              key={score.card.card_stable_id}
              score={score}
              profile={profile}
              rank={idx + 1}
              marked={idx === 0}
              showTie={view === "best" && idx > 0 && score.tiedWithPrevious}
            />
          ))}
          {shown.length === 0 && (
            <p className="px-3.5 py-6 text-sm text-fg-2">
              Nenhum cartão deste tipo para o seu perfil.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
