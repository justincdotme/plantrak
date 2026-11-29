import { useEffect, useState } from 'react';

import type { CoverageMeta } from '../coverage/meta';
import type { ProviderRamps } from '../coverage/rampCache';
import { useStore } from '../state/store';
import type { Environment } from '../state/store';

const ENVIRONMENT_LABELS: Record<Environment, string> = {
  vehicle: 'In-vehicle',
  outdoor: 'Outdoor stationary',
};

interface Props {
  meta: CoverageMeta;
  ramps: ProviderRamps;
}

export function LegendPanel({ meta, ramps }: Props) {
  const providersEnabled = useStore((s) => s.providersEnabled);
  const toggleProvider = useStore((s) => s.toggleProvider);
  const environment = useStore((s) => s.environment);
  const setEnvironment = useStore((s) => s.setEnvironment);
  const tierFloor = useStore((s) => s.tierFloor);
  const setTierFloor = useStore((s) => s.setTierFloor);
  const corridorOn = useStore((s) => s.corridorOn);
  const setCorridorOn = useStore((s) => s.setCorridorOn);
  const corridorKm = useStore((s) => s.corridorKm);
  const setCorridorKm = useStore((s) => s.setCorridorKm);

  // The slider drives a route buffer and a full deck.gl layer rebuild, so only the value the
  // user settles on reaches the store.
  const [draftKm, setDraftKm] = useState(corridorKm);
  useEffect(() => setDraftKm(corridorKm), [corridorKm]);
  useEffect(() => {
    if (draftKm === corridorKm) return;
    const timer = setTimeout(() => setCorridorKm(draftKm), 150);
    return () => clearTimeout(timer);
  }, [draftKm, corridorKm, setCorridorKm]);

  const selectableTiers = [
    ...new Set(meta.providers.flatMap((p) => p.tiersPresent)),
  ].sort((a, b) => a - b);

  return (
    <section className="panel legend-panel">
      <h2>Coverage</h2>

      <div className="control-row">
        <span className="control-label">Environment</span>
        <div className="segmented">
          {(meta.environments as Environment[]).map((value) => (
            <button
              key={value}
              type="button"
              className={value === environment ? 'segment active' : 'segment'}
              onClick={() => setEnvironment(value)}
            >
              {ENVIRONMENT_LABELS[value] ?? value}
            </button>
          ))}
        </div>
      </div>

      <ul className="provider-list">
        {meta.providers.map((provider) => {
          const ramp = ramps[provider.slug] ?? {};
          const enabled = providersEnabled.includes(provider.slug);
          return (
            <li key={provider.slug} className="provider-row">
              <label>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={() => toggleProvider(provider.slug)}
                />
                <span className="provider-name">{provider.displayName}</span>
              </label>
              <div className="swatch-row" aria-hidden="true">
                {provider.tiersPresent.map((tier) => (
                  <span
                    key={tier}
                    className="swatch"
                    style={{ backgroundColor: ramp[tier]?.css ?? 'transparent' }}
                    title={`Tier ${tier}: ${meta.tiers[String(tier)]}`}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="control-row">
        <label htmlFor="tier-floor" className="control-label">
          Show tiers at or above
        </label>
        <select
          id="tier-floor"
          value={tierFloor}
          onChange={(e) => setTierFloor(Number(e.target.value))}
        >
          <option value={0}>Everything</option>
          {selectableTiers.map((tier) => (
            <option key={tier} value={tier}>
              {tier}: {meta.tiers[String(tier)]}
            </option>
          ))}
        </select>
      </div>

      <div className="control-row">
        <label>
          <input
            type="checkbox"
            checked={corridorOn}
            onChange={(e) => setCorridorOn(e.target.checked)}
          />
          <span className="control-label">Clip to route corridor</span>
        </label>
        <input
          type="range"
          min={1}
          max={50}
          step={1}
          value={draftKm}
          disabled={!corridorOn}
          onChange={(e) => setDraftKm(Number(e.target.value))}
        />
        <span className="control-value">{draftKm} km</span>
      </div>

      {meta.tiersUnavailable.length > 0 && (
        <p className="legend-note">
          Not filed by any provider in this data:{' '}
          {meta.tiersUnavailable.map((t) => meta.tiers[String(t)]).join(', ')}. Those tiers never
          appear on the map or in the scorecard.
        </p>
      )}
    </section>
  );
}
