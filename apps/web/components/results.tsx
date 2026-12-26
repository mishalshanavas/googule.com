import type { Profile, Result } from '../../../packages/shared/profile';

export function ResultCards({ results, start = 0 }: { results: Result[]; start?: number }) {
  return <ol className="result-list" start={start + 1}>
    {results.map((result, index) => <li className="result-card" key={start + index}>
      <div className="result-source">
        <span className="source-mark" aria-hidden="true" />
        <span className="display-url">{result.displayUrl}</span>
      </div>
      <h3>{result.title}</h3>
      <p>{result.date && <><time dateTime={result.date}>{result.date}</time> · </>}{result.snippet}</p>
    </li>)}
  </ol>;
}

export function KnowledgePanel({ panel, photo, photoLabel }: { panel?: Profile['panel']; photo?: string; photoLabel?: string }) {
  if (!panel && !photo) return null;
  return <aside className="knowledge" aria-label="Knowledge panel">
    {photo && <img src={photo} alt={photoLabel ?? 'Profile photo'} />}
    {panel && <div className="knowledge-copy">
      <h2>{panel.title}</h2>
      {panel.subtitle && <p className="subtle">{panel.subtitle}</p>}
      <p>{panel.description}</p>
    </div>}
  </aside>;
}

const stories = [
  ['The Local Ledger', 'Voted most likely to remember the group password', 'The tally was close until someone forgot the password to the voting form.'],
  ['Small Wins Weekly', 'Finally used the good notebook', 'Sources confirm the first page contains a shopping list and one very neat doodle.'],
  ['The Quiet Times', 'Spotted watering a remarkably average plant', 'The plant declined to comment but appeared to be doing fine.'],
  ['The Queue Journal', 'Sets a personal record for picking the faster line', 'The achievement was celebrated with a receipt and exactly the right change.'],
  ['Indoor Sports Review', 'Walks into a room and remembers why', 'The feat was repeated once under quiet conditions.'],
  ['Plain Toast Monthly', 'Perfectly times toast and tea', 'Breakfast arrived together for the first time this season.'],
  ['The Spare Key', 'Returns a borrowed pen', 'The lender described the experience as surprising and pleasant.'],
  ['Weekend Dispatch', 'Folded a fitted sheet without an audience', 'The sheet was found inside the cupboard. No further evidence was needed.'],
  ['The Punctuation Post', 'Sends a two-line email', 'Readers praised its concision and the complete absence of an attachment.'],
  ['The Daylight Bulletin', 'Finds a sunny seat before lunch', 'The sun moved shortly afterward. The seat remained.'],
  ['Shelf Notes', 'Finishes a library book ahead of schedule', 'The bookmark was returned to its usual drawer.'],
  ['The Errand Review', 'Buys exactly what was on the list', 'The extra basket space was left unoccupied.'],
] as const;

export function fictionalProfile(name: string): Profile {
  return {
    results: stories.map(([outlet, title, snippet], index) => ({
      title: name + ' · ' + title,
      displayUrl: outlet.toLowerCase().replaceAll(' ', '-') + '.example/story/' + (index + 1),
      snippet,
    })),
  };
}

export function Extras() {
  return <div className="extras">
    <section>
      <h2>People also ask</h2>
      <details><summary>How does everyday fame work?</summary><p>Usually it begins with a small achievement and someone nearby who remembers it.</p></details>
      <details><summary>Can I write my own results?</summary><p>Yes. Create a parody profile and save your private edit link to update it later.</p></details>
    </section>
    <section>
      <h2>Top stories</h2>
      <article><span className="display-url">Fiction · The Neighborhood Desk</span><h3>Ordinary Tuesday receives unexpectedly good reviews</h3></article>
      <article><span className="display-url">Fiction · The Small Print</span><h3>Local committee adjourns early, everyone home by seven</h3></article>
    </section>
  </div>;
}
