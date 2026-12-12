"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBrlInput, formatBrlNumber, parseBrlInput } from "@/lib/brl";
import { HABITS_MAX_CHARS, type HabitsReply } from "@/lib/habits-shared";
import {
  CHANNELS,
  MERCHANTS,
  SPEND_CATEGORIES,
  SUBSCRIPTIONS,
  SUBSCRIPTION_IDS,
  spendTargetLabel,
  type SpendTarget,
  type Subscription,
} from "@/lib/spend-targets";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import type { SpendHabit } from "@/types/cards";

export interface HabitsValue {
  habits: SpendHabit[];
  subscriptions: Subscription[];
}

interface HabitsFieldProps {
  value: HabitsValue;
  /** Monthly card spend, to suggest an amount when the user gave none. */
  monthlySpendBrl: number;
  onChange: (value: HabitsValue) => void;
}

const TARGET_GROUPS: { label: string; options: { value: string; label: string }[] }[] = [
  { label: "Lojas", options: toOptions("merchant", MERCHANTS) },
  { label: "Categorias", options: toOptions("category", SPEND_CATEGORIES) },
  { label: "Pelo app do banco", options: toOptions("channel", CHANNELS) },
];

function toOptions(type: SpendTarget["type"], entries: Record<string, { label: string }>) {
  return Object.entries(entries).map(([id, { label }]) => ({ value: `${type}:${id}`, label }));
}

const targetKey = (target: SpendTarget) => `${target.type}:${target.id}`;

/** Amount to suggest when the user named a category but no value. */
function suggestedAmount(target: SpendTarget, spend: number): number {
  return target.type === "category"
    ? Math.round(spend * SPEND_CATEGORIES[target.id].defaultShare)
    : 0;
}

const FIELD_CLASS =
  "rounded-field border border-line-strong bg-field text-base text-fg transition-colors duration-100 placeholder:text-fg-3 hover:border-fg focus-visible:border-accent-line md:text-sm";

/**
 * "O que considerar?": the user writes how they spend, a model turns it into
 * rows, and they correct the rows. The parent decides when to save them, so
 * nothing changes the ranking before the user confirms.
 */
