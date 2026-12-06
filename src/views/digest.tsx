import type { DigestNight } from '../digest/types.js';

export function DigestPage({ digest }: { digest: DigestNight }) {
  return (
    <>
      <h1>digest · {digest.night}</h1>
      <p class={digest.malformedLines > 0 ? 'warn' : 'mute'}>
        malformed lines: {digest.malformedLines}
      </p>
      {digest.rows.length === 0 ? (
        <p class="mute">nothing ran</p>
      ) : (
        <table>
          <caption>Jobs for {digest.night}</caption>
          <thead>
            <tr>
              <th scope="col">job</th>
              <th scope="col">owner</th>
              <th scope="col">runs</th>
              <th scope="col">retries</th>
              <th scope="col">last status</th>
              <th scope="col">last error</th>
              <th scope="col">first time</th>
              <th scope="col">last time</th>
            </tr>
          </thead>
          <tbody>
            {digest.rows.map((row) => (
              <tr class={row.hasFail ? 'warn' : undefined}>
                <th scope="row" class={row.hasFail ? 'warn' : undefined}>{row.job}</th>
                <td>{row.owner ?? '—'}</td>
                <td>{row.runs}</td>
                <td class={row.retries >= 3 ? 'warn' : undefined}>{row.retries}</td>
                <td>
                  {row.lastStatus}
                  {row.hasFail && <span> · failure occurred</span>}
                </td>
                <td>{row.lastError ?? '—'}</td>
                <td><time dateTime={row.firstAt}>{row.firstAt}</time></td>
                <td><time dateTime={row.lastAt}>{row.lastAt}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
