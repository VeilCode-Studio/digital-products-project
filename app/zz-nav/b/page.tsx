export const dynamic = "force-dynamic"; export default async function P() { await new Promise((r) => setTimeout(r, 2500)); return <h1 id="at">page-b</h1>; }
