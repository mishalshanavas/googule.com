import { AppsButton, Brand, Rail, SearchBox } from '../components/brand';

export default function Home() {
  return <main className="home">
    <Rail />
    <header className="home-bar">
      <nav className="home-bar-left" aria-label="Googule links">
        <a href="/create">Create</a>
        <a href="/search">Profiles</a>
      </nav>
      <nav className="home-bar-right" aria-label="Account">
        <a href="/create">Create profile</a>
        <AppsButton />
        <a className="signin" href="/create">Create</a>
      </nav>
    </header>
    <div className="home-center">
      <h1 className="sr-only">Googule parody search</h1>
      <Brand size="home" />
      <SearchBox home />
    </div>
  </main>;
}
