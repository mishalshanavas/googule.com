import { Brand, SearchBox } from '../components/brand';

export default function Home() {
  return <main className="home">
    <div className="home-center">
      <Brand badge />
      <h1>Search a name.<br />Find a little fame.</h1>
      <SearchBox home />
      <p className="home-note">A parody search engine for the famously ordinary.</p>
    </div>
  </main>;
}
