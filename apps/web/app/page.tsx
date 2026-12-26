import { Brand, SearchBox } from '../components/brand';

export default function Home() {
  return <main className="home">
    <div className="home-center">
      <h1 className="sr-only">Googule parody search</h1>
      <Brand />
      <SearchBox home />
    </div>
  </main>;
}
