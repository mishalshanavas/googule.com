import { Brand, Rail, SearchBox } from '../components/brand';

export default function NotFound() {
  return <main className="home">
    <Rail />
    <div className="home-center missing-page">
      <Brand size="home" />
      <h1>404. That’s an error.</h1>
      <p>The requested page was not found on this parody search.</p>
      <SearchBox home />
      <p><a href="/">Back to Googule home</a></p>
    </div>
  </main>;
}
