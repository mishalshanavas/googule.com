import { demoProfiles } from '../../../packages/shared/demo-profiles';
import { searchPath } from '../../../packages/shared/profile';
import { Brand, Rail, SearchBox } from '../components/brand';

export default function Home() {
  return <main className="home">
    <Rail />
    <header className="home-bar">
      <nav aria-label="Googule links">
        <a className="signin" href="/create">Create a profile</a>
      </nav>
    </header>
    <div className="home-center">
      <h1 className="sr-only">Googule parody search</h1>
      <Brand size="home" />
      <SearchBox home />
      {process.env.NODE_ENV === 'development' && <nav className="demo-profiles" aria-label="Demo profiles">
        <span>Try a demo</span>
        {Object.keys(demoProfiles).map((name) => <a key={name} href={searchPath(name)}>{name}</a>)}
      </nav>}
    </div>
  </main>;
}
