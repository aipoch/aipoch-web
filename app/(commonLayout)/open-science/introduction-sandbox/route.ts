import {
  INTRODUCTION_PROTOCOL,
  introductionBootstrap
} from '@/lib/science-package/introduction-bootstrap'

// The fixed outer document constrains navigation of its inner browsing context. Only the inner
// document executes authored HTML. Both inherit the opaque iframe sandbox and response policy.
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' data: blob:",
  "style-src 'unsafe-inline' blob:",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  "frame-src 'none'",
  "worker-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  "webrtc 'block'",
  'sandbox allow-scripts'
].join('; ')

const inner = `<!doctype html><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off"><script>
(() => {
  function init(event) {
    if (event.source !== parent || event.data?.type !== 'open-science:introduction' || typeof event.data.nonce !== 'string' ||
        event.ports.length !== 1) return;
    removeEventListener('message', init);
    const port = event.ports[0];
    const nonce = event.data.nonce;
    port.postMessage({nonce, ...${JSON.stringify(INTRODUCTION_PROTOCOL)}});
    port.onmessage = ({ data }) => {
      port.onmessage = null;
      if (data?.nonce === nonce && Array.isArray(data.parts))
        (${introductionBootstrap})(port,data.parts,true,nonce);
    };
  }
  addEventListener('message', init);
})();
</script>`

const document = `<!doctype html><meta charset="utf-8">
<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block;color-scheme:light}</style>
<iframe title="HTML introduction document" referrerpolicy="no-referrer" srcdoc="${inner
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')}"></iframe>
<script>
(() => {
  const guest = document.querySelector('iframe').contentWindow;
  function init(event) {
    if (event.source !== parent || event.data?.type !== 'open-science:introduction' || typeof event.data.nonce !== 'string' ||
        event.ports.length !== 1) return;
    removeEventListener('message', init);
    guest.postMessage(event.data, '*', [event.ports[0]]);
  }
  addEventListener('message', init);
})();
</script>`

export function GET() {
  return new Response(document, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': policy,
      'Connection-Allowlist': '()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-DNS-Prefetch-Control': 'off'
    }
  })
}
