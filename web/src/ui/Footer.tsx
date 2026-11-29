import type { CoverageMeta } from '../coverage/meta';

const ATTRIBUTIONS: { label: string; href: string }[] = [
  { label: 'FCC Broadband Data Collection', href: 'https://broadbandmap.fcc.gov/' },
  { label: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
  { label: 'OpenMapTiles', href: 'https://www.openmaptiles.org/' },
  { label: 'OpenFreeMap', href: 'https://openfreemap.org/' },
  { label: 'OSRM', href: 'https://project-osrm.org/' },
  { label: 'Photon', href: 'https://photon.komoot.io/' },
  { label: 'MapLibre', href: 'https://maplibre.org/' },
  { label: 'deck.gl', href: 'https://deck.gl/' },
  { label: 'Protomaps PMTiles', href: 'https://protomaps.com/' },
];

export function Footer({ meta }: { meta: CoverageMeta }) {
  return (
    <footer className="app-footer">
      <p className="as-of">
        FCC Broadband Data Collection, data as of {meta.asOfLabel} (filing {meta.vintageCode},
        published {meta.published}).
      </p>
      <p className="disclaimer">
        Coverage shown is propagation-model data filed by carriers with the FCC (Broadband Data
        Collection), as of the date shown. It is not measured performance, does not include roaming
        partners, and does not model MVNO deprioritization or congestion. Treat gaps as
        &ldquo;probably&rdquo; gaps and verify important segments with crowdsourced maps or your own
        experience.
      </p>
      {meta.mvnos && meta.mvnos.length > 0 && (
        <p className="mvno-note">
          MVNOs do not file with the FCC. They are shown against their host network:{' '}
          {meta.mvnos.map((m) => `${m.displayName} (uses ${hostName(meta, m.host)} network)`).join(', ')}
          . MVNO traffic may be deprioritized, which this data does not model.
        </p>
      )}
      <p className="attributions">
        {ATTRIBUTIONS.map((a, i) => (
          <span key={a.href}>
            {i > 0 && ' · '}
            <a href={a.href} target="_blank" rel="noreferrer">
              {a.label}
            </a>
          </span>
        ))}
      </p>
    </footer>
  );
}

function hostName(meta: CoverageMeta, slug: string): string {
  return meta.providers.find((p) => p.slug === slug)?.displayName ?? slug;
}
