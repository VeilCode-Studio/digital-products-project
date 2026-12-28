// The page a mistyped link shows on PodStore's own address, where there's no telling whose store was meant.
// It stands alone (no app styles) because the link routes answer without rendering the app.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Link not found</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f5f7fb;color:#0f1a33;font:16px/1.6 "Mona Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:460px;padding:44px 40px;border:1px solid #e3e8f2;border-radius:20px;background:#fff;text-align:center;box-shadow:0 24px 60px -36px rgba(15,26,51,.35)}
svg{display:block;margin:0 auto 22px;color:#2b59ff}
h1{margin:0 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.02em;text-wrap:balance}
p{margin:0;color:#55607a}
p+p{margin-top:14px;font-size:14px}
@media (max-width:480px){main{padding:36px 24px}h1{font-size:23px}}
</style>
</head>
<body>
<main>
<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><path d="M8 12h4"/><path d="m2 2 20 20"/></svg>
<h1>Link not found</h1>
<p>No store uses this link. Check the spelling against the video or post you saw it in and try again.</p>
<p>If it still doesn't open, ask the person who shared it for a new one.</p>
</main>
</body>
</html>`;

export function linkNotFound() {
  return new Response(PAGE, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
