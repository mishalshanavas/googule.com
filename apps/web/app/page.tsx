import { demoProfiles, sampleName, sampleSearch } from '../../../packages/shared/demo-profiles';
import { profilePath } from '../../../packages/shared/profile';
import { ChevronDown } from 'lucide-react';
import { creationMethods } from '../components/creation-methods';
import { Brand, SearchBox } from '../components/brand';

export default function Home() {
  return <main className="home">
    <header className="home-bar">
      <nav aria-label="Googule links">
        <button type="button" className="signin" popoverTarget="create-profile">Create a profile <ChevronDown size={16} aria-hidden="true" /></button>
        <div id="create-profile" className="create-menu" popover="auto" role="group" aria-label="Creation method">
          {creationMethods.map(({id, label, hint, icon: Icon}) =>
            <a key={id} href={'/create?mode=' + id}>
              <Icon size={17} aria-hidden="true" />
              <span>{label}<small>{hint}</small></span>
            </a>)}
        </div>
      </nav>
    </header>
    <div className="home-center">
      <h1 className="sr-only">Googule parody search</h1>
      <Brand size="home" />
      <SearchBox home />
      {process.env.NODE_ENV === 'development' && <nav className="demo-profiles" aria-label="Demo profiles">
        <span>Try a demo</span>
        {Object.keys(demoProfiles).map((name) => <a key={name} href={name === sampleName ? sampleSearch : profilePath(name)}>{name}</a>)}
      </nav>}
    </div>
  </main>;
}
