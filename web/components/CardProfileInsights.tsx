"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DataRow, Tag } from "@/components/card";
import { POINT_EXPIRY_LOSS, POINT_VALUES, POINT_VALUES_UPDATED_AT } from "@/lib/assumptions";
import { scoreCardInContext, scoreCardValue } from "@/lib/card-value";
import { useCatalog } from "@/lib/catalog-client";
import { formatBrlWhole, formatSignedMonthly } from "@/lib/formatting";
import { useProfileStore } from "@/lib/store";
import { useValueAssumptions } from "@/lib/use-value-assumptions";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import type { CardFacet, CardValueComponent } from "@/types/cards";

function brl(value: number, maximumFractionDigits = 0) {
  const sign = value < 0 ? "-" : "";
  return `${sign}R$ ${Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits })}`;
}

function pct(value: number) {
  return `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

export function CardProfileInsights({ card }: { card: CardFacet }) {
  const profile = useProfileStore((s) => s.profile);
  const assumptions = useValueAssumptions();
  const score = useMemo(
    () => (profile ? scoreCardValue(card, profile, "profile", assumptions) : null),
    [card, profile, assumptions]
  );
  // The grade is a position among all cards, so it needs the whole catalog.
  const { cards } = useCatalog();
  const grade = useMemo(
    () =>
      profile && cards ? scoreCardInContext(card, cards, profile, assumptions).score0To100 : null,
    [card, cards, profile, assumptions]
  );
  const [showCalc, setShowCalc] = useState(false);

  if (!profile || !score) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel bg-surface px-5 py-4">
        <p className="text-sm text-fg-2">
          Configure seu perfil para calcular valor líquido mensal, isenção e ponto de equilíbrio.
        </p>
        <Link
          href="/perfil"
          className="text-sm font-semibold text-fg underline underline-offset-4 hover:text-brand-accent"
        >
          Configurar perfil
        </Link>
      </div>
    );
  }

  const decision = score.decisionMonthlyValueBrl;
  const { decisionLowBrl: low, decisionHighBrl: high, flightMonthlyValueBrl: flights } = score;
  const hasRange = high - low >= 1;
  const usesPoints = score.pointsMonthly > 0;
  const pointValue = POINT_VALUES[card.points_program?.id ?? "bank_program"];

  const a = score.assumptions;

  return (
    <section className="rounded-panel bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-fg">Para você</h2>
            {score.eligible ? (
              <Tag variant="positive">Elegível</Tag>
            ) : (
              <Tag variant="negative">Não elegível</Tag>
            )}
          </div>

          {/* Single 36px display figure */}
          <p className="num mt-2.5 whitespace-nowrap text-5xl font-semibold tracking-tight">
            <span
              className={cn(
                decision > 0 ? "text-success-text" : decision < 0 ? "text-danger-text" : "text-fg"
              )}
            >
              {`${decision > 0 ? "+" : ""}${brl(decision)}`}
            </span>
            <span className="text-lg font-medium text-fg-3">/mês</span>
          </p>
          <p className="mt-1 text-xs text-fg-3">Valor líquido estimado por mês</p>
          {!score.feeKnown && (
            <p className="mt-1 text-xs text-warn-text">
              Anuidade não informada: o valor acima não desconta anuidade.
            </p>
          )}
        </div>
        {grade !== null && score.eligible && (
          <Tag variant="quiet" className="num h-7 px-3 text-xs">
            Nota {grade}/100
          </Tag>
        )}
      </div>

      <p
        className={cn(
          "mt-4 max-w-[62ch] text-[15px] font-medium leading-relaxed",
          !score.eligible ? "text-danger-text" : "text-fg"
        )}
      >
        {score.verdict}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-fg-2">{score.rankReason}</p>
      {score.feeAppliedReason && (
        <p className="mt-1 text-sm leading-relaxed text-fg-2">{score.feeAppliedReason}</p>
      )}

      {/* Clean hairline ledger breakdown (no nested equal stat boxes) */}
      <div className="mt-5 border-t border-line">
        <DataRow
          label="Retorno"
          value={
            <span className={score.grossRewardMonthlyBrl > 0 ? "text-success-text" : undefined}>
              {formatSignedMonthly(score.grossRewardMonthlyBrl)}
            </span>
          }
        />
        {score.habitGains.map(({ label, monthlyBrl, gainBrl }) => (
          <DataRow
            key={label}
            label={`↳ ${label}`}
            value={formatSignedMonthly(gainBrl)}
            detail={`A mais por gastar ${formatBrlWhole(monthlyBrl)}/mês ali`}
          />
        ))}
        {flights - decision >= 1 && (
          <DataRow
            label="Valor líquido se usar os pontos em passagens"
            value={formatSignedMonthly(flights)}
          />
        )}
        {score.loungeVisitsPerYear > 0 && (
          <DataRow
            label="Sala VIP"
            value={`${score.loungeVisitsPerYear.toLocaleString("pt-BR")} visitas/ano`}
            detail={
              score.perksMonthlyValueBrl > 0
                ? `Somadas como ${formatSignedMonthly(score.perksMonthlyValueBrl)}.`
                : "Não entram na conta. Para somar, marque Lounge VIP no perfil."
            }
          />
        )}
        <DataRow
          label="Anuidade efetiva"
          value={
            score.feeKnown ? (
              <span
                className={
                  score.effectiveMonthlyFeeBrl > 0 ? "text-danger-text" : "text-success-text"
                }
              >
                {score.effectiveMonthlyFeeBrl > 0
                  ? formatSignedMonthly(-score.effectiveMonthlyFeeBrl)
                  : "R$ 0/mês (isento)"}
              </span>
            ) : (
              <span className="text-fg-3">Não informada</span>
            )
          }
        />
        {score.internationalMonthlyCostBrl > 0 && (
          <DataRow
            label="Custo internacional"
            value={
              <span className="text-danger-text">
                {formatSignedMonthly(-score.internationalMonthlyCostBrl)}
              </span>
            }
          />
        )}
        <DataRow
          label="Ponto de equilíbrio"
          value={
            score.breakEvenMonthlySpendBrl === null
              ? "—"
              : `R$ ${score.breakEvenMonthlySpendBrl.toLocaleString("pt-BR")}/mês`
          }
        />
        {score.feeBurdenPctOfAnnualSpend !== null && score.feeBurdenPctOfAnnualSpend > 0 && (
          <DataRow
            label="Peso da anuidade"
            value={`${score.feeBurdenPctOfAnnualSpend}% do gasto anual`}
          />
        )}
      </div>

      {score.unpricedRewards.length > 0 && (
        <div className="mt-4 text-sm leading-relaxed text-fg-2">
          <p className="font-medium text-fg">Existe, mas ficou fora da conta</p>
          <ul className="mt-1 space-y-1">
            {score.unpricedRewards.map(({ label, note }) => (
              <li key={`${label}-${note}`}>
                {label}
                {note ? `: ${note}` : ""}
              </li>
            ))}
          </ul>
          <p className="mt-1">
            O emissor não publica a taxa. Se você vê a porcentagem no app,{" "}
            <Link href="/perfil#considerar" className="text-fg underline underline-offset-4">
              informe no perfil
            </Link>{" "}
            e ela entra.
          </p>
        </div>
      )}

      <div className="mt-3 flex justify-end border-t border-line pt-3">
        <button
          type="button"
          onClick={() => setShowCalc((v) => !v)}
          aria-expanded={showCalc}
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-fg-2 transition-colors duration-100 hover:bg-surface-2 hover:text-fg"
        >
          <span>Como calculamos</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform duration-150",
              showCalc && "rotate-180"
            )}
          />
        </button>
      </div>

      {showCalc && (
        <div className="mt-4 space-y-6 border-t border-line pt-5">
          <MethodPart title="A conta">
            <p>
              Valor líquido = retorno − anuidade − custo internacional, em reais por mês. O gasto é
              dividido por loja e categoria, e cada parte usa a melhor regra do cartão até o limite
              dela. Sem hábitos informados, a divisão segue a média brasileira do IBGE.
            </p>
            <div className="mt-2">
              {score.components.map((component) => (
                <FormulaLine key={component.key} component={component} />
              ))}
              <DataRow label="Valor líquido" value={formatSignedMonthly(decision)} />
            </div>
          </MethodPart>

          {usesPoints && (
            <MethodPart title="Quanto valem os pontos">
              <p>
                O número em destaque usa o que os pontos valem em dinheiro hoje, não em passagens,
                porque esse valor não depende de achar uma boa emissão. Descontamos também{" "}
                {pct(POINT_EXPIRY_LOSS)} de pontos que expiram sem uso no Brasil
                {card.points_program?.expiry === "never" ? ", menos aqui, onde não expiram" : ""}.
              </p>
              <div className="mt-2">
                <DataRow label="Programa" value={pointValue.label} />
                <DataRow
                  label="Mil pontos em dinheiro"
                  value={rangeText(pointValue.cash_low, pointValue.cash_high)}
                />
                <DataRow
                  label="Mil pontos em passagens"
                  value={rangeText(pointValue.flight_low, pointValue.flight_high)}
                />
                {hasRange && (
                  <DataRow
                    label="Valor líquido, da menor à maior cotação"
                    value={`${brl(low)} a ${brl(high)}`}
                  />
                )}
              </div>
              <p className="mt-2">
                {pointValue.basis === "estimated"
                  ? "Não achamos cotação direta para este programa; usamos a Livelo como referência. "
                  : ""}
                Valores de {POINT_VALUES_UPDATED_AT.split("-").reverse().join("/")}. Vender milhas
                pode violar as regras do programa.
                {pointValue.sources.length > 0 && (
                  <>
                    {" Fontes: "}
                    {pointValue.sources.map((url, i) => (
                      <span key={url}>
                        {i > 0 && ", "}
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-4"
                        >
                          {new URL(url).hostname.replace("www.", "")}
                        </a>
                      </span>
                    ))}
                    .
                  </>
                )}
              </p>
            </MethodPart>
          )}

          <MethodPart title="Outras premissas">
            <DataRow label="Dólar comercial" value={brl(a.usdBrl, 4)} />
            <DataRow label="IOF em compra internacional" value={pct(a.iof)} />
            <p className="mt-2">
              Seguro viagem e concierge valem R$ 0 na conta: não há preço que sirva para todos.
            </p>
          </MethodPart>

          <MethodPart title="A nota de 0 a 100">
            <p>
              A nota que aparece nos rankings é um percentil: a posição do cartão, pelo valor
              líquido estimado, entre os cartões para os quais o seu perfil é elegível. 100 é o
              melhor desse conjunto, 0 o pior. Ela não mede qualidade absoluta e muda quando o
              perfil muda.
            </p>
          </MethodPart>

          <MethodPart title="O que fica de fora">
            <p>
              A conta assume que a fatura é paga integralmente todo mês, sem juros. Com rotativo ou
              parcelamento da fatura, os juros superam qualquer retorno mostrado aqui.
            </p>
          </MethodPart>

          {score.dataQualityNotes.length > 0 && (
            <MethodPart title="Limites dos dados deste cartão">
              <ul className="space-y-1">
                {score.dataQualityNotes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </MethodPart>
          )}
        </div>
      )}
    </section>
  );
}

function MethodPart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="text-sm leading-relaxed text-fg-2">
      <h3 className="mb-1.5 text-sm font-semibold text-fg">{title}</h3>
      {children}
    </div>
  );
}

function rangeText(low: number, high: number) {
  return low === high ? brl(low, 2) : `${brl(low, 2)} a ${brl(high, 2)}`;
}

function FormulaLine({ component }: { component: CardValueComponent }) {
  const { label, valueBrl, explanation } = component;
  return (
    <DataRow
      label={label}
      value={
        <span
          className={
            valueBrl > 0 ? "text-success-text" : valueBrl < 0 ? "text-danger-text" : undefined
          }
        >
          {formatSignedMonthly(valueBrl)}
        </span>
      }
      detail={explanation}
    />
  );
}