export function HabitsField({ value, monthlySpendBrl, onChange }: HabitsFieldProps) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "loading">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function read() {
    setStatus("loading");
    setMessage(null);
    try {
      const response = await fetch("/api/habits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await response.json()) as HabitsReply & { error?: string };
      if (!response.ok) {
        setMessage(data.error ?? "Não consegui ler o texto agora. Adicione à mão.");
        return;
      }
      const found = new Map(value.habits.map((habit) => [targetKey(habit.target), habit]));
      for (const habit of data.habits) {
        found.set(targetKey(habit.target), {
          ...habit,
          monthlyBrl: habit.monthlyBrl || suggestedAmount(habit.target, monthlySpendBrl),
        });
      }
      onChange({
        habits: [...found.values()],
        subscriptions: [...new Set([...value.subscriptions, ...data.subscriptions])],
      });
      if (data.ignored.length > 0) {
        setMessage(`Não consegui considerar: ${data.ignored.join(", ")}.`);
      } else if (data.habits.length === 0 && data.subscriptions.length === 0) {
        setMessage("Não encontrei gastos no texto. Cite uma loja ou categoria e o valor por mês.");
      } else {
        setText("");
      }
    } catch {
      setMessage("Não consegui ler o texto agora. Adicione à mão.");
    } finally {
      setStatus("idle");
    }
  }

  function updateHabit(index: number, patch: Partial<SpendHabit>) {
    onChange({
      ...value,
      habits: value.habits.map((habit, i) => (i === index ? { ...habit, ...patch } : habit)),
    });
  }

  function addTarget(key: string) {
    const [type, id] = key.split(":");
    const target = { type, id } as SpendTarget;
    if (!id || value.habits.some((habit) => targetKey(habit.target) === key)) return;
    onChange({
      ...value,
      habits: [
        ...value.habits,
        {
          target,
          monthlyBrl: suggestedAmount(target, monthlySpendBrl),
          certainty: 1,
          source: "estimated",
        },
      ],
    });
  }

  function toggleSubscription(id: Subscription) {
    const held = value.subscriptions.includes(id);
    onChange({
      ...value,
      subscriptions: held
        ? value.subscriptions.filter((other) => other !== id)
        : [...value.subscriptions, id],
    });
  }

  const stated = value.habits.reduce((sum, habit) => sum + habit.monthlyBrl, 0);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="habits-text" className="mb-1.5 block text-sm font-medium text-fg">
          Onde você gasta, em suas palavras
        </label>
        <textarea
          id="habits-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={HABITS_MAX_CHARS}
          rows={3}
          placeholder="Ex: gasto uns 500 por mês na Amazon, tenho Prime e às vezes uso o shopping do Nubank"
          className={cn(FIELD_CLASS, "w-full resize-y px-3.5 py-2.5 leading-relaxed")}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[46ch] text-xs leading-relaxed text-fg-3">
            Só este texto é enviado a um serviço de IA para ser lido. Renda, gastos e investimentos
            ficam no seu navegador.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={text.trim().length < 3 || status === "loading"}
            onClick={read}
          >
            {status === "loading" ? "Lendo…" : "Ler texto"}
          </Button>
        </div>
        {message && (
          <p role="status" className="mt-2 text-sm text-fg-2">
            {message}
          </p>
        )}
      </div>

      {value.habits.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {value.habits.map((habit, index) => (
            <HabitRow
              key={targetKey(habit.target)}
              habit={habit}
              onChange={(patch) => updateHabit(index, patch)}
              onRemove={() =>
                onChange({ ...value, habits: value.habits.filter((_, i) => i !== index) })
              }
            />
          ))}
        </ul>
      )}
      {monthlySpendBrl > 0 && stated > monthlySpendBrl && (
        <p className="text-sm text-warn-text">
          A soma passa do seu gasto mensal. Os valores serão reduzidos na mesma proporção.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="habits-add" className="sr-only">
          Adicionar loja ou categoria
        </label>
        <select
          id="habits-add"
          value=""
          onChange={(e) => addTarget(e.target.value)}
          className={cn(FIELD_CLASS, "h-10 max-w-full px-3")}
        >
          <option value="">Adicionar loja ou categoria…</option>
          {TARGET_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-fg">Assinaturas que você já paga</legend>
        <div className="flex flex-wrap gap-2">
          {SUBSCRIPTION_IDS.map((id) => {
            const held = value.subscriptions.includes(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={held}
                onClick={() => toggleSubscription(id)}
                className={cn(
                  "h-9 rounded-full border px-3.5 text-sm transition-colors duration-100",
                  held
                    ? "border-brand-border bg-brand-wash font-medium text-fg"
                    : "border-line bg-raised text-fg-2 hover:border-line-strong hover:text-fg"
                )}
              >
                {SUBSCRIPTIONS[id].label}
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

function HabitRow({
  habit,
  onChange,
  onRemove,
}: {
  habit: SpendHabit;
  onChange: (patch: Partial<SpendHabit>) => void;
  onRemove: () => void;
}) {
  const label = spendTargetLabel(habit.target);
  const id = `habit-${targetKey(habit.target)}`;
  const [amount, setAmount] = useState(() => formatBrlNumber(habit.monthlyBrl));
  const [rate, setRate] = useState(() => habit.userRatePct?.toLocaleString("pt-BR") ?? "");

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="min-w-0 flex-1 basis-40 text-sm font-medium text-fg">{label}</span>
      <label htmlFor={id} className="sr-only">
        Gasto mensal em {label}
      </label>
      <span className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-fg-3">
          R$
        </span>
        <input
          id={id}
          inputMode="numeric"
          value={amount}
          placeholder="por mês"
          onChange={(e) => {
            const next = formatBrlInput(e.target.value);
            setAmount(next);
            onChange({ monthlyBrl: parseBrlInput(next), source: "stated" });
          }}
          className={cn(FIELD_CLASS, "num h-9 w-32 pl-9 pr-2")}
        />
      </span>
      {habit.target.type === "channel" && (
        <span className="relative">
          <label htmlFor={`${id}-rate`} className="sr-only">
            Retorno que você vê no app para {label}, em %
          </label>
          <input
            id={`${id}-rate`}
            inputMode="decimal"
            value={rate}
            placeholder="% no app"
            title="Os bancos não publicam essa taxa. Digite a que você vê no app para ela entrar na conta."
            onChange={(e) => {
              setRate(e.target.value);
              const parsed = Number(e.target.value.replace(",", "."));
              onChange({
                userRatePct: parsed > 0 && parsed <= 100 ? parsed : undefined,
              });
            }}
            className={cn(FIELD_CLASS, "num h-9 w-24 pl-3", rate ? "pr-7" : "pr-1")}
          />
          {rate && (
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-fg-3">
              %
            </span>
          )}
        </span>
      )}
      <label className="flex items-center gap-1.5 text-xs text-fg-2">
        <input
          type="checkbox"
          checked={habit.certainty < 1}
          onChange={(e) => onChange({ certainty: e.target.checked ? 0.5 : 1 })}
          className="h-4 w-4"
        />
        só às vezes
      </label>
      <button
        type="button"
        aria-label={`Remover ${label}`}
        onClick={onRemove}
        className="flex h-9 w-9 items-center justify-center rounded-full text-fg-3 transition-colors duration-100 hover:bg-surface-2 hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </li>
  );
}
