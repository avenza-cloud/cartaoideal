import { Block } from "@/components/card/DataRow";
import { Tag } from "@/components/card/Tag";
import type { CardFacet } from "@/types/cards";

const FIELDS = [
  ["annual_fee", "Anuidade"],
  ["fee_waiver", "Isenção"],
  ["earning", "Pontos e cashback"],
  ["lounge", "Sala VIP"],
  ["fx_spread", "Spread cambial"],
  ["eligibility", "Renda e investimento"],
  ["availability", "Disponibilidade"],
] as const;

const STATUS = {
  official_issuer: { label: "Site do emissor", variant: "positive" },
  press: { label: "Imprensa", variant: "quiet" },
  unverifiable: { label: "Não confirmado", variant: "warn" },
} as const;

/** Where each number on the page came from, and when somebody last checked it. */
export function SourceStatus({ card }: { card: CardFacet }) {
  const rows = FIELDS.flatMap(([path, label]) => {
    const claim = card.source_claims?.find((item) => item.field_path === path);
    const status = claim && STATUS[claim.source_type as keyof typeof STATUS];
    return claim && status ? [{ path, label, claim, status }] : [];
  });
  if (rows.length === 0) return null;
  const verified = card.provenance.last_verified_date;

  return (
    <Block title="De onde vêm estes dados">
      <ul>
        {rows.map(({ path, label, claim, status }) => (
          <li
            key={path}
            className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0"
          >
            <span className="text-sm text-fg-2">{label}</span>
            {claim.source_type !== "unverifiable" && /^https?:/.test(claim.source_url) ? (
              <a
                href={claim.source_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${label}: ${status.label}, abrir fonte`}
              >
                <Tag variant={status.variant}>{status.label}</Tag>
              </a>
            ) : (
              <Tag variant={status.variant}>{status.label}</Tag>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-fg-3">
        {/^\d{4}-/.test(verified)
          ? `Conferido em ${verified.split("-").reverse().join("/")}.`
          : "Ainda não conferido na fonte."}
      </p>
    </Block>
  );
}
