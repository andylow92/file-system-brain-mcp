import { useEffect, useState } from 'react';
import type { VersionInfo } from '@repo/shared';

import { fetchVersionInfo } from '../api/files';

/**
 * "About" footer of the settings dialog: the package version and the git
 * commit the running server was started from, so a user can tell which build
 * is installed without opening a terminal.
 */
export function AboutPanel() {
  const [info, setInfo] = useState<VersionInfo | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchVersionInfo()
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const commitDate = info?.committedAt?.slice(0, 10);

  return (
    <section className="settings-about" aria-labelledby="settings-about-title">
      <h3 id="settings-about-title" className="settings-panel__title">
        About
      </h3>
      {info ? (
        <dl className="settings-about__facts">
          <div className="settings-about__fact">
            <dt>Version</dt>
            <dd>{info.version ?? 'Unknown'}</dd>
          </div>
          {info.commit ? (
            <div className="settings-about__fact">
              <dt>Commit</dt>
              <dd>
                <code>{info.commit}</code>
                {commitDate ? (
                  <>
                    {' · '}
                    <time dateTime={info.committedAt}>{commitDate}</time>
                  </>
                ) : null}
                {info.dirty ? (
                  <span className="settings-about__dirty"> · local changes</span>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : unavailable ? (
        <p className="settings-about__status">Version information is unavailable.</p>
      ) : (
        <p className="settings-about__status">Checking installed version…</p>
      )}
    </section>
  );
}
